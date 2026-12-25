// Microphone and screen capture, failing with the same names as on the desktop.
import { Dimensions } from 'react-native';
import { mediaDevices } from 'react-native-webrtc';
import { DEFAULT_QUALITY, getPreset, MOBILE_PRESETS } from '@shared/shareQuality';

// The library reports a refused microphone as SecurityError, and puts the name
// of a screen capture failure in the message.
function toDesktopError({ name, message }) {
  const realName = name === 'SecurityError' ? 'NotAllowedError' : name;
  return Object.assign(new Error(message), { name: realName === 'Error' ? message : realName });
}

function screenPixels() {
  const { width, height, scale } = Dimensions.get('screen');
  return { width: width * scale, height: height * scale };
}

/** In this library stopping a track only mutes it: Android goes on recording,
 * and showing that it does, until the track is released. */
function releaseOnStop(stream) {
  stream.getTracks().forEach((track) => {
    const stop = track.stop.bind(track);
    track.stop = () => { stop(); track.release(); };
  });
  return stream;
}

async function getMicrophone() {
  try {
    return releaseOnStop(await mediaDevices.getUserMedia({ audio: true }));
  } catch (err) {
    throw toDesktopError(err);
  }
}

async function captureScreen({ width, height } = screenPixels()) {
  const preset = getPreset(MOBILE_PRESETS, DEFAULT_QUALITY);
  const resolutionScale = Math.min(1, preset.height / Math.min(width, height));
  try {
    return await mediaDevices.getDisplayMedia({ android: { createConfigForDefaultDisplay: true, resolutionScale } });
  } catch (err) {
    throw toDesktopError(err);
  }
}

export { getMicrophone, captureScreen };
