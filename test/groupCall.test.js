const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createPlatforms, settle, FakeStream, FakeTrack } = require('./helpers/fakeRtc');

let GroupCallManager;
before(async () => { ({ GroupCallManager } = await import('../shared/client/groupCall.js')); });

const open = [];
afterEach(() => { open.splice(0).forEach((manager) => manager.leaveCall()); });

async function connected() {
  const people = createPlatforms('ana', 'bia', 'caio');
  for (const person of people) {
    person.call = new GroupCallManager(person.platform);
    open.push(person.call);
  }
  const [ana, bia, caio] = people;
  ana.call.startGroupCall({ id: 'turma' });
  await settle();
  bia.call.acceptIncoming();
  await settle();
  caio.call.acceptIncoming();
  await settle();
  return { ana, bia, caio };
}

const heard = (person) => person.voices.filter((v) => !v.stopped).map((v) => v.userId).sort();

test('everyone in a group call hears everyone else', async () => {
  const { ana, bia, caio } = await connected();
  assert.deepEqual(heard(ana), ['bia', 'caio']);
  assert.deepEqual(heard(bia), ['ana', 'caio']);
  assert.deepEqual(heard(caio), ['ana', 'bia']);
});

test('someone leaving is silenced for the others only', async () => {
  const { ana, bia, caio } = await connected();
  bia.call.leaveCall();
  await settle();
  assert.deepEqual(heard(ana), ['caio']);
  assert.deepEqual(heard(caio), ['ana']);
  assert.deepEqual(heard(bia), []);
});

test('ICE candidates that arrive before their sender is known are not lost', async () => {
  const [ana] = createPlatforms('ana');
  ana.call = new GroupCallManager(ana.platform);
  open.push(ana.call);
  await ana.call.startGroupCall({ id: 'turma' });
  ana.deliver('call:group-ice-candidate', { groupId: 'turma', from: 'bia', candidate: 'cedo' });
  ana.deliver('call:group-offer', { groupId: 'turma', from: 'bia', sdp: { type: 'offer', tracks: [] } });
  await settle();
  assert.deepEqual(ana.connections[0].candidates, ['cedo']);
});

test('undeafening keeps a mic that was already muted', async () => {
  const { ana } = await connected();
  ana.call.toggleMic();
  ana.call.toggleDeafen();
  assert.ok(ana.voices.every((v) => v.muted));
  ana.call.toggleDeafen();
  assert.ok(ana.voices.every((v) => !v.muted));
  assert.equal(ana.call.micMuted, true);
});

test('a call left while a screen is being chosen shares nothing', async () => {
  const { ana } = await connected();
  let choose;
  ana.nextScreen = () => new Promise((resolve) => { choose = resolve; });
  const sharing = ana.call.toggleScreenShare();
  ana.call.leaveCall();
  const screen = new FakeStream([new FakeTrack('video')]);
  choose(screen);
  await sharing;
  assert.equal(screen.getVideoTracks()[0].stopped, true);
  assert.equal(ana.call.sharingLocal, false);
});

test('rejoining keeps the mic muted and tells the others', async () => {
  const { ana, bia } = await connected();
  bia.call.toggleMic();
  await settle();
  bia.sent.length = 0;
  await bia.call.rejoin();
  await settle();
  assert.equal(bia.call.micMuted, true);
  assert.equal(bia.call.localStream.getAudioTracks()[0].enabled, false);
  assert.deepEqual(bia.sent.find((s) => s.event === 'call:group-mic-state').payload, { groupId: 'turma', muted: true });
  assert.deepEqual(heard(bia), ['ana', 'caio']);
  assert.equal(ana.call.peers.get('bia').micMuted, true);
});

test('changing one person\'s volume leaves the others alone', async () => {
  const { ana } = await connected();
  ana.call.setPeerVolume('bia', 0.4);
  assert.deepEqual(ana.voices.map((v) => [v.userId, v.volume]).sort(), [['bia', 0.4], ['caio', null]]);
});
