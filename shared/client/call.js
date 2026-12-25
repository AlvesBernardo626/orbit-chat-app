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
    this.remoteMicMuted = false;
    this.sharingLocal = false;
    this.localScreenStream = null;
    this.remoteSharing = false;
    this.remoteScreenStream = null;
    this._screenSender = null;
    this._screenAudioSender = null;
    this._voice = null;
    this._localSpeakingTracker = null;
    this._remoteSpeakingTracker = null;
    this._iceQueue = [];
    this._isCaller = false;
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
    this.platform.on('screenshare:state', (payload) => this._onRemoteScreenState(payload));
    this.platform.on('call:mic-state', (payload) => this._onRemoteMicState(payload));
  }

  async startCall(peerUser) {
    if (this.state !== 'idle') return;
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
      this.platform.toast(err.message === 'offline' ? `${peerUser.username} está offline` : 'Não foi possível iniciar a chamada', 'err');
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
    clearTimeout(this._ringTimer);
    this.state = 'connected';
    this.connectedAt = Date.now();
    this._notify();
    try {
      this._ensurePeerConnection();
      await this._ensureLocalAudio();
      await this.platform.emit('call:accept', { to: peerId });
    } catch (err) {
      this.platform.toast('Não foi possível entrar na chamada', 'err');
      this.endCall();
    }
  }

  declineIncoming() {
    if (this.state !== 'ringing' || !this.peer) return;
    this.platform.emit('call:decline', { to: this.peer.id }).catch(() => {});
    this._resetIdle();
  }

  endCall() {
    if (this.peer) this.platform.emit('call:end', { to: this.peer.id }).catch(() => {});
    this._cleanupLocal();
    this._resetIdle();
  }

  toggleMic() {
    if (!this.localStream) return;
    const track = this.localStream.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    this.micMuted = !track.enabled;
    if (this.peer) this.platform.emit('call:mic-state', { to: this.peer.id, muted: this.micMuted }).catch(() => {});
    this._notify();
  }

  toggleDeafen() {
    this.deafened = !this.deafened;
    if (this._voice) this._voice.setMuted(this.deafened);

    // Deafening also mutes the mic (like Discord) — and un-deafening
    // restores whatever mute state the mic had right before, instead of
    // always force-unmuting someone who had muted themselves on purpose.
    const track = this.localStream && this.localStream.getAudioTracks()[0];
    if (track) {
      if (this.deafened) {
        this._micMutedBeforeDeafen = this.micMuted;
        track.enabled = false;
        this.micMuted = true;
      } else {
        track.enabled = !this._micMutedBeforeDeafen;
        this.micMuted = this._micMutedBeforeDeafen;
      }
      if (this.peer) this.platform.emit('call:mic-state', { to: this.peer.id, muted: this.micMuted }).catch(() => {});
    }
    this._notify();
  }

  async toggleScreenShare() {
    if (this.state !== 'connected') return;
    if (this.sharingLocal) {
      this._stopScreenShareLocal();
      await this._renegotiate();
      this.platform.emit('screenshare:state', { to: this.peer.id, sharing: false }).catch(() => {});
      this._notify();
      return;
    }
    try {
      const { pc } = this;
      const stream = await this.platform.captureScreen();
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      if (!pc || this.pc !== pc) { // the call ended while choosing a screen
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.localScreenStream = stream;
      this.sharingLocal = true;
      this._screenSender = this.pc.addTrack(track, stream);
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) this._screenAudioSender = this.pc.addTrack(audioTrack, stream);
      await this.platform.tuneShare(this._screenSender, this._screenAudioSender, 1);
      track.onended = () => {
        if (this.sharingLocal) this.toggleScreenShare();
      };
      await this._renegotiate();
      this.platform.emit('screenshare:state', { to: this.peer.id, sharing: true }).catch(() => {});
      this._notify();
    } catch (err) {
      if (err.name !== 'NotAllowedError') this.platform.toast('Não foi possível compartilhar a tela. Tente sem o som do computador.', 'err');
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
    if (this.state !== 'idle') {
      this.platform.emit('call:decline', { to: fromUser.id }).catch(() => {});
      return;
    }
    this.state = 'ringing';
    this.peer = fromUser;
    this._isCaller = false;
    this._ringTimer = setTimeout(() => this._resetIdle(), RINGING_MS);
    this._notify();
  }

  _onCancelled({ from }) {
    if (this.state === 'ringing' && this.peer && this.peer.id === from) {
      this.platform.toast('Chamada cancelada');
      this._resetIdle();
    }
  }

  async _onAccepted({ from }) {
    if (this.state !== 'calling' || !this.peer || this.peer.id !== from) return;
    clearTimeout(this._ringTimer);
    this.state = 'connected';
    this.connectedAt = Date.now();
    this._notify();
    try {
      this._ensurePeerConnection();
      await this._ensureLocalAudio();
      await this._createAndSendOffer();
    } catch (err) {
      this.platform.toast('Falha ao conectar a chamada', 'err');
      this.endCall();
    }
  }

  _onDeclined({ from }) {
    if (this.state === 'calling' && this.peer && this.peer.id === from) {
      this.platform.toast(`${this.peer.username} recusou a chamada`);
      this._resetIdle();
    }
  }

  async _onOffer({ from, sdp }) {
    if (!this.peer || this.peer.id !== from) return;
    const firstTime = !this.pc;
    if (firstTime) {
      this._ensurePeerConnection();
      try {
        await this._ensureLocalAudio();
      } catch {
        this.endCall();
        return;
      }
    }
    await this.pc.setRemoteDescription(new this.platform.rtc.RTCSessionDescription(sdp));
    await this._flushIceQueue();
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await this.platform.emit('call:answer', { to: from, sdp: this.pc.localDescription }).catch(() => {});
    if (this.state !== 'connected') {
      this.state = 'connected';
      this.connectedAt = Date.now();
    }
    this._notify();
  }

  async _onAnswer({ from, sdp }) {
    if (!this.pc || !this.peer || this.peer.id !== from) return;
    if (this.pc.signalingState !== 'have-local-offer') return; // answers an offer already replaced
    await this.pc.setRemoteDescription(new this.platform.rtc.RTCSessionDescription(sdp));
    await this._flushIceQueue();
  }

  async _onIceCandidate({ from, candidate }) {
    if (!this.peer || this.peer.id !== from || !candidate) return;
    if (this.pc && this.pc.remoteDescription) {
      try { await this.pc.addIceCandidate(candidate); } catch { /* ignore */ }
    } else {
      this._iceQueue.push(candidate);
    }
  }

  _onRemoteEnd({ from }) {
    if (this.peer && this.peer.id === from) {
      this.platform.toast('Chamada encerrada');
      this._cleanupLocal();
      this._resetIdle();
    }
  }

  _onRemoteScreenState({ from, sharing }) {
    if (!this.peer || this.peer.id !== from) return;
    this.remoteSharing = !!sharing;
    if (!sharing) this.remoteScreenStream = null;
    this._notify();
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
          this._voice = this.platform.playVoice(this.peer.id, stream, { muted: this.deafened });
          this._remoteSpeakingTracker = this.platform.trackSpeaking(stream);
        } else {
          if (!this.remoteScreenStream) this.remoteScreenStream = new this.platform.rtc.MediaStream();
          this.remoteScreenStream.addTrack(event.track);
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
    this._iceQueue = [];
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
    this._createAndSendOffer().catch(() => {});
  }

  async _ensureLocalAudio() {
    if (this.localStream) return;
    const stream = await this.platform.getMicrophone();
    this.localStream = stream;
    stream.getAudioTracks().forEach((track) => this.pc.addTrack(track, stream));
    this.micMuted = false;
    this._localSpeakingTracker = this.platform.trackSpeaking(stream);
  }

  async _createAndSendOffer() {
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await this.platform.emit('call:offer', { to: this.peer.id, sdp: this.pc.localDescription });
  }

  async _renegotiate() {
    if (!this.pc || !this.peer) return;
    await this._createAndSendOffer();
  }

  async _flushIceQueue() {
    const queue = this._iceQueue;
    this._iceQueue = [];
    for (const candidate of queue) {
      try { await this.pc.addIceCandidate(candidate); } catch { /* ignore */ }
    }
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
    this._screenSender = null;
    this._screenAudioSender = null;
    this.micMuted = false;
    this._micMutedBeforeDeafen = false;
    this.deafened = false;
    this.remoteMicMuted = false;
    this._iceQueue = [];
  }

  _resetIdle() {
    clearTimeout(this._ringTimer);
    this._isCaller = false;
    this.state = 'idle';
    this.peer = null;
    this.connectedAt = null;
    this._notify();
  }
}

export { CallManager };
