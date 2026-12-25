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

test('a 1.7.0 client still calls, answers and hangs up with the same payloads', async () => {
  const [ana, bia] = [open(), open()];
  const { user: anaUser } = await register(ana, 'ana3');
  const { user: biaUser } = await register(bia, 'bia3');
  await befriend(ana, bia, biaUser);
  const [atAna, atBia] = [record(ana), record(bia)];
  assert.deepEqual(await call(ana, 'call:invite', { to: biaUser.id }), { ok: true });
  assert.deepEqual(fields((await atBia.of('call:incoming'))[0]),
    ['avatar', 'banner', 'createdAt', 'id', 'profileColor', 'status', 'statusMessage', 'tag', 'username']);
  await call(bia, 'call:accept', { to: anaUser.id });
  assert.deepEqual(await atAna.of('call:accepted'), [{ to: anaUser.id, from: biaUser.id }]);
  await call(ana, 'call:offer', { to: biaUser.id, sdp: 'x' });
  assert.deepEqual(await atBia.of('call:offer'), [{ to: biaUser.id, sdp: 'x', from: anaUser.id }]);
  await call(ana, 'call:end', { to: biaUser.id });
  assert.deepEqual(await atBia.of('call:end'), [{ to: biaUser.id, from: anaUser.id }]);

  await call(ana, 'call:invite', { to: biaUser.id });
  await call(ana, 'call:cancel', { to: biaUser.id });
  assert.deepEqual(await atBia.of('call:cancelled'), [{ to: biaUser.id, from: anaUser.id }]);
});

test('a 1.7.0 client stops ringing when the phone answers', async () => {
  const [pc, phone, bia] = [open(), open(), open()];
  const { user } = await register(pc, 'ana4');
  await call(phone, 'auth:login', { username: 'ana4', password: 'senha-teste' });
  const { user: biaUser } = await register(bia, 'bia4');
  await befriend(pc, bia, biaUser);
  const atPc = record(pc);
  await call(bia, 'call:invite', { to: user.id });
  await call(phone, 'call:accept', { to: biaUser.id });
  assert.equal((await atPc.of('call:cancelled'))[0].from, biaUser.id);
  await call(bia, 'call:end', { to: user.id });

  const { group } = await call(bia, 'group:create', { name: 'g', memberIds: [user.id] });
  await call(bia, 'call:group-start', { groupId: group.id });
  await call(phone, 'call:group-join', { groupId: group.id });
  const rosters = (await atPc.of('call:group-roster')).map((r) => r.participantIds.length);
  assert.deepEqual(rosters, [1, 0, 2]);
});
