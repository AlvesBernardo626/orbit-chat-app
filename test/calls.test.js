// The 1:1 and the group call of one app, together.
const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createPlatforms, settle } = require('./helpers/fakeRtc');

let createCalls;
before(async () => { ({ createCalls } = await import('../shared/client/calls.js')); });

const open = [];
afterEach(() => { open.splice(0).forEach((calls) => calls.hangUp()); });

function people(...names) {
  return createPlatforms(...names).map((person) => {
    person.calls = createCalls(person.platform);
    open.push(person.calls);
    return person;
  });
}
const group = { id: 'turma' };
const user = (id) => ({ id, username: id });

test('a friend calling during a group call hears that I am busy', async () => {
  const [ana, bia] = people('ana', 'bia');
  await bia.calls.group.startGroupCall(group);
  ana.calls.hangUp(); // it rang here
  ana.calls.direct.startCall(user('bia'));
  await settle();
  assert.equal(bia.calls.direct.state, 'idle');
  assert.deepEqual(ana.toasts, ['bia está em outra chamada']);
});

test('a group call never rings over a 1:1 call', async () => {
  const [ana, bia, caio] = people('ana', 'bia', 'caio');
  ana.calls.direct.startCall(user('bia'));
  await settle();
  await caio.calls.group.startGroupCall(group);
  assert.equal(bia.calls.group.state, 'idle');
  assert.equal(bia.calls.active(), bia.calls.direct);
});

test('a deleted group ends its call', async () => {
  const [ana] = people('ana');
  await ana.calls.group.startGroupCall(group);
  ana.deliver('group:deleted', { groupId: 'other' });
  assert.equal(ana.calls.active(), ana.calls.group);
  ana.deliver('group:deleted', { groupId: 'turma' });
  assert.equal(ana.calls.active(), null);
});

test('hangUp ends whatever is going on, ringing included', async () => {
  const [ana, bia] = people('ana', 'bia');
  const last = (person) => person.sent.at(-1)?.event;
  ana.calls.hangUp();
  assert.equal(last(ana), undefined);
  ana.calls.direct.startCall(user('bia'));
  await settle();
  bia.calls.hangUp();
  assert.equal(last(bia), 'call:decline');
  await settle();
  ana.calls.direct.startCall(user('bia'));
  await settle();
  ana.calls.hangUp();
  assert.equal(last(ana), 'call:cancel');
  await ana.calls.group.startGroupCall(group);
  bia.calls.hangUp();
  assert.equal(last(bia), 'call:group-decline');
  ana.calls.hangUp();
  assert.equal(last(ana), 'call:group-leave');
  assert.ok([ana, bia].every((p) => p.calls.active() === null));
});

test('a call that starts during a phone call waits in silence', async () => {
  const [ana] = people('ana');
  ana.calls.hold(true);
  await ana.calls.group.startGroupCall(group);
  assert.equal(ana.calls.group.localStream.getAudioTracks()[0].enabled, false);
  ana.calls.hold(false);
  assert.equal(ana.calls.group.localStream.getAudioTracks()[0].enabled, true);
});

test('coming back online rejoins the group, and restarts a 1:1 call only if asked', async () => {
  const [ana, bia] = people('ana', 'bia');
  ana.calls.direct.startCall(user('bia'));
  await settle();
  bia.calls.direct.acceptIncoming();
  await settle();
  const offers = () => ana.sent.filter((s) => s.event === 'call:offer').length;
  ana.calls.restored();
  await settle();
  assert.equal(offers(), 1);
  bia.calls.restored({ restart: true });
  await settle();
  assert.equal(offers(), 2);
  ana.calls.hangUp();
  await ana.calls.group.startGroupCall(group);
  ana.calls.restored();
  await settle();
  assert.equal(ana.sent.filter((s) => s.event === 'call:group-join').length, 1);
});
