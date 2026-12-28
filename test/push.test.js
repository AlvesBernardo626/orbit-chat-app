const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createPush } = require('../server/push');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const ACCOUNT = JSON.stringify({
  project_id: 'orbit-teste',
  client_email: 'servidor@orbit-teste.example',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const LOGIN = 'https://oauth2.googleapis.com/token';

/** Google, as far as the server sees it. answer(fid) -> { status, body } */
function fakeGoogle(answer = () => ({ status: 200, body: { name: 'x' } })) {
  const requests = [];
  const fetch = async (url, options) => {
    requests.push({ url, ...options });
    const { status, body } = url === LOGIN
      ? { status: 200, body: { access_token: `login-${requests.filter((r) => r.url === LOGIN).length}`, expires_in: 3600 } }
      : await answer(JSON.parse(options.body).message.fid);
    return { ok: status < 400, status, json: async () => body };
  };
  const to = (login) => requests.filter((r) => (r.url === LOGIN) === login);
  return { fetch, logins: () => to(true), messages: () => to(false) };
}

/** What is written to the console meanwhile. */
async function listen(work) {
  const lines = [];
  const real = { error: console.error, log: console.log, warn: console.warn };
  Object.keys(real).forEach((name) => { console[name] = (...args) => lines.push(args.join(' ')); });
  try { await work(); } finally { Object.assign(console, real); }
  return lines;
}

test('asks Google for one login and reuses it until it is about to expire', async () => {
  const google = fakeGoogle();
  let now = Date.now();
  const push = createPush({ serviceAccount: ACCOUNT, fetch: google.fetch, now: () => now });
  await Promise.all([push.send(['a'], { n: '1' }, { ttlSeconds: 45 }), push.send(['b'], { n: '2' }, { ttlSeconds: 45 })]);
  assert.equal(google.logins().length, 1);

  const form = new URLSearchParams(google.logins()[0].body);
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [head, claims, signature] = form.get('assertion').split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, 'base64url')));
  const { iss, scope, aud, iat, exp } = JSON.parse(Buffer.from(claims, 'base64url'));
  assert.deepEqual({ iss, scope, aud }, {
    iss: 'servidor@orbit-teste.example', scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: LOGIN,
  });
  assert.equal(exp - iat, 3600);

  now += 50 * 60 * 1000;
  await push.send(['a'], {}, { ttlSeconds: 45 });
  assert.equal(google.logins().length, 1);
  now += 8 * 60 * 1000;
  await push.send(['a'], {}, { ttlSeconds: 45 });
  assert.equal(google.logins().length, 2);
  assert.equal(google.messages().at(-1).headers.Authorization, 'Bearer login-2');
});

test('sends data only, urgent and with a time limit', async () => {
  const google = fakeGoogle();
  const push = createPush({ serviceAccount: ACCOUNT, fetch: google.fetch });
  const data = { type: 'call', title: 'Ana' };
  assert.deepEqual(await push.send(['fid-1'], data, { ttlSeconds: 45 }), { delivered: ['fid-1'], gone: [] });
  const [{ url, method, body }] = google.messages();
  assert.equal(url, 'https://fcm.googleapis.com/v1/projects/orbit-teste/messages:send');
  assert.equal(method, 'POST');
  assert.deepEqual(JSON.parse(body), { message: { fid: 'fid-1', data, android: { priority: 'high', ttl: '45s' } } });
});

test('tells which phones are gone', async () => {
  const google = fakeGoogle((fid) => ({
    gone: { status: 404, body: { error: { details: [{ errorCode: 'UNREGISTERED' }] } } },
    missing: { status: 404, body: { error: { status: 'NOT_FOUND' } } }, // the project, say: not the phone's fault
    broken: { status: 500, body: {} },
    ok: { status: 200, body: {} },
  }[fid]));
  const push = createPush({ serviceAccount: ACCOUNT, fetch: google.fetch });
  let result;
  await listen(async () => { result = await push.send(['gone', 'missing', 'broken', 'ok'], {}, { ttlSeconds: 45 }); });
  assert.deepEqual(result, { delivered: ['ok'], gone: ['gone'] });
});

test('a Google that does not answer is given up on', async () => {
  const google = fakeGoogle();
  const fetch = (url, options) => (url === LOGIN ? google.fetch(url, options) : new Promise((_, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason));
  }));
  const push = createPush({ serviceAccount: ACCOUNT, fetch, timeoutMs: 20 });
  let result;
  // The time limit alone doesn't keep Node running, unlike the server's connections.
  const running = setInterval(() => {}, 1000);
  await listen(async () => { result = await push.send(['a'], {}, { ttlSeconds: 45 }); });
  clearInterval(running);
  assert.deepEqual(result, { delivered: [], gone: [] });
});

test('without credentials, or with broken ones, it is off and says so once', async () => {
  const secret = 'segredo-que-nao-pode-aparecer';
  const google = fakeGoogle();
  for (const serviceAccount of [undefined, '', `{"private_key": "${secret}`, JSON.stringify({ private_key: secret }),
    JSON.stringify({ project_id: 'p', client_email: 'e', private_key: secret })]) {
    let push;
    const lines = await listen(async () => {
      push = createPush({ serviceAccount, fetch: google.fetch });
      assert.deepEqual(await push.send(['a'], {}, { ttlSeconds: 45 }), { delivered: [], gone: [] });
      await push.send(['a'], {}, { ttlSeconds: 45 });
    });
    assert.equal(push.enabled, false);
    assert.equal(lines.length, serviceAccount ? 1 : 0, lines.join('\n'));
    assert.ok(!lines.join().includes(secret));
  }
  assert.equal(google.logins().length + google.messages().length, 0);
});

test('a failure is noted without the phone it was for or the login', async () => {
  const google = fakeGoogle(() => ({ status: 403, body: { error: { status: 'PERMISSION_DENIED' } } }));
  const push = createPush({ serviceAccount: ACCOUNT, fetch: google.fetch });
  const lines = await listen(() => push.send(['fid-secreto'], { title: 'Ana' }, { ttlSeconds: 45 }));
  assert.match(lines.join(), /403/);
  assert.doesNotMatch(lines.join(), /fid-secreto|login-1|Ana/);
});
