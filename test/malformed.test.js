const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { startTestServer, connect, call, register } = require('./helpers/server');

let server;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

async function befriend(a, b, bUser) {
  const { target } = await call(a, 'friend:request', { username: bUser.username, tag: bUser.tag });
  await call(b, 'friend:respond', { friendshipId: target.friendshipId, accept: true });
}

const EVENTS = [
  'auth:register', 'auth:login', 'auth:session', 'auth:logout', 'ice:config', 'profile:update', 'status:update',
  'friend:request', 'friend:respond', 'friend:remove', 'friends:list', 'file:upload', 'message:send',
  'messages:history', 'message:edit', 'group:create', 'group:update', 'group:delete', 'group:add-members',
  'groups:list', 'group:message:send', 'group:messages:history', 'call:group-start', 'call:group-join',
  'call:group-leave', 'call:group-offer', 'call:group-answer', 'call:group-ice-candidate',
  'screenshare:group-state', 'call:group-mic-state', 'call:invite', 'call:cancel', 'call:accept', 'call:decline',
  'call:offer', 'call:answer', 'call:ice-candidate', 'call:end', 'screenshare:state', 'call:mic-state',
];

async function survives(t, sendAll) {
  const child = fork(path.join(__dirname, 'helpers', 'serverProcess.js'), { silent: true });
  t.after(() => child.kill());
  const [url] = await once(child, 'message');
  const socket = connect(url);
  sockets.push(socket);
  await sendAll(socket);
  const { friends } = await call(socket, 'friends:list').catch(() => ({}));
  await new Promise((resolve) => { setTimeout(resolve, 500); }); // a crash takes a moment to end the process
  assert.equal(child.exitCode, null, 'o servidor caiu');
  return friends;
}

function sendMalformed(socket) {
  for (const event of EVENTS) {
    socket.emit(event);
    for (const payload of [null, 'texto', 7, []]) {
      socket.emit(event, payload);
      socket.emit(event, payload, 'isto não é uma função');
    }
  }
}

test('malformed requests from a stranger do not take the server down', async (t) => {
  await survives(t, sendMalformed);
});

test('malformed requests from a logged-in user do not take the server down', async (t) => {
  const friends = await survives(t, async (socket) => {
    await register(socket, 'membro');
    sendMalformed(socket);
  });
  assert.deepEqual(friends, []);
});

test('an unexpected failure is answered instead of crashing the server', async () => {
  const socket = open();
  const friend = open();
  await register(socket, 'ana');
  const { user } = await register(friend, 'bia');
  await befriend(socket, friend, user);
  const { group } = await call(socket, 'group:create', { name: 'g', memberIds: [user.id] });
  const res = await call(socket, 'group:update', { groupId: group.id, name: 123 });
  assert.equal(res.error, 'server_error');
});

test('a query object as group id does not expose other groups', async () => {
  const [ana, bia, eva] = [open(), open(), open()];
  await register(ana, 'ana2');
  const { user: biaUser } = await register(bia, 'bia2');
  const { user: evaUser } = await register(eva, 'eva2');
  await befriend(ana, bia, biaUser);
  await befriend(ana, eva, evaUser);
  await call(ana, 'group:create', { name: 'com eva', memberIds: [evaUser.id] });
  const { group } = await call(ana, 'group:create', { name: 'sem eva', memberIds: [biaUser.id] });
  await call(ana, 'group:message:send', { groupId: group.id, text: 'segredo' });

  const evil = { $in: (await call(eva, 'groups:list')).groups.map((g) => g.id).concat(group.id) };
  const res = await call(eva, 'group:messages:history', { groupId: evil });
  assert.equal(res.error, 'invalid_request');
});

test('a query object as member id is refused', async () => {
  const [ana, bia] = [open(), open()];
  await register(ana, 'ana3');
  const { user } = await register(bia, 'bia3');
  await befriend(ana, bia, user);
  const res = await call(ana, 'group:create', { name: 'g', memberIds: [{ $ne: null }] });
  assert.equal(res.error, 'invalid_request');
});
