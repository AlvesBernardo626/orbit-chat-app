import { callProblem } from './callProblem.js';
import { createNegotiation } from './negotiation.js';
import { watchPeer } from './peerWatch.js';

// As long as a 1:1 call: people may still be in it, but nobody is answering.
const RINGING_MS = 55000;

class GroupCallManager {
  /** @param platform what each app provides: see renderer/js/services.js */
  constructor(platform) {
    this.platform = platform;
    this.state = 'idle'; // idle | ringing | connected
    this.groupId = null;
    this.group = null;
    this.connectedAt = null;
    this.localStream = null;
    this.micMuted = false;
    this._micMutedBeforeDeafen = false;
    this.deafened = false;
    /** On a regular phone call: silent both ways, whatever is muted here. */
    this.held = false;
    /** Whether the person is in a call this manager knows nothing about. */
    this.otherCall = () => false;
    this.sharingLocal = false;
    this.localScreenStream = null;
    this._localSpeakingTracker = null;
    this._ringTimer = null;
    this._callNumber = 0; // goes up when a call ends, for what was still being waited for
    /** peerId -> { pc, user, voice, remoteScreenStream, screenSender, negotiation, speakingTracker } */
    this.peers = new Map();
    /** peerId -> candidate[] — ICE candidates that arrived before _ensurePeer()
     * ran for that peer (a real race in a mesh: a peer's onicecandidate can
     * fire, and reach us, before we've processed the offer/participant-joined
     * event that would normally create its entry first). */
    this._orphanIceCandidates = new Map();
    this._listeners = [];
    this._bindSocket();
  }

  onUpdate(fn) { this._listeners.push(fn); }
  _notify() { this._listeners.forEach((fn) => fn(this)); }

  _bindSocket() {
    this.platform.on('call:group-incoming', (payload) => this._onIncoming(payload));
    this.platform.on('call:group-participant-joined', (payload) => this._onParticipantJoined(payload));
    this.platform.on('call:group-participant-left', (payload) => this._onParticipantLeft(payload));
    this.platform.on('call:group-offer', (payload) => this._onOffer(payload));
    this.platform.on('call:group-answer', (payload) => this._onAnswer(payload));
    this.platform.on('call:group-ice-candidate', (payload) => this._onIceCandidate(payload));
    this.platform.on('call:group-roster', (payload) => this._onRoster(payload));
    this.platform.on('screenshare:group-state', (payload) => this._onRemoteScreenState(payload));
    this.platform.on('call:group-mic-state', (payload) => this._onRemoteMicState(payload));
  }

  async startGroupCall(group) {
    if (this.state !== 'idle') return;
    const call = this._callNumber;
    this.state = 'connected';
    this.group = group;
    this.groupId = group.id;
    this.connectedAt = Date.now();
    this._notify();
    try {
      await this._ensureLocalAudio();
      await this.platform.emit('call:group-start', { groupId: group.id });
    } catch (err) {
      if (call !== this._callNumber) return;
      this.platform.toast(callProblem(err, 'Não foi possível iniciar a chamada em grupo'), 'err');
      this.leaveCall();
    }
  }

  acceptIncoming() {
    if (this.state !== 'ringing' || !this.group) return;
    this._joinMesh();
  }

  // Used when the group's call roster shows people already on a call —
  // join them directly instead of startGroupCall(), which would ring
  // everyone (including the people already connected) all over again.
  joinActiveCall(group) {
    if (this.state !== 'idle') return;
    this.group = group;
    this.groupId = group.id;
    this._joinMesh();
  }

  declineIncoming() {
    if (this.state !== 'ringing') return;
    this.platform.emit('call:group-decline', { groupId: this.groupId }).catch(() => {});
    this._resetIdle();
  }

  async _joinMesh() {
    const groupId = this.groupId;
    const call = this._callNumber;
    clearTimeout(this._ringTimer);
    this.state = 'connected';
    this.connectedAt = Date.now();
    this._notify();
    try {
      await this._ensureLocalAudio();
      await this._connectToParticipants(groupId);
    } catch (err) {
      if (call !== this._callNumber) return;
      this.platform.toast(callProblem(err, 'Não foi possível entrar na chamada em grupo'), 'err');
      this.leaveCall();
    }
  }

  async _connectToParticipants(groupId) {
    const call = this._callNumber;
    const res = await this.platform.emit('call:group-join', { groupId });
    if (call !== this._callNumber) return;
    for (const user of res.participants || []) {
      const entry = this._ensurePeer(user);
      entry.isOfferer = true;
      await this._addLocalTracks(entry);
      await entry.negotiation.offer().catch(() => {});
    }
    this._notify();
  }

  // The server drops people from group calls when their connection to it
  // falls, and everyone else hangs up on them — so once back online, start
  // over with fresh connections, keeping the mic and any screen share as is.
  async rejoin() {
    if (this.state !== 'connected') return;
    const { groupId } = this;
    const call = this._callNumber;
    this.peers.forEach((entry) => this._teardownPeer(entry));
    this.peers.clear();
    this._orphanIceCandidates.clear();
    this._notify();
    try {
      await this.platform.emit('call:group-leave', { groupId });
      if (call !== this._callNumber) return;
      await this._connectToParticipants(groupId);
      if (call !== this._callNumber) return;
      this._broadcastMicState();
      if (this.sharingLocal) this.platform.emit('screenshare:group-state', { groupId, sharing: true }).catch(() => {});
    } catch (err) {
      if (call !== this._callNumber) return;
      this.platform.toast(callProblem(err, 'Não foi possível voltar para a chamada em grupo'), 'err');
      this.leaveCall();
    }
  }

  leaveCall() {
    if (this.groupId) this.platform.emit('call:group-leave', { groupId: this.groupId }).catch(() => {});
    this._cleanupAll();
    this._resetIdle();
  }

  toggleMic() {
    if (!this.localStream) return;
    this.micMuted = !this.micMuted;
    this._applyMic();
    this._notify();
  }

  setHeld(held) {
    if (this.held === held) return;
    this.held = held;
    this._applyMic();
    this._applySound();
    this._notify();
  }

  toggleDeafen() {
    this.deafened = !this.deafened;
    this._applySound();

    // Deafening also mutes the mic (like Discord) — and un-deafening
    // restores whatever mute state the mic had right before, instead of
    // always force-unmuting someone who had muted themselves on purpose.
    if (this.localStream) {
      if (this.deafened) this._micMutedBeforeDeafen = this.micMuted;
      this.micMuted = this.deafened || this._micMutedBeforeDeafen;
      this._applyMic();
    }
    this._notify();
  }

  _silent() { return this.deafened || this.held; }

  _applySound() {
    this.peers.forEach((entry) => {
      if (entry.voice) entry.voice.setMuted(this._silent());
      this._applyScreenSound(entry);
    });
  }

  _applyScreenSound({ remoteScreenStream }) {
    if (remoteScreenStream) remoteScreenStream.getAudioTracks().forEach((track) => { track.enabled = !this._silent(); });
  }

  /** Makes the mic match what was chosen, and tells the others. */
  _applyMic() {
    if (!this.localStream) return;
    this.localStream.getAudioTracks().forEach((track) => { track.enabled = !this.micMuted && !this.held; });
    this._broadcastMicState();
  }

  _broadcastMicState() {
    if (this.groupId) this.platform.emit('call:group-mic-state', { groupId: this.groupId, muted: this.micMuted || this.held }).catch(() => {});
  }

  async toggleScreenShare() {
    if (this.state !== 'connected') return;
    const { groupId } = this;
    const call = this._callNumber;
    if (this.sharingLocal) {
      this._stopScreenShareLocal();
      this._notify();
      this.platform.emit('screenshare:group-state', { groupId, sharing: false }).catch(() => {});
      await this._renegotiate();
      return;
    }
    if (this._choosingScreenIn === call) return;
    this._choosingScreenIn = call;
    let stream;
    try {
      stream = await this.platform.captureScreen();
    } catch (err) {
      if (err.name !== 'NotAllowedError') this.platform.toast(this.platform.shareFailed, 'err');
      return;
    } finally {
      if (this._choosingScreenIn === call) this._choosingScreenIn = null;
    }
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    if (this.state !== 'connected' || this.groupId !== groupId) { // left while choosing a screen
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const audioTrack = stream.getAudioTracks()[0];
    this.localScreenStream = stream;
    this.sharingLocal = true;
    try {
      this.peers.forEach((entry, peerId) => {
        entry.screenSender = entry.pc.addTrack(track, stream);
        if (audioTrack) entry.screenAudioSender = entry.pc.addTrack(audioTrack, stream);
      });
      track.onended = () => {
        if (this.localScreenStream !== stream) return;
        this.toggleScreenShare();
        this.platform.onShareEnded?.();
      };
      this._notify(); // before anything that waits: the screen is being captured
      await this._tuneShares();
      if (this.localScreenStream !== stream) return; // already over
      await this._renegotiate();
      if (this.localScreenStream !== stream) return;
      this.platform.emit('screenshare:group-state', { groupId, sharing: true }).catch(() => {});
    } catch {
      if (this.localScreenStream !== stream) return;
      this.toggleScreenShare(); // never captured without being seen
      this.platform.toast(this.platform.shareFailed, 'err');
    }
  }

  /** Offers what is sent now to everyone at once: one lost answer must not
   * keep the rest waiting. */
  _renegotiate() {
    return Promise.all([...this.peers.values()].map((entry) => entry.negotiation.offer().catch(() => {})));
  }

  _stopScreenShareLocal() {
    this.peers.forEach((entry) => {
      if (entry.screenSender) {
        try { entry.pc.removeTrack(entry.screenSender); } catch { /* already gone */ }
        entry.screenSender = null;
      }
      if (entry.screenAudioSender) {
        try { entry.pc.removeTrack(entry.screenAudioSender); } catch { /* already gone */ }
        entry.screenAudioSender = null;
      }
    });
    if (this.localScreenStream) {
      this.localScreenStream.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
    }
    this.sharingLocal = false;
  }

  participantList() {
    return [...this.peers.values()];
  }

  elapsedSeconds() {
    if (!this.connectedAt) return 0;
    return Math.max(0, Math.floor((Date.now() - this.connectedAt) / 1000));
  }

  isLocalSpeaking() {
    return this._localSpeakingTracker ? this._localSpeakingTracker.isSpeaking() : false;
  }

  isPeerSpeaking(peerId) {
    const entry = this.peers.get(peerId);
    return entry && entry.speakingTracker ? entry.speakingTracker.isSpeaking() : false;
  }

  setPeerVolume(peerId, volume) {
    const entry = this.peers.get(peerId);
    if (entry && entry.voice) entry.voice.setVolume(volume);
  }

  // ---- socket handlers ----

  _onIncoming({ group, from }) {
    if (this.state !== 'idle' || this.otherCall()) return;
    this.state = 'ringing';
    this.group = group;
    this.groupId = group.id;
    this.ringingFrom = from;
    this._ringTimer = setTimeout(() => this._resetIdle(), RINGING_MS);
    this._notify();
  }

  _onRoster({ groupId, participantIds }) {
    if (this.state === 'ringing' && groupId === this.groupId && participantIds.length === 0) this._resetIdle();
  }

  // Share upload is split between viewers, so it changes as people come and go.
  _tuneShares() {
    return Promise.all([...this.peers.values()].map((entry) => (
      this.platform.tuneShare(entry.screenSender, entry.screenAudioSender, this.peers.size))));
  }

  async _onParticipantJoined({ groupId, user }) {
    if (groupId !== this.groupId || this.state !== 'connected') return;
    const stale = this.peers.get(user.id);
    if (stale) {
      this._teardownPeer(stale);
      this.peers.delete(user.id);
    }
    const entry = this._ensurePeer(user);
    await this._addLocalTracks(entry);
    this._notify();
  }

  _onParticipantLeft({ groupId, userId }) {
    if (groupId !== this.groupId) return;
    const entry = this.peers.get(userId);
    if (entry) {
      this._teardownPeer(entry);
      this.peers.delete(userId);
      this._tuneShares();
    }
    this._orphanIceCandidates.delete(userId);
    this._notify();
  }

  async _onOffer({ groupId, from, sdp }) {
    if (groupId !== this.groupId) return;
    let entry = this.peers.get(from);
    if (!entry) {
      entry = this._ensurePeer({ id: from });
      await this._addLocalTracks(entry);
    }
    const arriving = !entry.pc.remoteDescription;
    await entry.negotiation.receiveOffer(sdp).catch(() => {});
    // Whoever arrives only offers a voice, and an answer can't add to that.
    if (arriving && entry.screenSender) entry.negotiation.offer().catch(() => {});
    this._notify();
  }

  _onAnswer({ groupId, from, sdp }) {
    if (groupId !== this.groupId) return;
    const entry = this.peers.get(from);
    if (entry) entry.negotiation.receiveAnswer(sdp).catch(() => {});
  }

  _onIceCandidate({ groupId, from, candidate }) {
    if (groupId !== this.groupId || !candidate) return;
    const entry = this.peers.get(from);
    if (!entry) {
      // We don't know this peer yet — buffer it instead of dropping it;
      // _ensurePeer() drains this the moment the entry is created.
      if (!this._orphanIceCandidates.has(from)) this._orphanIceCandidates.set(from, []);
      this._orphanIceCandidates.get(from).push(candidate);
      return;
    }
    entry.negotiation.addCandidate(candidate);
  }

  _onRemoteScreenState({ groupId, userId, sharing }) {
    if (groupId !== this.groupId) return;
    const entry = this.peers.get(userId);
    if (!entry) return;
    const apply = () => {
      entry.remoteSharing = !!sharing;
      if (!sharing) entry.remoteScreenStream = null;
      this._notify();
    };
    apply();
    // The offer that started the share may still be on its way in.
    if (!sharing) entry.negotiation.afterwards(apply);
  }

  _onRemoteMicState({ groupId, userId, muted }) {
    if (groupId !== this.groupId) return;
    const entry = this.peers.get(userId);
    if (!entry) return;
    entry.micMuted = !!muted;
    this._notify();
  }

  // ---- internals ----

  _ensurePeer(user) {
    let entry = this.peers.get(user.id);
    if (entry) {
      entry.user = { ...entry.user, ...user };
      return entry;
    }
    const pc = new this.platform.rtc.RTCPeerConnection({ iceServers: this.platform.getIceServers() });
    entry = { pc, user, negotiation: null, voice: null, remoteScreenStream: null, remoteSharing: false, micMuted: false, micSender: null, screenSender: null, screenAudioSender: null, speakingTracker: null, isOfferer: false, stopWatching: null };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.platform.emit('call:group-ice-candidate', { groupId: this.groupId, to: user.id, candidate: event.candidate }).catch(() => {});
      }
    };
    const { groupId } = this;
    entry.negotiation = createNegotiation(pc, {
      insists: () => entry.isOfferer,
      toDescription: (sdp) => new this.platform.rtc.RTCSessionDescription(sdp),
      sendOffer: (sdp) => this.platform.emit('call:group-offer', { groupId, to: user.id, sdp }),
      sendAnswer: (sdp) => this.platform.emit('call:group-answer', { groupId, to: user.id, sdp }),
    });
    // Only the side that made the first offer restarts the connection.
    entry.stopWatching = watchPeer(pc, {
      onTrouble: () => {},
      onRestart: () => {
        if (!entry.isOfferer || !this.platform.socket.connected) return;
        pc.restartIce();
        entry.negotiation.offer().catch(() => {});
      },
      onRecovered: () => {},
      onLost: () => this.platform.toast(`Sem conexão com ${entry.user.username || 'um participante'}`, 'err'),
    });
    pc.ontrack = (event) => {
      if (event.track.kind === 'audio') {
        // Voice negotiates at call setup, well before screen share is even
        // possible to start — so the first audio track from a peer is
        // always their mic, and anything after that is their shared
        // screen's own sound, bundled into remoteScreenStream so it plays
        // together with the screen video.
        if (!entry.voice) {
          const stream = new this.platform.rtc.MediaStream();
          stream.addTrack(event.track);
          entry.voice = this.platform.playVoice(user.id, stream, { muted: this._silent() });
          entry.speakingTracker = this.platform.trackSpeaking(stream, () => event.receiver.getStats());
        } else {
          if (!entry.remoteScreenStream) entry.remoteScreenStream = new this.platform.rtc.MediaStream();
          entry.remoteScreenStream.addTrack(event.track);
          this._applyScreenSound(entry);
          this.platform.onScreenSound?.(user.id, event.track);
        }
      } else if (event.track.kind === 'video') {
        if (!entry.remoteScreenStream) entry.remoteScreenStream = new this.platform.rtc.MediaStream();
        entry.remoteScreenStream.addTrack(event.track);
        entry.remoteSharing = true;
        event.track.onended = () => {
          entry.remoteSharing = false;
          entry.remoteScreenStream = null;
          this._notify();
        };
        this._notify();
      }
    };
    this.peers.set(user.id, entry);

    const orphaned = this._orphanIceCandidates.get(user.id);
    if (orphaned) {
      orphaned.forEach((candidate) => entry.negotiation.addCandidate(candidate));
      this._orphanIceCandidates.delete(user.id);
    }

    return entry;
  }

  async _addLocalTracks(entry) {
    if (!this.localStream || entry.micSender) return; // their offer may come while joining
    this.localStream.getAudioTracks().forEach((track) => { entry.micSender = entry.pc.addTrack(track, this.localStream); });
    if (this.sharingLocal && this.localScreenStream) {
      entry.screenSender = entry.pc.addTrack(this.localScreenStream.getVideoTracks()[0], this.localScreenStream);
      const audioTrack = this.localScreenStream.getAudioTracks()[0];
      if (audioTrack) entry.screenAudioSender = entry.pc.addTrack(audioTrack, this.localScreenStream);
      await this._tuneShares();
    }
  }

  async _ensureLocalAudio() {
    if (this.localStream) return;
    const call = this._callNumber;
    const stream = await this.platform.getMicrophone();
    if (call !== this._callNumber) { // nobody would ever turn it off
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('call_ended');
    }
    this.localStream = stream;
    this.micMuted = false;
    if (this.held) this._applyMic();
    // The same voice goes to everyone, so any of the connections will do.
    this._localSpeakingTracker = this.platform.trackSpeaking(stream, () => this.participantList()[0]?.micSender?.getStats());
  }

  _teardownPeer(entry) {
    if (entry.stopWatching) entry.stopWatching();
    try { entry.pc.close(); } catch { /* ignore */ }
    if (entry.voice) entry.voice.stop();
    if (entry.speakingTracker) entry.speakingTracker.stop();
  }

  _cleanupAll() {
    this.peers.forEach((entry) => this._teardownPeer(entry));
    this.peers.clear();
    this._orphanIceCandidates.clear();
    if (this._localSpeakingTracker) { this._localSpeakingTracker.stop(); this._localSpeakingTracker = null; }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.localScreenStream) {
      this.localScreenStream.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
    }
    this.sharingLocal = false;
    this.micMuted = false;
    this._micMutedBeforeDeafen = false;
    this.deafened = false;
  }

  _resetIdle() {
    clearTimeout(this._ringTimer);
    this._callNumber += 1;
    this.state = 'idle';
    this.groupId = null;
    this.group = null;
    this.ringingFrom = null;
    this.connectedAt = null;
    this._notify();
  }
}

export { GroupCallManager };
