// What the shared call code needs from the desktop app.
import { SpeakingTracker } from './audioLevel.js';
import { getStoredVolume } from './volume.js';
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

function getMicrophone() {
  return navigator.mediaDevices.getUserMedia({ audio: true });
}

function clampVolume(v) { return Math.min(1, Math.max(0, v)); }

function playVoice(userId, stream, { muted }) {
  const audioEl = document.createElement('audio');
  audioEl.autoplay = true;
  audioEl.muted = muted;
  audioEl.volume = clampVolume(getStoredVolume(userId));
  audioEl.srcObject = stream;
  document.body.appendChild(audioEl);
  audioEl.play().catch(() => {});
  return {
    setMuted(value) { audioEl.muted = value; },
    setVolume(volume) { audioEl.volume = clampVolume(volume); },
    stop() {
      audioEl.srcObject = null;
      audioEl.remove();
    },
  };
}

function trackSpeaking(stream) {
  return new SpeakingTracker(stream);
}

// The <video> element is recreated on every render, which applies the stored
// volume itself. This is only for a live drag of the slider.
function setShareVolume(volume) {
  const videoEl = document.getElementById('screenshare-video');
  if (videoEl) videoEl.volume = clampVolume(volume);
}

export {
  getStoredQuality, setStoredQuality, setShareVolume,
  captureScreen, tuneShare, getMicrophone, playVoice, trackSpeaking,
};
