const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createPlatforms, settle, agree, FakeStream, FakeTrack } = require('./helpers/fakeRtc');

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

test('hearing twice of the same call does not decline it', async () => {
  const { ana, bia } = setup();
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  bia.deliver('call:incoming', { id: 'ana', username: 'ana' }); // from call:pending, as the phone app opens
  await settle();
  assert.equal(ana.call.state, 'calling');
  await bia.call.acceptIncoming();
  await settle();
  assert.equal(ana.call.state, 'connected');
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

/** Holds the microphone of someone until the test lets it open. */
function holdMicrophone(person) {
  const stream = new FakeStream([new FakeTrack('audio')]);
  let give;
  person.nextMicrophone = () => new Promise((resolve) => { give = () => resolve(stream); });
  return { track: stream.getAudioTracks()[0], open: async () => { give(); await settle(); } };
}

test('hanging up while the microphone is being asked for leaves it off', async () => {
  const { ana, bia } = setup();
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  const mic = holdMicrophone(bia);
  bia.call.acceptIncoming();
  await settle();
  bia.call.endCall();
  await mic.open();
  assert.equal(mic.track.stopped, true);
  assert.equal(bia.call.localStream, null);
  assert.equal(bia.call.state, 'idle');
  assert.deepEqual(bia.toasts, []);
  assert.ok(!bia.sent.some((s) => s.event === 'call:accept'));
});

test('a caller who gives up while the microphone opens leaves it off too', async () => {
  const { ana, bia } = setup();
  const mic = holdMicrophone(ana);
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  bia.call.acceptIncoming();
  await settle();
  ana.call.endCall();
  await mic.open();
  assert.equal(mic.track.stopped, true);
  assert.equal(ana.call.localStream, null);
  assert.deepEqual(ana.toasts, []);
});

test('answering a call that just ended says so and goes back to idle', async () => {
  const { ana, bia } = setup();
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  bia.refusals['call:accept'] = 'call_ended';
  await bia.call.acceptIncoming();
  assert.equal(bia.call.state, 'idle');
  assert.equal(bia.call.localStream, null);
  assert.deepEqual(bia.toasts, ['A chamada já tinha terminado']);
  assert.ok(!bia.sent.some((s) => s.event === 'call:end')); // would decline a new call from the same person
});

test('a refused microphone says what is missing', async () => {
  const { ana, bia } = setup();
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  bia.nextMicrophone = async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); };
  await bia.call.acceptIncoming();
  await settle();
  assert.deepEqual(bia.toasts, ['O Orbit precisa do microfone para a chamada']);
  assert.equal(ana.call.state, 'idle');
});

test('a busy friend is reported by name', async () => {
  const { ana, bia } = setup();
  ana.refusals['call:invite'] = 'busy';
  await ana.call.startCall({ id: 'bia', username: 'bia' });
  assert.equal(ana.call.state, 'idle');
  delete ana.refusals['call:invite'];
  bia.call.otherCall = () => true;
  ana.call.startCall({ id: 'bia', username: 'bia' });
  await settle();
  assert.equal(ana.call.state, 'idle');
  assert.deepEqual(ana.toasts, ['bia está em outra chamada', 'bia está em outra chamada']);
});

test('being in a call on another device is explained', async () => {
  const { ana } = setup();
  ana.refusals['call:invite'] = 'in_call_elsewhere';
  await ana.call.startCall({ id: 'bia', username: 'bia' });
  assert.deepEqual(ana.toasts, ['Você já está em uma chamada em outro aparelho']);
});

test('answered or declined on another device stops ringing', async () => {
  const { bia } = setup();
  for (const reason of ['answered', 'declined', undefined]) {
    bia.deliver('call:incoming', { id: 'ana', username: 'ana' });
    bia.deliver('call:cancelled', { from: 'ana', reason });
    assert.equal(bia.call.state, 'idle');
  }
  assert.deepEqual(bia.toasts, ['Você atendeu em outro aparelho', 'Chamada cancelada']);
});

test('a call cancelled while it is being answered ends', async () => {
  const { bia } = setup();
  bia.deliver('call:incoming', { id: 'ana', username: 'ana' });
  const mic = holdMicrophone(bia);
  bia.call.acceptIncoming();
  bia.deliver('call:cancelled', { from: 'ana' });
  assert.equal(bia.call.state, 'idle');
  await mic.open();
  assert.equal(mic.track.stopped, true);
  assert.deepEqual(bia.toasts, ['Chamada cancelada']);
});

test('either side can ask for a reconnection', async () => {
  const { ana, bia } = await connected();
  const offers = () => ana.sent.filter((s) => s.event === 'call:offer').length;
  assert.equal(offers(), 1);
  bia.call.reconnect();
  await settle();
  assert.equal(offers(), 2);
  ana.call.reconnect();
  await settle();
  assert.equal(offers(), 3);
  assert.ok(!bia.sent.some((s) => s.event === 'call:offer'));
});

test('a phone call silences both ways and restores what was there', async () => {
  const { ana, bia } = await connected();
  const track = ana.call.localStream.getAudioTracks()[0];
  ana.call.setHeld(true);
  await settle();
  assert.deepEqual([track.enabled, ana.voices[0].muted, bia.call.remoteMicMuted], [false, true, true]);
  assert.equal(ana.call.micMuted, false);
  ana.call.setHeld(false);
  await settle();
  assert.deepEqual([track.enabled, ana.voices[0].muted, bia.call.remoteMicMuted], [true, false, false]);
});

test('a mic muted before or during a phone call stays muted after it', async () => {
  const { ana, bia } = await connected();
  const track = ana.call.localStream.getAudioTracks()[0];
  ana.call.toggleMic();
  ana.call.setHeld(true);
  ana.call.setHeld(false);
  assert.equal(track.enabled, false);
  ana.call.setHeld(true);
  ana.call.toggleMic();
  assert.equal(track.enabled, false);
  ana.call.setHeld(false);
  await settle();
  assert.equal(track.enabled, true);
  assert.equal(bia.call.remoteMicMuted, false);
});

test('an offer does not open the microphone before the person answers', async () => {
  const { bia } = setup();
  let asked = 0;
  bia.nextMicrophone = async () => { asked += 1; return new FakeStream([new FakeTrack('audio')]); };
  bia.deliver('call:incoming', { id: 'ana', username: 'ana' });
  bia.deliver('call:offer', { from: 'ana', sdp: { type: 'offer', tracks: [] } });
  await settle();
  assert.equal(bia.call.state, 'ringing');
  assert.equal(asked, 0);
  assert.deepEqual(bia.connections, []);
});

test('a call that is answered but never connects ends by itself', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { bia } = setup();
  bia.deliver('call:incoming', { id: 'ana', username: 'ana' }); // and ana vanishes
  await bia.call.acceptIncoming();
  const [mic] = bia.call.localStream.getAudioTracks();
  t.mock.timers.tick(29000);
  assert.equal(bia.call.state, 'connected');
  t.mock.timers.tick(1000);
  await settle();
  assert.equal(bia.call.state, 'idle');
  assert.ok(mic.stopped);
  assert.deepEqual(bia.sent.at(-1), { event: 'call:end', payload: { to: 'ana' } });
});

/** ana shares with sound and bia without, at the same moment. */
async function shareTogether({ ana, bia }) {
  bia.nextScreen = async () => new FakeStream([new FakeTrack('video')]);
  await Promise.all([ana.call.toggleScreenShare(), bia.call.toggleScreenShare()]);
  await settle();
}

test('two people who start sharing together see and hear each other', async () => {
  const { ana, bia } = await connected();
  await shareTogether({ ana, bia });
  assert.ok(agree(ana.connections[0], bia.connections[0]));
  assert.deepEqual([ana, bia].map(({ call }) => call.remoteScreenStream.getTracks().map((t) => t.kind).sort()), [['video'], ['audio', 'video']]);
  assert.deepEqual([ana.voices.length, bia.voices.length], [1, 1]);
  await Promise.all([ana.call.toggleScreenShare(), bia.call.toggleScreenShare()]);
  await settle();
  assert.ok(agree(ana.connections[0], bia.connections[0]));
});

test('an offer that never reached the other side does not block theirs', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { ana, bia } = await connected();
  const { emit } = ana.platform;
  ana.platform.emit = async (event, payload) => (event === 'call:offer' ? { ok: true } : emit(event, payload));
  await ana.call.toggleScreenShare();
  await settle();
  ana.platform.emit = emit;
  t.mock.timers.tick(6000);
  await bia.call.toggleScreenShare();
  await settle();
  assert.equal(ana.call.remoteScreenStream.getVideoTracks().length, 1);
  assert.ok(agree(ana.connections[0], bia.connections[0]));
});

test('deafening and phone calls silence the shared screen too', async () => {
  const { ana, bia } = await connected();
  const heard = [];
  bia.platform.onScreenSound = (userId, track) => heard.push([userId, track.kind]);
  await ana.call.toggleScreenShare();
  await settle();
  const [sound] = bia.call.remoteScreenStream.getAudioTracks();
  assert.deepEqual(heard, [['ana', 'audio']]);
  const steps = [() => {}, () => bia.call.toggleDeafen(), () => bia.call.toggleDeafen(), () => bia.call.setHeld(true), () => bia.call.setHeld(false)];
  assert.deepEqual(steps.map((step) => { step(); return sound.enabled; }), [true, false, true, false, true]);
});

test('a screen that starts while deafened is silent', async () => {
  const { ana, bia } = await connected();
  bia.call.toggleDeafen();
  await ana.call.toggleScreenShare();
  await settle();
  assert.equal(bia.call.remoteScreenStream.getAudioTracks()[0].enabled, false);
});

test('a share the system ends is told once, and the call goes on', async () => {
  const { ana, bia } = await connected();
  let told = 0;
  ana.platform.onShareEnded = () => { told += 1; };
  await ana.call.toggleScreenShare();
  await settle();
  ana.call.localScreenStream.getVideoTracks()[0].onended();
  await settle();
  assert.deepEqual([told, ana.call.sharingLocal, bia.call.remoteSharing, ana.call.state], [1, false, false, 'connected']);
  await ana.call.toggleScreenShare();
  await ana.call.toggleScreenShare();
  assert.equal(told, 1);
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

/** The server takes this long to answer the offers of someone. */
function slowOffers(person, event = 'call:offer') {
  let answer;
  const answered = new Promise((resolve) => { answer = resolve; });
  person.answered = (asked) => (asked === event ? answered : null);
  return answer;
}

test('sharing shows at once, and can be stopped, while the server does not answer', async () => {
  const { ana, bia } = await connected();
  const answer = slowOffers(ana);
  const shown = [];
  ana.call.onUpdate(() => shown.push(ana.call.sharingLocal));
  ana.call.toggleScreenShare();
  await settle();
  assert.equal(shown.at(-1), true);
  ana.call.toggleScreenShare();
  answer();
  await settle();
  assert.deepEqual([shown.at(-1), bia.call.remoteSharing, bia.call.remoteScreenStream], [false, false, null]);
});

test('a share the server refuses is over for everyone', async () => {
  const { ana, bia } = await connected();
  const screen = new FakeStream([new FakeTrack('video')]);
  ana.nextScreen = async () => screen;
  ana.refusals['call:offer'] = 'nope';
  await ana.call.toggleScreenShare();
  await settle();
  assert.deepEqual([ana.call.sharingLocal, screen.getVideoTracks()[0].stopped, bia.call.remoteSharing], [false, true, false]);
  assert.equal(ana.connections[0].senders.length, 1);
  assert.equal(ana.toasts.length, 1);
});

test('after an answer that never comes, the screen can be shared again', async () => {
  const { ana, bia } = await connected();
  slowOffers(ana); // the connection to the server fell, and its answer was lost
  ana.call.toggleScreenShare();
  await settle();
  ana.call.toggleScreenShare();
  await settle();
  ana.answered = async () => {};
  await ana.call.toggleScreenShare();
  await settle();
  assert.deepEqual([ana.call.sharingLocal, bia.call.remoteSharing], [true, true]);
});

test('hanging up while a share starts says nothing about the share', async () => {
  const { ana } = await connected();
  const answer = slowOffers(ana);
  ana.call.toggleScreenShare();
  await settle();
  ana.call.endCall();
  answer();
  await settle();
  assert.deepEqual(ana.toasts, []);
});

test('a share stopped before the other side got to it leaves nothing there', async () => {
  const { ana, bia } = await connected();
  const [pc] = bia.connections;
  const take = pc.setRemoteDescription.bind(pc);
  let ready;
  const slow = new Promise((resolve) => { ready = resolve; });
  pc.setRemoteDescription = async (description) => { await slow; return take(description); };
  ana.call.toggleScreenShare();
  await settle();
  ana.call.toggleScreenShare();
  await settle();
  ready();
  await settle();
  assert.deepEqual([bia.call.remoteSharing, bia.call.remoteScreenStream], [false, null]);
});
