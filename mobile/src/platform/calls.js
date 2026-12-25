// What the call code shared with the desktop needs from this phone.
import { MediaStream, RTCPeerConnection, RTCSessionDescription } from 'react-native-webrtc';
import { volumeOf } from '../state/volumes';
import { getMicrophone } from './media';
import { createTracker } from './speaking';

export function createCallPlatform(prefs) {
  return {
    rtc: { MediaStream, RTCPeerConnection, RTCSessionDescription },
    getMicrophone,
    /** Android plays what arrives by itself; this only controls how loud. */
    playVoice(userId, stream, { muted }) {
      const [track] = stream.getAudioTracks();
      track.enabled = !muted;
      track._setVolume(volumeOf(prefs, userId));
      return {
        setMuted(value) { track.enabled = !value; },
        setVolume(volume) { track._setVolume(volume); },
        stop() {},
      };
    },
    trackSpeaking: (stream, getStats) => createTracker(getStats),
    // The phone does not share its screen yet.
    tuneShare: async () => {},
  };
}
