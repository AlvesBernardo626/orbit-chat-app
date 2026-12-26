// What the call code shared with the desktop needs from this phone.
import { MediaStream, RTCPeerConnection, RTCSessionDescription } from 'react-native-webrtc';
import { MOBILE_PRESETS, tuneShareSenders } from '@shared/shareQuality';
import { volumeOf } from '../state/volumes';
import { captureScreen, getMicrophone } from './media';
import { createTracker } from './speaking';

/** @param share its `quality` is the one chosen for the current share */
export function createCallPlatform(prefs, share) {
  return {
    rtc: { MediaStream, RTCPeerConnection, RTCSessionDescription },
    getMicrophone,
    captureScreen: () => captureScreen(share.quality),
    shareFailed: 'Não foi possível transmitir a tela. Tente de novo.',
    tuneShare: (video, audio, viewers) => tuneShareSenders(MOBILE_PRESETS, share.quality, video, audio, viewers),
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
  };
}
