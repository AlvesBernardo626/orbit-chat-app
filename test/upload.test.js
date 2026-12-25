const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, connect, call, register, befriend } = require('./helpers/server');

const MB = 1024 * 1024;
let server;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

function upload(body, { token, name = 'a.bin', type = 'application/octet-stream' } = {}) {
  const headers = { 'Content-Type': type, 'X-File-Name': name };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${server.url}/files`, { method: 'POST', headers, body });
}
const stored = () => server.collection('attachments.files').docs.length;

test('a file sent over HTTP can be attached and downloaded back', async () => {
  const [ana, bia] = [open(), open()];
  const { token } = await register(ana, 'ana');
  const { user } = await register(bia, 'bia');
  await befriend(ana, bia, user);
  const data = Buffer.from('conteúdo do relatório');
  const res = await upload(data, { token, name: encodeURIComponent('relatório.pdf'), type: 'application/pdf' });
  assert.equal(res.status, 200);
  const { file } = await res.json();
  assert.deepEqual({ ...file, id: '' }, { id: '', name: 'relatório.pdf', type: 'application/pdf', size: data.length });

  const { message } = await call(ana, 'message:send', { to: user.id, text: '', attachmentIds: [file.id] });
  assert.deepEqual(message.attachments, [file]);
  const back = await fetch(`${server.url}/files/${file.id}?download`);
  assert.ok(data.equals(Buffer.from(await back.arrayBuffer())));
});

test('a JSON file is kept as it is', async () => {
  const { token } = await register(open(), 'caio');
  const res = await upload('{"a": 1}', { token, name: 'a.json', type: 'application/json' });
  assert.equal((await res.json()).file.size, 8);
});

test('a file without a valid session is refused', async () => {
  const before1 = stored();
  for (const token of [undefined, 'inventado']) {
    const res = await upload('oi', { token });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'unauthorized' });
  }
  assert.equal(stored(), before1);
});

test('a file over 10 MB is refused and one of exactly 10 MB is not', async () => {
  const { token } = await register(open(), 'davi');
  const big = await upload(Buffer.alloc(10 * MB + 1), { token });
  assert.equal(big.status, 413);
  assert.deepEqual(await big.json(), { error: 'too_large' });
  assert.equal((await upload(Buffer.alloc(10 * MB, 1), { token })).status, 200);
});

test('an empty file or a broken name is refused', async () => {
  const { token } = await register(open(), 'eva');
  assert.equal((await upload(Buffer.alloc(0), { token })).status, 400);
  assert.equal((await upload('oi', { token, name: '%E0%A4%A' })).status, 400);
});
