// What the screen sharing checks with a phone need in a window.
const { exposeCalls } = require('./people');

/** Besides exposeCalls: a pretend screen, green with something moving and a
 * tone, and what arrives of someone's video. */
async function exposeScreens(window) {
  await exposeCalls(window);
  await window.run(`(() => {
    const capture = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
      const paint = canvas.getContext('2d');
      let at = 0;
      const timer = setInterval(() => {
        paint.fillStyle = '#00c853'; paint.fillRect(0, 0, 1280, 720);
        paint.fillStyle = '#102030'; paint.fillRect(at = (at + 40) % 1280, 600, 160, 100);
      }, 33);
      const stream = canvas.captureStream(30);
      stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(timer));
      const audio = new AudioContext();
      const [tone, out] = [audio.createOscillator(), audio.createMediaStreamDestination()];
      tone.connect(out); tone.start();
      stream.addTrack(out.stream.getAudioTracks()[0]);
      return stream;
    };
    one.platform.captureScreen = capture;
    many.platform.captureScreen = capture;
    window.arriving = async (pc, stream) => {
      const track = stream && stream.getVideoTracks()[0];
      const receiver = track && pc.getReceivers().find((r) => r.track === track);
      if (!receiver) return null;
      const read = async () => [...(await receiver.getStats()).values()].find((s) => s.type === 'inbound-rtp');
      const before = await read();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const now = await read();
      if (!before || !now || !now.frameWidth) return null;
      const seconds = (now.timestamp - before.timestamp) / 1000;
      return {
        width: now.frameWidth, height: now.frameHeight, codec: (await receiver.getStats()).get(now.codecId)?.mimeType, fps: Math.round((now.framesDecoded - before.framesDecoded) / seconds),
        kbps: Math.round((now.bytesReceived - before.bytesReceived) * 8 / 1000 / seconds),
      };
    };
    /** One more person in the group call, without a window of their own. */
    window.guestJoins = async (token, group) => {
      const { createApi } = await import(${JSON.stringify(window.base)} + '../../shared/client/api.js');
      const { socket, emit, on } = createApi(io(orbit.serverUrl, { transports: ['websocket'], forceNew: true }));
      await new Promise((resolve) => socket.once('connect', resolve));
      await socket.timeout(5000).emitWithAck('auth:session', { token });
      window.guest = new many.constructor({
        ...many.platform, emit, on, socket, toast() {},
        playVoice: () => ({ setMuted() {}, setVolume() {}, stop() {} }), trackSpeaking: () => ({ isSpeaking: () => false, stop() {} }),
      });
      guest.joinActiveCall(group);
    };
    window.fromPhone = () => arriving(one.pc, one.remoteScreenStream);
    window.fromPhoneInGroup = () => {
      const phone = [...many.peers.values()].find((e) => e.remoteSharing);
      return phone ? arriving(phone.pc, phone.remoteScreenStream) : null;
    };
  })()`);
}

module.exports = { exposeScreens };
