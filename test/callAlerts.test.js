// Calls to phones whose app is closed.
const { test, before, beforeEach, afterEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { befriend, call, connect, fakePush, pause, record, register, startTestServer } = require('./helpers/server');

const push = fakePush();
let server;
let sockets = [];
let ana; let bia; let caio;
let phone; // where bia's closed phone is alerted
let n = 0;

const open = () => { const s = connect(server.url, { auth: { media: 'url' } }); sockets.push(s); return s; };
async function person(name) {
  const socket = open();
  const { user, token } = await register(socket, name + n);
  return { socket, user, token, id: user.id, username: user.username, seen: record(socket) };
}
async function back(who) {
  const socket = open();
  const seen = record(socket);
  await call(socket, 'auth:session', { token: who.token });
  return { ...who, socket, seen };
}
async function another(who) {
  const socket = open();
  const { token } = await call(socket, 'auth:login', { username: who.username, password: 'senha-teste' });
  return { ...who, socket, token, seen: record(socket) };
}
const ask = (who, event, payload) => call(who.socket, event, payload);
async function close(who, pushId) {
  if (pushId) await ask(who, 'push:register', { pushId });
  who.socket.disconnect();
  await pause(40);
}
const decline = (ticket) => fetch(`${server.url}/calls/decline`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }),
}).then((res) => res.status);
const over = (kind, id) => ({ type: 'callOver', kind, id });
/** What was sent, besides the ticket of each call. */
const told = (sent) => sent.map(({ data: { ticket, ...data } }) => data);

before(async () => { server = await startTestServer({ push }); });
beforeEach(async () => {
  n += 1;
  [ana, bia, caio] = await Promise.all(['ana', 'bia', 'caio'].map(person));
  await befriend(ana.socket, bia.socket, bia.user);
  await befriend(ana.socket, caio.socket, caio.user);
  await befriend(bia.socket, caio.socket, caio.user);
  push.gone.clear();
  push.failing = false;
  phone = `fid-bia${n}`;
  await close(bia, phone);
  await push.taken();
});
afterEach(() => { sockets.forEach((s) => s.disconnect()); sockets = []; });
after(() => setImmediate(() => process.exit()));

test('calling someone whose app is closed rings the phone', async () => {
  assert.deepEqual(await ask(ana, 'call:invite', { to: bia.id }), { ok: true });
  const [sent, ...more] = await push.taken();
  const { ticket, ...data } = sent.data;
  assert.deepEqual({ ...sent, data }, {
    id: phone, ttlSeconds: 45,
    data: { type: 'call', kind: 'direct', id: ana.id, title: ana.username, text: 'Chamada de voz' },
  });
  assert.match(ticket, /^[0-9a-f]{64}$/);
  assert.deepEqual(more, []);
});

test('offline only when no device can be reached', async () => {
  push.gone.add(phone);
  assert.deepEqual(await ask(ana, 'call:invite', { to: bia.id }), { error: 'offline' });
  assert.deepEqual(await ask(ana, 'call:invite', { to: caio.id }), { ok: true }); // free to try someone else
  await ask(ana, 'call:cancel', { to: caio.id });
  assert.deepEqual(await ask(ana, 'call:invite', { to: bia.id }), { error: 'offline' }); // forgotten by now
  bia = await back(bia);
  await close(bia, `${phone}-b`);
  push.failing = true;
  assert.deepEqual(await ask(ana, 'call:invite', { to: bia.id }), { error: 'offline' });
  assert.deepEqual((await push.taken()).filter((s) => s.data.type === 'callOver'), []);
});

test('giving up does not wait for Google', async () => {
  const { send } = push;
  let answer;
  push.send = () => new Promise((resolve) => { answer = () => resolve({ delivered: [phone], gone: [] }); });
  try {
    const invited = ask(ana, 'call:invite', { to: bia.id });
    await pause(60);
    assert.deepEqual(await ask(ana, 'call:cancel', { to: bia.id }), { ok: true });
    assert.deepEqual(await ask(caio, 'call:invite', { to: ana.id }), { ok: true });
    answer();
    await invited;
    assert.deepEqual(await ask(caio, 'call:cancel', { to: ana.id }), { ok: true });
  } finally { push.send = send; }
});

test('a failed alert does not end a newer call', async () => {
  const { send } = push;
  let answer;
  push.send = () => new Promise((resolve) => { answer = () => resolve({ delivered: [], gone: [] }); });
  try {
    const invited = ask(ana, 'call:invite', { to: bia.id });
    await pause(60);
    await ask(ana, 'call:cancel', { to: bia.id });
    await ask(ana, 'call:invite', { to: caio.id });
    answer();
    await invited;
    assert.deepEqual(await ask(caio, 'call:accept', { to: ana.id }), { ok: true });
  } finally { push.send = send; }
});

test('connected and closed devices ring together', async () => {
  const desktop = await another(bia);
  await ask(ana, 'call:invite', { to: bia.id });
  assert.equal((await desktop.seen.of('call:incoming')).length, 1);
  assert.deepEqual((await push.taken()).map((s) => s.id), [phone]);
});

test('the phone stops when the caller gives up', async () => {
  await ask(ana, 'call:invite', { to: bia.id });
  const [{ data: { ticket } }] = await push.taken();
  await ask(ana, 'call:cancel', { to: bia.id });
  // The ticket tells which call: alerts may arrive in another order, or after a new call.
  assert.deepEqual(await push.taken(), [{ id: phone, data: { ...over('direct', ana.id), ticket }, ttlSeconds: 45 }]);
});

test('the phone stops when the call is answered or declined elsewhere', async () => {
  const desktop = await another(bia);
  for (const event of ['call:decline', 'call:accept']) {
    await ask(ana, 'call:invite', { to: bia.id });
    await push.taken();
    await ask(desktop, event, { to: ana.id });
    assert.deepEqual(told(await push.taken()), [over('direct', ana.id)], event);
  }
});

test('the phone stops when the caller calls someone else', async () => {
  await ask(ana, 'call:invite', { to: bia.id });
  await push.taken();
  await ask(ana, 'call:invite', { to: caio.id });
  assert.deepEqual(told(await push.taken()), [over('direct', ana.id)]);
});

test('a phone that opens asks and gets the call', async () => {
  await ask(ana, 'call:invite', { to: bia.id });
  await push.taken();
  bia = await back(bia);
  assert.deepEqual(await ask(bia, 'call:pending'), { ringing: true });
  const [caller] = await bia.seen.of('call:incoming');
  assert.equal(caller.id, ana.id);
  assert.deepEqual(await ask(bia, 'call:accept', { to: ana.id }), { ok: true });
  assert.equal((await ana.seen.of('call:accepted')).length, 1);
  assert.deepEqual(await push.taken(), []); // this phone already knows
});

test('asking too late says no', async () => {
  await ask(ana, 'call:invite', { to: bia.id });
  await ask(ana, 'call:cancel', { to: bia.id });
  bia = await back(bia);
  assert.deepEqual(await ask(bia, 'call:pending'), { ringing: false });
  assert.deepEqual(await bia.seen.of('call:incoming'), []);
  assert.deepEqual(await call(open(), 'call:pending', {}), { error: 'unauthorized' });
});

test('the caller and whoever already answered are not asked to answer', async () => {
  await ask(ana, 'call:invite', { to: caio.id });
  assert.deepEqual(await ask(ana, 'call:pending'), { ringing: false });
  await ask(caio, 'call:accept', { to: ana.id });
  assert.deepEqual(await ask(caio, 'call:pending'), { ringing: false });
});

test('declining without opening the app tells the caller', async () => {
  const desktop = await another(bia);
  await ask(ana, 'call:invite', { to: bia.id });
  const [{ data: { ticket } }] = await push.taken();
  assert.equal(await decline(ticket), 204);
  assert.deepEqual(await ana.seen.of('call:declined'), [{ from: bia.id }]);
  assert.deepEqual(await desktop.seen.of('call:cancelled'), [{ from: ana.id, reason: 'declined' }]);
  assert.equal(await decline(ticket), 404);
  await ask(ana, 'call:invite', { to: bia.id });
  assert.equal(await decline(ticket), 404); // it was for the other call
  assert.equal((await ana.seen.of('call:declined')).length, 1);
});

test('a ticket that is not one is refused', async () => {
  for (const ticket of [undefined, null, 7, {}, '', '__proto__', 'f'.repeat(64)]) assert.equal(await decline(ticket), 404);
  const broken = await fetch(`${server.url}/calls/decline`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
});

async function makeGroup() {
  bia = await back(bia);
  const { group } = await ask(ana, 'group:create', { name: 'turma', memberIds: [bia.id, caio.id] });
  await close(bia);
  await push.taken();
  return group;
}

test('a group call rings closed phones of whoever is free', async () => {
  const group = await makeGroup();
  await ask(ana, 'call:group-start', { groupId: group.id });
  const [{ id, ttlSeconds, data: { ticket, ...data } }, ...more] = await push.taken();
  assert.deepEqual({ id, ttlSeconds, data }, {
    id: phone, ttlSeconds: 45,
    data: { type: 'call', kind: 'group', id: group.id, title: 'turma', text: `${ana.username} iniciou uma chamada em grupo` },
  });
  assert.deepEqual(more, []);
  assert.ok(ticket);

  bia = await back(bia);
  assert.deepEqual(await ask(bia, 'call:pending'), { ringing: true });
  const [incoming] = await bia.seen.of('call:group-incoming');
  assert.equal(incoming.group.id, group.id);
  assert.deepEqual(incoming.group.activeCallMemberIds, [ana.id]);
  assert.equal(incoming.from.id, ana.id);
  assert.equal((await ask(bia, 'call:group-join', { groupId: group.id })).ok, true);
  assert.deepEqual(await ask(bia, 'call:pending'), { ringing: false });
  assert.deepEqual(await push.taken(), []);
});

test('whoever is in another call is not rung for a group', async () => {
  const group = await makeGroup();
  const desktop = await another(bia);
  await ask(caio, 'call:invite', { to: bia.id });
  await ask(desktop, 'call:accept', { to: caio.id });
  await push.taken();
  await ask(ana, 'call:group-start', { groupId: group.id });
  assert.deepEqual(await push.taken(), []);
});

test('entering another call stops a group from ringing the phone', async () => {
  const group = await makeGroup();
  const desktop = await another(bia);
  await ask(ana, 'call:group-start', { groupId: group.id });
  await push.taken();
  await ask(desktop, 'call:invite', { to: caio.id });
  assert.deepEqual(told(await push.taken()), [over('group', group.id)]);
});

test('declining a group by ticket stops only that person', async () => {
  const group = await makeGroup();
  const desktop = await another(bia);
  await ask(ana, 'call:group-start', { groupId: group.id });
  const [{ data: { ticket } }] = await push.taken();
  assert.equal(await decline(ticket), 204);
  assert.deepEqual((await desktop.seen.of('call:group-roster')).slice(-2).map((r) => r.participantIds), [[], [ana.id]]);
  assert.ok((await caio.seen.of('call:group-roster')).every((r) => r.participantIds.length));
  assert.equal((await ask(caio, 'call:pending')).ringing, true);
  assert.equal((await ask(desktop, 'call:pending')).ringing, false);
});

test('a group call that ends stops the phones still ringing', async () => {
  const group = await makeGroup();
  await ask(ana, 'call:group-start', { groupId: group.id });
  await push.taken();
  await ask(ana, 'call:group-leave', { groupId: group.id });
  assert.deepEqual(told(await push.taken()), [over('group', group.id)]);
  bia = await back(bia);
  assert.deepEqual(await ask(bia, 'call:pending'), { ringing: false });
});

test('do not disturb still rings', async () => {
  bia = await back(bia);
  await ask(bia, 'status:update', { status: 'dnd' });
  await close(bia);
  await ask(ana, 'call:invite', { to: bia.id });
  assert.equal((await push.taken()).length, 1);
});

test('a phone in the background is rung both ways', async () => {
  bia = await back(bia);
  await ask(bia, 'app:background', { background: true });
  await ask(ana, 'call:invite', { to: bia.id });
  assert.equal((await bia.seen.of('call:incoming')).length, 1);
  assert.deepEqual((await push.taken()).map((s) => s.id), [phone]);
});

test('without Firebase everything is as before', async () => {
  const plain = await startTestServer({ push: { enabled: false, send: async () => { throw new Error('não devia'); } } });
  const [a, b] = [connect(plain.url), connect(plain.url)];
  sockets.push(a, b);
  const [{ user: au }, { user: bu }] = [await register(a, 'duda'), await register(b, 'edu')];
  assert.ok(au && bu);
  await befriend(a, b, bu);
  await call(b, 'push:register', { pushId: 'x' });
  assert.deepEqual(await call(a, 'call:invite', { to: bu.id }), { ok: true });
  await call(a, 'call:cancel', { to: bu.id });
  b.disconnect();
  await pause(50);
  assert.deepEqual(await call(a, 'call:invite', { to: bu.id }), { error: 'offline' });
});
