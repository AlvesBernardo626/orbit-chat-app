const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createPlatforms, settle, FakeStream, FakeTrack } = require('./helpers/fakeRtc');

let CallManager;
before(async () => { ({ CallManager } = await import('../shared/client/call.js')); });

const open = [];
afterEach(() => { open.splice(0).forEach((manager) => manager.endCall()); });

function setup() {
  const [ana, bia] = createPlatforms('ana', 'bia');
  for (const person of [ana, bia]) {
    person.call = new CallManager(person.platform);
    open.push(person.call);
  }
  return { ana, bia };
}

async function connected() {
  const { ana, bia } = setup();
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  bia.call.acceptIncoming();
  await settle();
  return { ana, bia };
}

test('a call connects both sides and plays the other voice', async () => {
  const { ana, bia } = await connected();
  assert.equal(ana.call.state, 'connected');
  assert.equal(bia.call.state, 'connected');
  assert.deepEqual(ana.voices.map((v) => v.userId), ['bia']);
  assert.deepEqual(bia.voices.map((v) => v.userId), ['ana']);
});

test('ending a call silences it and releases the microphone on both sides', async () => {
  const { ana, bia } = await connected();
  const mics = [ana, bia].map((p) => p.call.localStream.getAudioTracks()[0]);
  ana.call.endCall();
  await settle();
  assert.equal(bia.call.state, 'idle');
  assert.ok(mics.every((mic) => mic.stopped));
  assert.ok([ana, bia].every((p) => p.voices[0].stopped));
});

test('declining stops the caller', async () => {
  const { ana, bia } = setup();
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  bia.call.declineIncoming();
  await settle();
  assert.equal(ana.call.state, 'idle');
  assert.deepEqual(ana.toasts, ['bia recusou a chamada']);
});

test('ICE candidates that arrive before the offer are not lost', async () => {
  const { bia } = setup();
  bia.deliver('call:incoming', { id: 'ana', username: 'ana' });
  await bia.call.acceptIncoming();
  bia.deliver('call:ice-candidate', { from: 'ana', candidate: 'primeiro' });
  bia.deliver('call:ice-candidate', { from: 'ana', candidate: 'segundo' });
  bia.deliver('call:offer', { from: 'ana', sdp: { type: 'offer', tracks: [] } });
  await settle();
  assert.deepEqual(bia.connections[0].candidates, ['primeiro', 'segundo']);
});

test('undeafening keeps a mic that was already muted', async () => {
  const { ana } = await connected();
  ana.call.toggleMic();
  ana.call.toggleDeafen();
  assert.equal(ana.voices[0].muted, true);
  ana.call.toggleDeafen();
  assert.equal(ana.voices[0].muted, false);
  assert.equal(ana.call.micMuted, true);
  assert.equal(ana.call.localStream.getAudioTracks()[0].enabled, false);
});

test('undeafening opens a mic that was not muted', async () => {
  const { ana } = await connected();
  ana.call.toggleDeafen();
  assert.equal(ana.call.localStream.getAudioTracks()[0].enabled, false);
  ana.call.toggleDeafen();
  assert.equal(ana.call.localStream.getAudioTracks()[0].enabled, true);
});

test('a call that ends while a screen is being chosen shares nothing', async () => {
  const { ana, bia } = await connected();
  let choose;
  ana.nextScreen = () => new Promise((resolve) => { choose = resolve; });
  const sharing = ana.call.toggleScreenShare();
  bia.call.endCall();
  await settle();
  const screen = new FakeStream([new FakeTrack('video')]);
  choose(screen);
  await sharing;
  assert.equal(screen.getVideoTracks()[0].stopped, true);
  assert.equal(ana.call.sharingLocal, false);
});

test('the second audio from a peer is the shared screen sound', async () => {
  const { ana, bia } = await connected();
  await ana.call.toggleScreenShare();
  await settle();
  assert.equal(bia.call.remoteSharing, true);
  assert.equal(bia.call.remoteScreenStream.getVideoTracks().length, 1);
  assert.equal(bia.call.remoteScreenStream.getAudioTracks().length, 1);
  assert.equal(bia.voices.length, 1);
});

test('changing the volume reaches the voice being played', async () => {
  const { ana } = await connected();
  ana.call.setRemoteVolume(0.3);
  assert.equal(ana.voices[0].volume, 0.3);
});
