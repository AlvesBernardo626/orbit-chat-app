// A client that only knows what version 1.6.1 of the desktop app knows.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, connect, call, register, befriend, record } = require('./helpers/server');

let server;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };
const fields = (value) => Object.keys(value).sort();

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

test('a 1.6.1 client gets the same fields as before in login, history and messages', async () => {
  const [ana, bia] = [open(), open()];
  const { user: anaUser } = await register(ana, 'ana');
  const { user: biaUser } = await register(bia, 'bia');
  await befriend(ana, bia, biaUser);
  const PERSON = ['avatar', 'banner', 'createdAt', 'id', 'profileColor', 'status', 'statusMessage', 'tag', 'username'];
  const MESSAGE = ['createdAt', 'from', 'id', 'text', 'to'];

  const login = await call(open(), 'auth:login', { username: 'ana', password: 'senha-teste' });
  assert.deepEqual(fields(login), ['friends', 'iceServers', 'incoming', 'outgoing', 'token', 'user']);
  assert.deepEqual(fields(login.user), PERSON);
  assert.deepEqual(fields(login.friends[0]), [...PERSON, 'friendshipId'].sort());

  const friend = record(bia);
  const { message } = await call(ana, 'message:send', { to: biaUser.id, text: 'oi' });
  assert.deepEqual(fields(message), MESSAGE);
  assert.deepEqual(fields((await friend.of('message:receive'))[0]), MESSAGE);
  const { messages } = await call(bia, 'messages:history', { withUserId: anaUser.id });
  assert.deepEqual(fields(messages[0]), MESSAGE);

  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaUser.id] });
  assert.deepEqual(fields(group), ['activeCallMemberIds', 'createdBy', 'icon', 'id', 'members', 'name']);
});

test('a 1.6.1 client is not sent its own messages as received ones', async () => {
  const [ana, ana2, bia] = [open(), open(), open()];
  const { token } = await register(ana, 'ana2');
  const { user: biaUser } = await register(bia, 'bia2');
  await call(ana2, 'auth:session', { token });
  await befriend(ana, bia, biaUser);
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaUser.id] });
  const there = record(ana2);
  const { message } = await call(ana, 'message:send', { to: biaUser.id, text: 'oi' });
  await call(ana, 'group:message:send', { groupId: group.id, text: 'oi' });
  await call(ana, 'message:edit', { id: message.id, text: 'olá' });
  for (const event of ['message:receive', 'group:message:receive', 'message:edited']) {
    assert.deepEqual(await there.of(event), [], event);
  }
});
