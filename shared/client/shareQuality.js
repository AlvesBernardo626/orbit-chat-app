// Screen-share quality presets. `hint` tells the encoder what to protect when
// bandwidth runs short: frame rate for games and video, sharpness for text.
// In a group everyone receives a separate copy, so uploads add up to a limit.
const DESKTOP_PRESETS = {
  presets: {
    smooth: { width: 1920, height: 1080, frameRate: 60, bitrate: 6_000_000, hint: 'motion', keep: 'maintain-framerate' },
    sharp: { width: 2560, height: 1440, frameRate: 15, bitrate: 4_000_000, hint: 'detail', keep: 'maintain-resolution' },
    light: { width: 1280, height: 720, frameRate: 30, bitrate: 1_500_000, hint: 'motion', keep: 'balanced' },
  },
  maxTotalBitrate: 12_000_000,
};
const MOBILE_PRESETS = {
  presets: {
    smooth: { width: 1280, height: 720, frameRate: 30, bitrate: 2_500_000, hint: 'motion', keep: 'maintain-framerate' },
    sharp: { width: 1920, height: 1080, frameRate: 15, bitrate: 2_000_000, hint: 'detail', keep: 'maintain-resolution' },
    light: { width: 854, height: 480, frameRate: 20, bitrate: 800_000, hint: 'motion', keep: 'balanced' },
  },
  maxTotalBitrate: 5_000_000,
};
const DEFAULT_QUALITY = 'smooth';
const AUDIO_BITRATE = 128_000;

function getPreset({ presets }, quality) {
  return Object.hasOwn(presets, quality) ? presets[quality] : presets[DEFAULT_QUALITY];
}

function shareBitrate(profile, quality, viewers) {
  return Math.min(getPreset(profile, quality).bitrate, Math.floor(profile.maxTotalBitrate / Math.max(1, viewers)));
}

async function tuneShareSenders(profile, quality, videoSender, audioSender, viewers) {
  const tune = async (sender, maxBitrate, extra = {}) => {
    if (!sender) return;
    const params = { ...sender.getParameters(), ...extra };
    if (!params.encodings || !params.encodings.length) return;
    params.encodings.forEach((encoding) => { encoding.maxBitrate = maxBitrate; });
    await sender.setParameters(params).catch(() => {});
  };
  await Promise.all([
    tune(videoSender, shareBitrate(profile, quality, viewers), { degradationPreference: getPreset(profile, quality).keep }),
    tune(audioSender, AUDIO_BITRATE),
  ]);
}

export { DESKTOP_PRESETS, MOBILE_PRESETS, DEFAULT_QUALITY, getPreset, shareBitrate, tuneShareSenders };
