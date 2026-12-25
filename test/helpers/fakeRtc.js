// Stand-ins for WebRTC and the signaling server, enough to run the shared
// call code without a browser: tracks really travel from one side to the
// other through the offers and answers the code under test exchanges.
let nextId = 0;

class FakeTrack {
  constructor(kind) { this.id = `t${++nextId}`; this.kind = kind; this.enabled = true; this.stopped = false; }
  stop() { this.stopped = true; }
}

class FakeStream {
  constructor(tracks = []) { this.tracks = [...tracks]; }
  addTrack(track) { this.tracks.push(track); }
  getTracks() { return [...this.tracks]; }
  getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
  getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
}

class FakePeerConnection extends EventTarget {
  constructor() {
    super();
    this.connectionState = 'new';
    this.signalingState = 'stable';
    this.localDescription = null;
    this.remoteDescription = null;
    this.senders = [];
    this.candidates = [];
    this.received = new Set();
  }

  addTrack(track) {
    const sender = { track, getParameters: () => ({ encodings: [{}] }), setParameters: async () => {} };
    this.senders.push(sender);
    return sender;
  }

  removeTrack(sender) { this.senders = this.senders.filter((s) => s !== sender); }
  restartIce() {}
  async createOffer() { return { type: 'offer', tracks: this.senders.map((s) => s.track) }; }
  async createAnswer() { return { type: 'answer', tracks: this.senders.map((s) => s.track) }; }

  async setLocalDescription(description) {
    this.localDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
    this.onicecandidate({ candidate: { from: description.type } });
    this._connect();
  }

  async setRemoteDescription(description) {
    this.remoteDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
    for (const track of description.tracks) {
      if (this.received.has(track.id)) continue;
      this.received.add(track.id);
      this.ontrack({ track: Object.assign(new FakeTrack(track.kind), { id: track.id }) });
    }
    this._connect();
  }

  async addIceCandidate(candidate) {
    if (!this.remoteDescription) throw new Error('no remote description');
    this.candidates.push(candidate);
  }

  _connect() {
    if (!this.localDescription || !this.remoteDescription || this.connectionState !== 'new') return;
    this.connectionState = 'connected';
    this.dispatchEvent(new Event('connectionstatechange'));
  }

  close() { this.connectionState = 'closed'; }
}

const RENAMED = { 'call:cancel': 'call:cancelled', 'call:accept': 'call:accepted', 'call:decline': 'call:declined' };

/** Everyone named gets a `platform` for the call managers, all joined to the
 * same pretend server. Records what each side played, showed and sent;
 * `refusals[event]` is the error the server answers with. */
function createPlatforms(...names) {
  const people = new Map();
  const inCall = new Set();
  const user = (id) => ({ id, username: id });

  function deliver(id, event, payload) {
    const person = people.get(id);
    if (person) (person.handlers.get(event) || []).forEach((handler) => handler(payload));
  }
  const others = (id, list = people.keys()) => [...list].filter((other) => other !== id);

  async function request(from, event, payload) {
    const person = people.get(from);
    person.sent.push({ event, payload });
    await null;
    if (person.refusals[event]) throw new Error(person.refusals[event]);
    const { to, groupId } = payload;
    switch (event) {
      case 'call:invite': deliver(to, 'call:incoming', user(from)); break;
      case 'call:group-start':
        inCall.add(from);
        others(from).forEach((id) => deliver(id, 'call:group-incoming', { group: { id: groupId }, from: user(from) }));
        break;
      case 'call:group-join': {
        const present = others(from, inCall);
        inCall.add(from);
        present.forEach((id) => deliver(id, 'call:group-participant-joined', { groupId, user: user(from) }));
        return { participants: present.map(user) };
      }
      case 'call:group-leave':
        inCall.delete(from);
        inCall.forEach((id) => deliver(id, 'call:group-participant-left', { groupId, userId: from }));
        break;
      case 'call:group-mic-state':
      case 'screenshare:group-state':
        others(from, inCall).forEach((id) => deliver(id, event, { ...payload, userId: from }));
        break;
      default: deliver(to, RENAMED[event] || event, { ...payload, from });
    }
    return { ok: true };
  }

  for (const id of names) {
    const person = {
      handlers: new Map(), sent: [], voices: [], toasts: [], connections: [], refusals: {},
      nextMicrophone: async () => new FakeStream([new FakeTrack('audio')]),
      nextScreen: async () => new FakeStream([new FakeTrack('video'), new FakeTrack('audio')]),
      deliver: (event, payload) => deliver(id, event, payload),
    };
    person.platform = {
      emit: (event, payload = {}) => request(id, event, payload),
      on: (event, handler) => {
        if (!person.handlers.has(event)) person.handlers.set(event, []);
        person.handlers.get(event).push(handler);
      },
      socket: { connected: true },
      getIceServers: () => [],
      toast: (text) => person.toasts.push(text),
      rtc: {
        RTCPeerConnection: class extends FakePeerConnection {
          constructor(config) { super(config); person.connections.push(this); }
        },
        RTCSessionDescription: class { constructor(description) { Object.assign(this, description); } },
        MediaStream: FakeStream,
      },
      getMicrophone: () => person.nextMicrophone(),
      captureScreen: () => person.nextScreen(),
      tuneShare: async () => {},
      playVoice: (userId, stream, { muted }) => {
        const voice = { userId, stream, muted, volume: null, stopped: false };
        person.voices.push(voice);
        return {
          setMuted: (value) => { voice.muted = value; },
          setVolume: (value) => { voice.volume = value; },
          stop: () => { voice.stopped = true; },
        };
      },
      trackSpeaking: () => ({ isSpeaking: () => false, stop: () => {} }),
    };
    people.set(id, person);
  }
  return names.map((id) => people.get(id));
}

/** Lets every pending promise in the pretend exchange settle. */
async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
}

module.exports = { createPlatforms, settle, FakeStream, FakeTrack };
