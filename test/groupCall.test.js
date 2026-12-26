const { test, before, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createPlatforms, settle, agree, FakeStream, FakeTrack } = require('./helpers/fakeRtc');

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

function alone() {
  const [ana] = createPlatforms('ana');
  ana.call = new GroupCallManager(ana.platform);
  open.push(ana.call);
  return ana;
}

test('leaving while the microphone is being asked for leaves it off', async () => {
  const ana = alone();
  const track = new FakeTrack('audio');
  let give;
  ana.nextMicrophone = () => new Promise((resolve) => { give = () => resolve(new FakeStream([track])); });
  ana.call.startGroupCall({ id: 'turma' });
  ana.call.leaveCall();
  give();
  await settle();
  assert.equal(track.stopped, true);
  assert.equal(ana.call.localStream, null);
  assert.deepEqual(ana.toasts, []);
  assert.ok(!ana.sent.some((s) => s.event === 'call:group-start'));
});

test('leaving while still joining connects to no one', async () => {
  const [ana, bia] = createPlatforms('ana', 'bia');
  for (const person of [ana, bia]) {
    person.call = new GroupCallManager(person.platform);
    open.push(person.call);
  }
  await ana.call.startGroupCall({ id: 'turma' });
  await settle();
  const send = bia.platform.emit;
  bia.platform.emit = (event, payload) => {
    if (event === 'call:group-join') setImmediate(() => bia.call.leaveCall());
    return event === 'call:group-join' ? send(event, payload).then((r) => new Promise((done) => { setTimeout(() => done(r), 5); })) : send(event, payload);
  };
  bia.call.acceptIncoming();
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  await settle();
  assert.equal(bia.call.peers.size, 0);
  assert.equal(bia.connections.length, 0);
});

test('being in a call on another device is explained', async () => {
  const ana = alone();
  ana.refusals['call:group-start'] = 'in_call_elsewhere';
  ana.refusals['call:group-join'] = 'in_call_elsewhere';
  await ana.call.startGroupCall({ id: 'turma' });
  ana.call.joinActiveCall({ id: 'turma' });
  await settle();
  assert.equal(ana.call.state, 'idle');
  assert.deepEqual(ana.toasts, Array(2).fill('Você já está em uma chamada em outro aparelho'));
});

test('a phone call silences both ways and restores what was there', async () => {
  const { ana, bia } = await connected();
  const track = ana.call.localStream.getAudioTracks()[0];
  ana.call.setHeld(true);
  await settle();
  assert.equal(track.enabled, false);
  assert.ok(ana.voices.every((v) => v.muted));
  assert.equal(bia.call.peers.get('ana').micMuted, true);
  await ana.call.rejoin(); // back online in the middle of it
  await settle();
  assert.ok(ana.voices.every((v) => v.muted));
  ana.call.setHeld(false);
  await settle();
  assert.equal(track.enabled, true);
  assert.ok(ana.voices.filter((v) => !v.stopped).every((v) => !v.muted));
  assert.equal(bia.call.peers.get('ana').micMuted, false);
});

test('declining a group call tells the server', () => {
  const ana = alone();
  ana.deliver('call:group-incoming', { group: { id: 'turma' }, from: { id: 'bia' } });
  ana.call.declineIncoming();
  assert.equal(ana.call.state, 'idle');
  assert.deepEqual(ana.sent, [{ event: 'call:group-decline', payload: { groupId: 'turma' } }]);
});

test('a group call stops ringing after 55 seconds', () => {
  const ana = alone();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    ana.deliver('call:group-incoming', { group: { id: 'turma' }, from: { id: 'bia' } });
    mock.timers.tick(54999);
    assert.equal(ana.call.state, 'ringing');
    mock.timers.tick(1);
    assert.equal(ana.call.state, 'idle');
  } finally { mock.timers.reset(); }
});

test('people of a group who start sharing together see and hear each other', async () => {
  const { ana, bia, caio } = await connected();
  bia.nextScreen = async () => new FakeStream([new FakeTrack('video')]);
  await Promise.all([ana, bia, caio].map(({ call }) => call.toggleScreenShare()));
  await settle();
  const link = (one, other) => one.call.peers.get(other.call === ana.call ? 'ana' : other.call === bia.call ? 'bia' : 'caio').pc;
  for (const [one, other] of [[ana, bia], [bia, caio], [ana, caio]]) assert.ok(agree(link(one, other), link(other, one)));
  const kinds = (person, id) => person.call.peers.get(id).remoteScreenStream.getTracks().map((t) => t.kind).sort();
  assert.deepEqual([kinds(bia, 'ana'), kinds(ana, 'bia'), kinds(bia, 'caio')], [['audio', 'video'], ['video'], ['audio', 'video']]);
});

test('deafening and phone calls silence every shared screen', async () => {
  const { ana, bia, caio } = await connected();
  const heard = [];
  caio.platform.onScreenSound = (userId) => heard.push(userId);
  await ana.call.toggleScreenShare();
  await bia.call.toggleScreenShare();
  await settle();
  const on = () => ['ana', 'bia'].map((id) => caio.call.peers.get(id).remoteScreenStream.getAudioTracks()[0].enabled);
  assert.deepEqual([heard, on()], [['ana', 'bia'], [true, true]]);
  caio.call.toggleDeafen();
  assert.deepEqual(on(), [false, false]);
  caio.call.toggleDeafen();
  caio.call.setHeld(true);
  assert.deepEqual(on(), [false, false]);
});

test('a share the system ends is told once, and the group call goes on', async () => {
  const { ana, bia } = await connected();
  let told = 0;
  ana.platform.onShareEnded = () => { told += 1; };
  await ana.call.toggleScreenShare();
  await settle();
  ana.call.localScreenStream.getVideoTracks()[0].onended();
  await settle();
  assert.deepEqual([told, ana.call.sharingLocal, bia.call.peers.get('ana').remoteSharing, ana.call.state], [1, false, false, 'connected']);
});

test('asking twice while the screen is being chosen captures once', async () => {
  const { ana } = await connected();
  const asked = [];
  ana.nextScreen = () => new Promise((resolve) => { asked.push(resolve); });
  ana.call.toggleScreenShare();
  ana.call.toggleScreenShare();
  asked.forEach((choose) => choose(new FakeStream([new FakeTrack('video')])));
  await settle();
  assert.deepEqual([asked.length, ana.call.sharingLocal], [1, true]);
});

test('whoever joins during a share sees and hears it', async () => {
  const { ana, bia, caio } = await connected();
  caio.call.leaveCall();
  await settle();
  await ana.call.toggleScreenShare();
  await settle();
  caio.call.joinActiveCall({ id: 'turma' });
  await settle();
  const kinds = (person) => person.call.peers.get('ana').remoteScreenStream?.getTracks().map((t) => t.kind).sort();
  assert.deepEqual(kinds(caio), ['audio', 'video']);
  assert.deepEqual(kinds(bia), ['audio', 'video']);
  assert.ok(caio.call.peers.get('ana').remoteSharing);
  assert.deepEqual(heard(caio), ['ana', 'bia']);
});

test('a group share shows at once, reaches everyone and can start again, without answers from the server', async () => {
  const { ana, bia, caio } = await connected();
  ana.answered = (event) => (event === 'call:group-offer' ? new Promise(() => {}) : null);
  let shown = null;
  ana.call.onUpdate(() => { shown = ana.call.sharingLocal; });
  const seen = () => [bia, caio].map((person) => person.call.peers.get('ana').remoteSharing);
  for (const on of [true, false, true]) {
    ana.call.toggleScreenShare();
    await settle();
    assert.equal(shown, on);
    assert.deepEqual(seen(), [on, on]);
  }
});

test('a group share that fails is over', async () => {
  const { ana, bia } = await connected();
  const screen = new FakeStream([new FakeTrack('video')]);
  ana.nextScreen = async () => screen;
  ana.connections[1].addTrack = () => { throw new Error('InvalidStateError'); };
  await ana.call.toggleScreenShare();
  await settle();
  assert.deepEqual([ana.call.sharingLocal, screen.getVideoTracks()[0].stopped, ana.toasts.length], [false, true, 1]);
  assert.equal(bia.call.peers.get('ana').remoteSharing, false);
});

test('an offer that arrives while still joining does not end the call', async () => {
  const { ana, bia, caio } = await connected();
  caio.call.leaveCall();
  await settle();
  caio.answered = async (event) => {
    if (event !== 'call:group-join') return;
    await ana.call.toggleScreenShare(); // reaches whoever is joining before their own offer
    await settle();
  };
  caio.call.joinActiveCall({ id: 'turma' });
  await settle();
  await settle();
  assert.equal(caio.call.state, 'connected');
  assert.deepEqual(heard(caio), ['ana', 'bia']);
  assert.ok(caio.call.peers.get('ana').remoteSharing);
  assert.ok(bia.call.peers.has('caio'));
});
