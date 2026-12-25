// What the shared call code needs from the desktop app.
import { DESKTOP_PRESETS, DEFAULT_QUALITY, getPreset, tuneShareSenders } from '../../shared/client/shareQuality.js';

const QUALITY_KEY = 'orbit:share-quality';

function getStoredQuality() {
  const stored = localStorage.getItem(QUALITY_KEY);
  return Object.hasOwn(DESKTOP_PRESETS.presets, stored) ? stored : DEFAULT_QUALITY;
}

function setStoredQuality(quality) {
  localStorage.setItem(QUALITY_KEY, quality);
}

async function captureScreen() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 60 } },
    // Voice processing would mangle music and game sound.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  // The quality is picked in the same dialog as the screen, so it is only
  // known once the capture has already started.
  const preset = getPreset(DESKTOP_PRESETS, getStoredQuality());
  const track = stream.getVideoTracks()[0];
  if (track) {
    track.contentHint = preset.hint;
    await track.applyConstraints({
      width: { max: preset.width }, height: { max: preset.height }, frameRate: { max: preset.frameRate },
    }).catch(() => {});
  }
  return stream;
}

function tuneShare(videoSender, audioSender, viewers) {
  return tuneShareSenders(DESKTOP_PRESETS, getStoredQuality(), videoSender, audioSender, viewers);
}

export { getStoredQuality, setStoredQuality, captureScreen, tuneShare };
