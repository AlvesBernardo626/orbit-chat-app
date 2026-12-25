// Screen-share quality presets. `hint` tells the encoder what to protect when
// bandwidth runs short: frame rate for games and video, sharpness for text.
const PRESETS = {
  smooth: { width: 1920, height: 1080, frameRate: 60, bitrate: 6_000_000, hint: 'motion', keep: 'maintain-framerate' },
  sharp: { width: 2560, height: 1440, frameRate: 15, bitrate: 4_000_000, hint: 'detail', keep: 'maintain-resolution' },
  light: { width: 1280, height: 720, frameRate: 30, bitrate: 1_500_000, hint: 'motion', keep: 'balanced' },
};
const DEFAULT_QUALITY = 'smooth';
const STORAGE_KEY = 'orbit:share-quality';
const AUDIO_BITRATE = 128_000;
// In a group everyone receives a separate copy, so uploads add up.
const MAX_TOTAL_BITRATE = 12_000_000;

function getPreset(quality) {
  return Object.hasOwn(PRESETS, quality) ? PRESETS[quality] : PRESETS[DEFAULT_QUALITY];
}

function shareBitrate(quality, viewers) {
  return Math.min(getPreset(quality).bitrate, Math.floor(MAX_TOTAL_BITRATE / Math.max(1, viewers)));
}

function getStoredQuality() {
  const stored = localStorage.getItem(STORAGE_KEY);
  return Object.hasOwn(PRESETS, stored) ? stored : DEFAULT_QUALITY;
}

function setStoredQuality(quality) {
  localStorage.setItem(STORAGE_KEY, quality);
}

async function captureScreen() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 60 } },
    // Voice processing would mangle music and game sound.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  // The quality is picked in the same dialog as the screen, so it is only
  // known once the capture has already started.
  const preset = getPreset(getStoredQuality());
  const track = stream.getVideoTracks()[0];
  if (track) {
    track.contentHint = preset.hint;
    await track.applyConstraints({
      width: { max: preset.width }, height: { max: preset.height }, frameRate: { max: preset.frameRate },
    }).catch(() => {});
  }
  return stream;
}

async function tuneShareSenders(videoSender, audioSender, viewers) {
  const quality = getStoredQuality();
  const tune = async (sender, maxBitrate, extra = {}) => {
    if (!sender) return;
    const params = { ...sender.getParameters(), ...extra };
    if (!params.encodings || !params.encodings.length) return;
    params.encodings.forEach((encoding) => { encoding.maxBitrate = maxBitrate; });
    await sender.setParameters(params).catch(() => {});
  };
  await Promise.all([
    tune(videoSender, shareBitrate(quality, viewers), { degradationPreference: getPreset(quality).keep }),
    tune(audioSender, AUDIO_BITRATE),
  ]);
}

export {
  captureScreen, tuneShareSenders,
  DEFAULT_QUALITY, getPreset, shareBitrate, getStoredQuality, setStoredQuality,
};
