import { callProblem } from './callProblem.js';
import { createNegotiation } from './negotiation.js';
import { watchPeer } from './peerWatch.js';

const NO_ANSWER_MS = 45000;
// Longer than the caller waits, so it only matters if the caller vanished.
const RINGING_MS = 55000;

class CallManager {
  /** @param platform what each app provides: see renderer/js/services.js */
  constructor(platform) {
    this.platform = platform;
    this.state = 'idle'; // idle | calling | ringing | connected
    this.peer = null;
    this.connectedAt = null;
    this.pc = null;
    this.localStream = null;
    this.micMuted = false;
    this._micMutedBeforeDeafen = false;
    this.deafened = false;
    /** On a regular phone call: silent both ways, whatever is muted here. */
    this.held = false;
    /** Whether the person is in a call this manager knows nothing about. */
    this.otherCall = () => false;
    this.remoteMicMuted = false;
    this.sharingLocal = false;
    this.localScreenStream = null;
    this.remoteSharing = false;
    this.remoteScreenStream = null;
    this._micSender = null;
    this._screenSender = null;
    this._screenAudioSender = null;
    this._voice = null;
    this._localSpeakingTracker = null;
    this._remoteSpeakingTracker = null;
    this._negotiation = null;
    this._isCaller = false;
    this._answering = false;
    this._callNumber = 0; // goes up when a call ends, for what was still being waited for
    this._ringTimer = null;
    this._stopWatching = null;
    this._listeners = [];
    this._bindSocket();
  }

  onUpdate(fn) { this._listeners.push(fn); }
  _notify() { this._listeners.forEach((fn) => fn(this)); }

  _bindSocket() {
    this.platform.on('call:incoming', (payload) => this._onIncoming(payload));
    this.platform.on('call:cancelled', (payload) => this._onCancelled(payload));
    this.platform.on('call:accepted', (payload) => this._onAccepted(payload));
    this.platform.on('call:declined', (payload) => this._onDeclined(payload));
    this.platform.on('call:offer', (payload) => this._onOffer(payload));
    this.platform.on('call:answer', (payload) => this._onAnswer(payload));
    this.platform.on('call:ice-candidate', (payload) => this._onIceCandidate(payload));
    this.platform.on('call:end', (payload) => this._onRemoteEnd(payload));
    this.platform.on('call:reconnect', (payload) => this._onReconnectAsked(payload));
    this.platform.on('screenshare:state', (payload) => this._onRemoteScreenState(payload));
    this.platform.on('call:mic-state', (payload) => this._onRemoteMicState(payload));
  }

  async startCall(peerUser) {
    if (this.state !== 'idle') return;
    const call = this._callNumber;
    this.state = 'calling';
    this.peer = peerUser;
    this._isCaller = true;
    this._ringTimer = setTimeout(() => {
      this.platform.toast(`${peerUser.username} não atendeu`);
      this.cancelOutgoing();
    }, NO_ANSWER_MS);
    this._notify();
    try {
      await this.platform.emit('call:invite', { to: peerUser.id });
    } catch (err) {
      if (call !== this._callNumber) return;
      this.platform.toast(callProblem(err, 'Não foi possível iniciar a chamada', peerUser.username), 'err');
      this._resetIdle();
    }
  }

  cancelOutgoing() {
    if (this.state !== 'calling' || !this.peer) return;
    this.platform.emit('call:cancel', { to: this.peer.id }).catch(() => {});
    this._resetIdle();
  }

  async acceptIncoming() {
    if (this.state !== 'ringing' || !this.peer) return;
    const peerId = this.peer.id;
    const call = this._callNumber;
    clearTimeout(this._ringTimer);
    this._answering = true;
    this.state = 'connected';
    this.connectedAt = Date.now();
    this._notify();
    try {
      this._ensurePeerConnection();
      await this._ensureLocalAudio();
      await this.platform.emit('call:accept', { to: peerId });
      if (call === this._callNumber) this._answering = false;
    } catch (err) {
      if (call !== this._callNumber) return;
      this.platform.toast(callProblem(err, 'Não foi possível entrar na chamada'), 'err');
      if (err.message === 'call_ended') this._forgetCall();
      else this.endCall();
    }
  }

  declineIncoming() {
    if (this.state !== 'ringing' || !this.peer) return;
    this.platform.emit('call:decline', { to: this.peer.id }).catch(() => {});
    this._resetIdle();
  }

  endCall() {
    if (this.peer) this.platform.emit('call:end', { to: this.peer.id }).catch(() => {});
    this._forgetCall();
  }

  /** Asks for a new connection now, instead of waiting to notice that the
   * old one is gone. Only the caller makes offers, so the other side asks. */
  reconnect() {
    if (this.state !== 'connected' || !this.pc) return;
    if (this._isCaller) this._restartIce();
    else this.platform.emit('call:reconnect', { to: this.peer.id }).catch(() => {});
  }

  setHeld(held) {
    if (this.held === held) return;
    this.held = held;
    this._applyMic();
    this._applySound();
    this._notify();
  }

  toggleMic() {
    if (!this.localStream) return;
    this.micMuted = !this.micMuted;
    this._applyMic();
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
    if (this._voice) this._voice.setMuted(this._silent());
    this._applyScreenSound();
  }

  _applyScreenSound() {
    if (this.remoteScreenStream) this.remoteScreenStream.getAudioTracks().forEach((track) => { track.enabled = !this._silent(); });
  }

  /** Makes the mic match what was chosen, and tells the other side. */
  _applyMic() {
    if (!this.localStream) return;
    const muted = this.micMuted || this.held;
    this.localStream.getAudioTracks().forEach((track) => { track.enabled = !muted; });
    if (this.peer) this.platform.emit('call:mic-state', { to: this.peer.id, muted }).catch(() => {});
  }

  async toggleScreenShare() {
    if (this.state !== 'connected') return;
    const { pc } = this;
    if (this.sharingLocal) {
      this._stopScreenShareLocal();
      this._notify();
      this.platform.emit('screenshare:state', { to: this.peer.id, sharing: false }).catch(() => {});
      await this._renegotiate().catch(() => {});
      return;
    }
    const call = this._callNumber;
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
    if (!pc || this.pc !== pc) { // the call ended while choosing a screen
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.localScreenStream = stream;
    this.sharingLocal = true;
    try {
      this._screenSender = this.pc.addTrack(track, stream);
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) this._screenAudioSender = this.pc.addTrack(audioTrack, stream);
      track.onended = () => {
        if (this.localScreenStream !== stream) return;
        this.toggleScreenShare();
        this.platform.onShareEnded?.();
      };
      this._notify(); // before anything that waits: the screen is being captured
      await this.platform.tuneShare(this._screenSender, this._screenAudioSender, 1);
      if (this.localScreenStream !== stream) return; // already over
      await this._renegotiate();
      if (this.localScreenStream !== stream) return;
      this.platform.emit('screenshare:state', { to: this.peer.id, sharing: true }).catch(() => {});
    } catch {
      if (this.localScreenStream !== stream) return;
      this.toggleScreenShare(); // never captured without being seen
      this.platform.toast(this.platform.shareFailed, 'err');
    }
  }

  _stopScreenShareLocal() {
    if (this._screenSender) {
      try { this.pc.removeTrack(this._screenSender); } catch { /* already removed */ }
      this._screenSender = null;
    }
    if (this._screenAudioSender) {
      try { this.pc.removeTrack(this._screenAudioSender); } catch { /* already removed */ }
      this._screenAudioSender = null;
    }
    if (this.localScreenStream) {
      this.localScreenStream.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
    }
    this.sharingLocal = false;
  }

  elapsedSeconds() {
    if (!this.connectedAt) return 0;
    return Math.max(0, Math.floor((Date.now() - this.connectedAt) / 1000));
  }

  isLocalSpeaking() {
    return this._localSpeakingTracker ? this._localSpeakingTracker.isSpeaking() : false;
  }

  isRemoteSpeaking() {
    return this._remoteSpeakingTracker ? this._remoteSpeakingTracker.isSpeaking() : false;
  }

  setRemoteVolume(volume) {
    if (this._voice) this._voice.setVolume(volume);
  }

  // ---- socket event handlers ----

  _onIncoming(fromUser) {
    // Told twice: by the call itself and on asking for it with call:pending.
    if (this.state === 'ringing' && this.peer.id === fromUser.id) return;
    if (this.state !== 'idle' || this.otherCall()) {
      this.platform.emit('call:decline', { to: fromUser.id, reason: 'busy' }).catch(() => {});
      return;
    }
    this.state = 'ringing';
    this.peer = fromUser;
    this._isCaller = false;
    this._ringTimer = setTimeout(() => this._resetIdle(), RINGING_MS);
    this._notify();
  }

  _onCancelled({ from, reason }) {
    if ((this.state !== 'ringing' && !this._answering) || this.peer.id !== from) return;
    if (reason === 'answered') this.platform.toast('Você atendeu em outro aparelho');
    else if (reason !== 'declined') this.platform.toast('Chamada cancelada');
    this._forgetCall();
  }

  async _onAccepted({ from }) {
    if (this.state !== 'calling' || !this.peer || this.peer.id !== from) return;
    const call = this._callNumber;
    clearTimeout(this._ringTimer);
    this.state = 'connected';
    this.connectedAt = Date.now();
    this._notify();
    try {
      this._ensurePeerConnection();
      await this._ensureLocalAudio();
      await this._negotiation.offer();
    } catch (err) {
      if (call !== this._callNumber) return;
      this.platform.toast(callProblem(err, 'Falha ao conectar a chamada'), 'err');
      this.endCall();
    }
  }

  _onDeclined({ from, reason }) {
    if (this.state === 'calling' && this.peer && this.peer.id === from) {
      const { username } = this.peer;
      this.platform.toast(reason === 'busy' ? `${username} está em outra chamada` : `${username} recusou a chamada`);
      this._resetIdle();
    }
  }

  /** Only once the person is in the call: an offer opens the microphone. */
  async _onOffer({ from, sdp }) {
    if (this.state !== 'connected' || this.peer.id !== from) return;
    const call = this._callNumber;
    const firstTime = !this.pc;
    if (firstTime) {
      this._ensurePeerConnection();
      try {
        await this._ensureLocalAudio();
      } catch {
        if (call === this._callNumber) this.endCall();
        return;
      }
    }
    await this._negotiation.receiveOffer(sdp).catch(() => {});
    this._notify();
  }

  _onAnswer({ from, sdp }) {
    if (!this.pc || !this.peer || this.peer.id !== from) return;
    this._negotiation.receiveAnswer(sdp).catch(() => {});
  }

  _onIceCandidate({ from, candidate }) {
    if (!this.pc || !this.peer || this.peer.id !== from || !candidate) return;
    this._negotiation.addCandidate(candidate);
  }

  _onRemoteEnd({ from }) {
    if (this.peer && this.peer.id === from) {
      this.platform.toast('Chamada encerrada');
      this._forgetCall();
    }
  }

  _onReconnectAsked({ from }) {
    if (this.peer && this.peer.id === from) this._restartIce();
  }

  _onRemoteScreenState({ from, sharing }) {
    if (!this.peer || this.peer.id !== from) return;
    const { pc } = this;
    const apply = () => {
      if (this.pc !== pc) return;
      this.remoteSharing = !!sharing;
      if (!sharing) this.remoteScreenStream = null;
      this._notify();
    };
    apply();
    // The offer that started the share may still be on its way in.
    if (!sharing && this._negotiation) this._negotiation.afterwards(apply);
  }

  _onRemoteMicState({ from, muted }) {
    if (!this.peer || this.peer.id !== from) return;
    this.remoteMicMuted = !!muted;
    this._notify();
  }

  // ---- internals ----

  _ensurePeerConnection() {
    if (this.pc) return;
    const pc = new this.platform.rtc.RTCPeerConnection({ iceServers: this.platform.getIceServers() });
    pc.onicecandidate = (event) => {
      if (event.candidate && this.peer) {
        this.platform.emit('call:ice-candidate', { to: this.peer.id, candidate: event.candidate }).catch(() => {});
      }
    };
    pc.ontrack = (event) => {
      if (event.track.kind === 'audio') {
        // Voice negotiates at call setup, well before screen share is even
        // possible to start — so the first audio track a peer ever sends is
        // always the mic, and anything after that is the shared screen's
        // own sound (system/tab audio), bundled into remoteScreenStream so
        // it plays together with the screen video.
        if (!this._voice) {
          const stream = new this.platform.rtc.MediaStream();
          stream.addTrack(event.track);
          this._voice = this.platform.playVoice(this.peer.id, stream, { muted: this._silent() });
          this._remoteSpeakingTracker = this.platform.trackSpeaking(stream, () => event.receiver.getStats());
        } else {
          if (!this.remoteScreenStream) this.remoteScreenStream = new this.platform.rtc.MediaStream();
          this.remoteScreenStream.addTrack(event.track);
          this._applyScreenSound();
          this.platform.onScreenSound?.(this.peer.id, event.track);
        }
      } else if (event.track.kind === 'video') {
        if (!this.remoteScreenStream) this.remoteScreenStream = new this.platform.rtc.MediaStream();
        this.remoteScreenStream.addTrack(event.track);
        this.remoteSharing = true;
        event.track.onended = () => {
          this.remoteSharing = false;
          this.remoteScreenStream = null;
          this._notify();
        };
        this._notify();
      }
    };
    this.pc = pc;
    const to = this.peer.id;
    this._negotiation = createNegotiation(pc, {
      insists: () => this._isCaller,
      toDescription: (sdp) => new this.platform.rtc.RTCSessionDescription(sdp),
      sendOffer: (sdp) => this.platform.emit('call:offer', { to, sdp }),
      sendAnswer: (sdp) => this.platform.emit('call:answer', { to, sdp }),
    });
    this._stopWatching = watchPeer(pc, {
      onTrouble: () => this.platform.toast('Conexão da chamada instável. Reconectando...', 'err'),
      onRestart: () => this._restartIce(),
      onRecovered: () => this.platform.toast('Chamada reconectada'),
      onLost: () => {
        this.platform.toast('A conexão da chamada foi perdida', 'err');
        this.endCall();
      },
    });
  }

  // Only the caller restarts, so the two sides never send crossing offers.
  // Without the server there is no one to deliver the offer to; the watcher
  // tries again shortly.
  _restartIce() {
    if (!this._isCaller || !this.pc || !this.platform.socket.connected) return;
    this.pc.restartIce();
    this._negotiation.offer().catch(() => {});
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
    stream.getAudioTracks().forEach((track) => { this._micSender = this.pc.addTrack(track, stream); });
    this.micMuted = false;
    if (this.held) this._applyMic();
    this._localSpeakingTracker = this.platform.trackSpeaking(stream, () => this._micSender?.getStats());
  }

  async _renegotiate() {
    if (!this.pc || !this.peer) return;
    await this._negotiation.offer();
  }

  _cleanupLocal() {
    if (this._stopWatching) { this._stopWatching(); this._stopWatching = null; }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.localScreenStream) {
      this.localScreenStream.getTracks().forEach((t) => t.stop());
      this.localScreenStream = null;
    }
    if (this.pc) {
      try { this.pc.close(); } catch { /* ignore */ }
      this.pc = null;
    }
    if (this._voice) { this._voice.stop(); this._voice = null; }
    if (this._localSpeakingTracker) { this._localSpeakingTracker.stop(); this._localSpeakingTracker = null; }
    if (this._remoteSpeakingTracker) { this._remoteSpeakingTracker.stop(); this._remoteSpeakingTracker = null; }
    this.remoteScreenStream = null;
    this.remoteSharing = false;
    this.sharingLocal = false;
    this._micSender = null;
    this._screenSender = null;
    this._screenAudioSender = null;
    this.micMuted = false;
    this._micMutedBeforeDeafen = false;
    this.deafened = false;
    this.remoteMicMuted = false;
    this._negotiation = null;
  }

  _forgetCall() {
    this._cleanupLocal();
    this._resetIdle();
  }

  _resetIdle() {
    clearTimeout(this._ringTimer);
    this._callNumber += 1;
    this._isCaller = false;
    this._answering = false;
    this.state = 'idle';
    this.peer = null;
    this.connectedAt = null;
    this._notify();
  }
}

export { CallManager };
