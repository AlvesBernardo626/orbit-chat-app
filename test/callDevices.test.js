// Calls when an account is open in more than one place.
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, connect, call, register, befriend, pause, record } = require('./helpers/server');

let server;
let sockets = [];
let ana; let ana2; let bia; let bia2; let caio;
let group;
let round = 0;

const open = () => { const s = connect(server.url); sockets.push(s); return s; };

/** Someone with their first device; `another` logs in on one more. */
async function person(name) {
  const socket = open();
  const { user, token } = await register(socket, name + round);
  return { socket, user, token, id: user.id, seen: record(socket) };
}
async function another(who) {
  const socket = open();
  const { token } = await call(socket, 'auth:login', { username: who.user.username, password: 'senha-teste' });
  return { ...who, socket, token, seen: record(socket) };
}
const ask = (who, event, payload) => call(who.socket, event, payload);
async function talking(from, to) {
  await ask(from, 'call:invite', { to: to.id });
  assert.deepEqual(await ask(to, 'call:accept', { to: from.id }), { ok: true });
}

before(async () => { server = await startTestServer(); });
after(() => setImmediate(() => process.exit()));
beforeEach(async () => {
  round += 1;
  [ana, bia, caio] = [await person('ana'), await person('bia'), await person('caio')];
  await befriend(ana.socket, bia.socket, bia.user);
  await befriend(ana.socket, caio.socket, caio.user);
  await befriend(bia.socket, caio.socket, caio.user);
  [ana2, bia2] = [await another(ana), await another(bia)];
  ({ group } = await ask(ana, 'group:create', { name: 'g', memberIds: [bia.id, caio.id] }));
});
afterEach(() => { sockets.forEach((s) => s.disconnect()); sockets = []; });

test('a call rings on every device and stops on the others once answered', async () => {
  await talking(bia, ana);
  assert.equal((await ana.seen.of('call:incoming')).length, 1);
  assert.equal((await ana2.seen.of('call:incoming')).length, 1);
  assert.deepEqual(await ana2.seen.of('call:cancelled'), [{ from: bia.id, reason: 'answered' }]);
  assert.deepEqual(await ana.seen.of('call:cancelled'), []);
  assert.equal((await bia.seen.of('call:accepted')).length, 1);
  assert.deepEqual(await bia2.seen.of('call:accepted'), []);
});

test('when two devices answer together only the first gets in', async () => {
  await ask(bia, 'call:invite', { to: ana.id });
  const answers = await Promise.all([ask(ana, 'call:accept', { to: bia.id }), ask(ana2, 'call:accept', { to: bia.id })]);
  assert.deepEqual(answers.map((a) => a.error).sort(), ['call_ended', undefined]);
  const [winner, loser] = answers[0].error ? [ana2, ana] : [ana, ana2];
  await ask(loser, 'call:end', { to: bia.id });
  assert.deepEqual(await bia.seen.of('call:end'), []);
  await ask(winner, 'call:end', { to: bia.id });
  assert.equal((await bia.seen.of('call:end')).length, 1);
});

test('declining on one device stops the others', async () => {
  await ask(bia, 'call:invite', { to: ana.id });
  await ask(ana2, 'call:decline', { to: bia.id });
  assert.deepEqual(await ana.seen.of('call:cancelled'), [{ from: bia.id, reason: 'declined' }]);
  assert.equal((await bia.seen.of('call:declined')).length, 1);
  assert.equal((await ask(caio, 'call:invite', { to: ana.id })).ok, true);
});

test('offers, candidates and hang up reach only the device in the call', async () => {
  await talking(bia, ana2);
  for (const event of ['call:offer', 'call:ice-candidate', 'call:mic-state', 'screenshare:state', 'call:reconnect', 'call:end']) {
    await ask(bia, event, { to: ana.id });
    assert.equal((await ana2.seen.of(event)).length, 1, event);
    assert.deepEqual(await ana.seen.of(event), [], event);
  }
});

test('the call follows the device through a reconnection', async () => {
  await talking(bia, ana);
  ana.socket.disconnect();
  const back = { ...ana, socket: open() };
  back.seen = record(back.socket);
  await ask(back, 'auth:session', { token: ana.token });
  await ask(bia, 'call:offer', { to: ana.id, sdp: 'x' });
  assert.equal((await back.seen.of('call:offer')).length, 1);
  assert.deepEqual(await ana2.seen.of('call:offer'), []);
});

test('answering a call that was just cancelled is refused', async () => {
  await ask(bia, 'call:invite', { to: ana.id });
  await ask(bia, 'call:cancel', { to: ana.id });
  assert.deepEqual(await ask(ana, 'call:accept', { to: bia.id }), { error: 'call_ended' });
});

test('giving up just after the answer ends the call on the other side', async () => {
  await talking(bia, ana);
  await ask(bia, 'call:cancel', { to: ana.id });
  assert.deepEqual(await ana.seen.of('call:end'), [{ to: ana.id, from: bia.id }]);
  assert.equal((await ask(caio, 'call:invite', { to: ana.id })).ok, true);
});

test('a second device of someone in a call can neither call nor join', async () => {
  await talking(bia, ana);
  assert.deepEqual(await ask(ana2, 'call:invite', { to: caio.id }), { error: 'in_call_elsewhere' });
  assert.deepEqual(await ask(ana2, 'call:group-start', { groupId: group.id }), { error: 'in_call_elsewhere' });
  await ask(caio, 'call:group-start', { groupId: group.id });
  assert.deepEqual(await ask(ana2, 'call:group-join', { groupId: group.id }), { error: 'in_call_elsewhere' });
  assert.deepEqual(await bia.seen.of('call:end'), []);
});

test('calling someone who is in a call rings nowhere', async () => {
  await talking(bia, ana);
  assert.deepEqual(await ask(caio, 'call:invite', { to: ana.id }), { error: 'busy' });
  await ask(ana, 'call:end', { to: bia.id });
  await ask(ana, 'call:group-start', { groupId: group.id });
  await ask(ana, 'call:group-join', { groupId: group.id });
  assert.deepEqual(await ask(caio, 'call:invite', { to: ana.id }), { error: 'busy' });
  assert.equal((await ana2.seen.of('call:incoming')).length, 1); // only bia's
});

test('a group call does not ring for who is busy but shows as active', async () => {
  await talking(bia, ana);
  await ask(caio, 'call:group-start', { groupId: group.id });
  for (const who of [ana, ana2, bia, bia2]) {
    assert.deepEqual(await who.seen.of('call:group-incoming'), []);
    assert.deepEqual((await who.seen.of('call:group-roster')).at(-1), { groupId: group.id, participantIds: [caio.id] });
  }
});

test('answering or declining a group call stops the other devices', async () => {
  await ask(caio, 'call:group-start', { groupId: group.id });
  await ask(ana, 'call:group-join', { groupId: group.id });
  await ask(bia, 'call:group-decline', { groupId: group.id });
  const lists = async (who) => (await who.seen.of('call:group-roster')).map((r) => r.participantIds);
  assert.deepEqual(await lists(ana2), [[caio.id], [], [caio.id, ana.id]]);
  assert.deepEqual(await lists(ana), [[caio.id], [caio.id, ana.id]]);
  assert.deepEqual(await lists(bia2), [[caio.id], [caio.id, ana.id], [], [caio.id, ana.id]]);
});

test('group signals reach only the device in the call', async () => {
  await ask(caio, 'call:group-start', { groupId: group.id });
  await ask(ana2, 'call:group-join', { groupId: group.id });
  await ask(caio, 'call:group-offer', { groupId: group.id, to: ana.id, sdp: 'x' });
  assert.equal((await ana2.seen.of('call:group-offer')).length, 1);
  assert.deepEqual(await ana.seen.of('call:group-offer'), []);
  assert.deepEqual(await ask(ana, 'call:group-offer', { groupId: group.id, to: caio.id }), { error: 'not_in_call' });
  await ask(ana, 'call:group-leave', { groupId: group.id });
  assert.deepEqual(await caio.seen.of('call:group-participant-left'), []);
  ana2.socket.disconnect(); // still online on the first device
  assert.deepEqual(await caio.seen.of('call:group-participant-left'), [{ groupId: group.id, userId: ana.id }]);
});

test('reopening the app after closing it in a call does not leave the person busy', async () => {
  await talking(bia, ana);
  ana.socket.disconnect();
  const back = { ...ana, socket: open() };
  await ask(back, 'auth:session', { token: ana.token });
  await ask(bia, 'call:end', { to: ana.id }); // bia's app gives up on the lost connection
  assert.equal((await ask(caio, 'call:invite', { to: ana.id })).ok, true);
});

test('calling again from the reopened app ends the call it had', async () => {
  await talking(bia, ana);
  assert.equal((await ask(ana, 'call:invite', { to: caio.id })).ok, true);
  assert.equal((await bia.seen.of('call:end')).length, 1);
});

test('a call can be ended after the friendship is', async () => {
  await talking(bia, ana);
  await ask(ana, 'friend:remove', { friendId: bia.id });
  await ask(ana, 'call:end', { to: bia.id });
  assert.equal((await bia.seen.of('call:end')).length, 1);
  assert.equal((await ask(caio, 'call:invite', { to: bia.id })).ok, true);
});

test('only friends and members can use the new events', async () => {
  const stranger = await person('zeca');
  assert.deepEqual(await ask(stranger, 'call:reconnect', { to: ana.id }), { error: 'not_friends' });
  await ask(ana, 'call:group-start', { groupId: group.id });
  assert.deepEqual(await ask(ana, 'call:offer', { to: stranger.id }), { error: 'not_friends' });
  assert.deepEqual(await ask(stranger, 'call:group-decline', { groupId: group.id }), { error: 'not_member' });
  assert.deepEqual(await call(open(), 'call:group-decline', { groupId: group.id }), { error: 'unauthorized' });
});

test('giving up right after calling or joining leaves nothing behind', async () => {
  bia.socket.emit('call:invite', { to: ana.id });
  bia.socket.emit('call:cancel', { to: ana.id });
  assert.equal((await ana.seen.of('call:cancelled')).length, 1);
  bia.socket.emit('call:group-start', { groupId: group.id });
  bia.socket.emit('call:group-leave', { groupId: group.id });
  assert.deepEqual((await caio.seen.of('call:group-roster')).at(-1).participantIds, []);
  assert.equal((await ask(caio, 'call:invite', { to: bia.id })).ok, true);
});

test('the same app open twice stops ringing in one window when the other answers', async () => {
  const socket = open();
  const second = { socket, seen: record(socket) };
  await call(socket, 'auth:session', { token: ana.token });
  await talking(bia, ana);
  assert.deepEqual(await second.seen.of('call:cancelled'), [{ from: bia.id, reason: 'answered' }]);
  assert.deepEqual(await ana.seen.of('call:cancelled'), []);
});

test('nothing about a connection gets through before the call is answered', async () => {
  await ask(bia, 'call:invite', { to: ana.id });
  await ask(bia, 'call:offer', { to: ana.id, sdp: 'x' });
  await ask(bia, 'call:ice-candidate', { to: ana.id, candidate: 'x' });
  assert.deepEqual(await ana.seen.of('call:offer'), []);
  assert.deepEqual(await ana.seen.of('call:ice-candidate'), []);
});

test('losing the connection while calling or joining leaves nobody in the call', async (t) => {
  await ask(bia, 'call:group-start', { groupId: group.id });
  const users = Object.getPrototypeOf(server.collection('users'));
  const { findOne } = users;
  users.findOne = async function slow(...args) { await pause(15); return findOne.apply(this, args); };
  t.after(() => { users.findOne = findOne; });
  for (const [event, payload] of [['call:group-join', { groupId: group.id }], ['call:invite', { to: caio.id }]]) {
    const lost = open();
    await call(lost, 'auth:session', { token: ana.token });
    lost.emit(event, payload);
    await pause(8);
    lost.disconnect();
    await pause(300);
  }
  assert.deepEqual(await caio.seen.of('call:incoming'), []);
  await ask(bia, 'call:group-leave', { groupId: group.id });
  assert.deepEqual((await caio.seen.of('call:group-roster')).at(-1).participantIds, []);
  assert.deepEqual(await ask(caio, 'call:invite', { to: ana.id }), { ok: true });
});
