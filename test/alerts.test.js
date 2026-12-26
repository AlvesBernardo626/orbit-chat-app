const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { befriend, call, connect, fakePush, pause, record, register, startTestServer } = require('./helpers/server');

const BACKGROUND_MS = 300;
const push = fakePush();
let server;
let ana; // { socket, user, token }: writes
let bia; // gets the alerts
const sockets = [];

const open = () => { const s = connect(server.url); sockets.push(s); return s; };
const closed = (socket) => new Promise((resolve) => { socket.disconnect(); setTimeout(resolve, 50); });

async function person(username) {
  const socket = open();
  return { socket, username, ...(await register(socket, username)) };
}
async function login({ username }) {
  const socket = open();
  return { socket, username, ...(await call(socket, 'auth:login', { username, password: 'senha-teste' })) };
}
const write = (text = 'oi', from = ana, to = bia) => call(from.socket, 'message:send', { to: to.user.id, text });

let n = 0;
before(async () => { server = await startTestServer({ push, backgroundMs: BACKGROUND_MS }); });
beforeEach(async () => {
  n += 1;
  [ana, bia] = [await person(`ana${n}`), await person(`bia${n}`)];
  await befriend(ana.socket, bia.socket, bia.user);
  push.gone.clear();
  await push.taken();
});
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

const phoneOf = async (someone, pushId = `fid-${someone.username}`) => {
  assert.deepEqual(await call(someone.socket, 'push:register', { pushId }), { ok: true });
  return pushId;
};

test('a message reaches a phone whose app is closed, without its text', async () => {
  const id = await phoneOf(bia);
  await closed(bia.socket);
  await write('segredo nosso');
  const sent = await push.taken();
  assert.deepEqual(sent, [{
    id,
    data: { type: 'message', kind: 'dm', id: ana.user.id, title: ana.username, text: 'Enviou uma mensagem' },
    ttlSeconds: 24 * 60 * 60,
  }]);

  const { group } = await call(ana.socket, 'group:create', { name: 'turma', memberIds: [bia.user.id] });
  await call(ana.socket, 'group:message:send', { groupId: group.id, text: 'segredo nosso' });
  const [{ data }] = await push.taken();
  assert.deepEqual(data, { type: 'message', kind: 'group', id: group.id, title: 'turma', text: `${ana.username} enviou uma mensagem` });
});

test('nobody is alerted while connected on any device', async () => {
  await phoneOf(bia);
  const desktop = await login(bia);
  await closed(bia.socket);
  await write();
  assert.deepEqual(await push.taken(), []);
  await closed(desktop.socket);
  await write();
  assert.equal((await push.taken()).length, 1);
});

test('a phone in the background is alerted and disconnected after a while', async () => {
  await phoneOf(bia);
  const seen = record(ana.socket);
  assert.deepEqual(await call(bia.socket, 'app:background', { background: true }), { ok: true });
  await write();
  assert.equal((await push.taken()).length, 1);
  assert.equal(bia.socket.connected, true);
  let reason;
  bia.socket.on('disconnect', (why) => { reason = why; });
  await pause(BACKGROUND_MS + 50);
  assert.equal(reason, 'io server disconnect'); // the app is not to come back by itself
  assert.ok((await seen.of('presence:update')).some((p) => p.userId === bia.user.id && p.status === 'offline'));
});

test('coming back in time keeps the connection', async () => {
  await phoneOf(bia);
  await call(bia.socket, 'app:background', { background: true });
  await call(bia.socket, 'app:background', { background: false });
  await pause(BACKGROUND_MS + 100);
  assert.equal(bia.socket.connected, true);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('a phone in a call is not disconnected', async () => {
  await call(ana.socket, 'call:invite', { to: bia.user.id });
  await call(bia.socket, 'call:accept', { to: ana.user.id });
  await call(bia.socket, 'app:background', { background: true });
  await pause(BACKGROUND_MS + 100);
  assert.equal(bia.socket.connected, true);
  await call(bia.socket, 'call:end', { to: ana.user.id });
  await pause(BACKGROUND_MS + 100);
  assert.equal(bia.socket.connected, false);
});

test('do not disturb silences messages', async () => {
  await phoneOf(bia);
  await call(bia.socket, 'status:update', { status: 'dnd' });
  await closed(bia.socket);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('signing out stops the alerts', async () => {
  await phoneOf(bia);
  await call(bia.socket, 'auth:logout', { token: bia.token });
  await closed(bia.socket);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('a new password stops the alerts on every other device', async () => {
  await phoneOf(bia);
  const other = await login(bia);
  const mine = await phoneOf(other, 'fid-outro');
  await closed(bia.socket);
  const { recoveryCode } = await call(other.socket, 'recovery:create', { password: 'senha-teste' });
  await closed(other.socket);
  await write();
  assert.deepEqual((await push.taken()).map((s) => s.id).sort(), [`fid-${bia.username}`, mine].sort());
  const reset = open();
  await call(reset, 'auth:reset-password', { username: bia.username, code: recoveryCode, password: 'senha-nova1', confirmPassword: 'senha-nova1' });
  await closed(reset);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('another account on the same phone takes the alerts over', async () => {
  const id = await phoneOf(bia);
  await closed(bia.socket); // without signing out: there was no internet
  const caio = await person(`caio${n}`);
  await phoneOf(caio, id);
  await closed(caio.socket);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('a phone can stop its own alerts', async () => {
  await phoneOf(bia);
  await call(bia.socket, 'push:register', { pushId: null });
  await closed(bia.socket);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('a phone that is gone is forgotten', async () => {
  const id = await phoneOf(bia);
  push.gone.add(id);
  await closed(bia.socket);
  await write();
  assert.equal((await push.taken()).length, 1);
  await write();
  assert.deepEqual(await push.taken(), []);
});

test('editing a message and repeating a send alert nobody', async () => {
  await phoneOf(bia);
  await closed(bia.socket);
  const payload = { to: bia.user.id, text: 'oi', clientId: 'c1' };
  const { message } = await call(ana.socket, 'message:send', payload);
  assert.equal((await push.taken()).length, 1);
  await call(ana.socket, 'message:send', payload);
  await call(ana.socket, 'message:edit', { id: message.id, text: 'olá' });
  assert.deepEqual(await push.taken(), []);
});

test('a wrong pushId is refused', async () => {
  for (const pushId of [undefined, '', 7, { $ne: null }, 'x'.repeat(4097)]) {
    assert.deepEqual(await call(bia.socket, 'push:register', { pushId }), { error: 'invalid_request' });
  }
  assert.deepEqual(await call(open(), 'push:register', { pushId: 'x' }), { error: 'unauthorized' });
  assert.deepEqual(await call(open(), 'app:background', { background: true }), { error: 'unauthorized' });
});

test('a message goes through even if alerting fails', async () => {
  await phoneOf(bia);
  await closed(bia.socket);
  const { send } = push;
  push.send = async () => { throw new Error('de propósito'); };
  try {
    assert.equal((await write()).ok, true);
    assert.equal((await write()).ok, true);
  } finally { push.send = send; }
});
