const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let quality;
before(async () => { quality = await import('../shared/client/shareQuality.js'); });

const pick = ({ height, frameRate, bitrate }) => ({ height, frameRate, bitrate });

test('a one-to-one share uses the full bitrate of the chosen quality', () => {
  assert.equal(quality.shareBitrate(quality.DESKTOP_PRESETS, 'smooth', 1), 6_000_000);
});

test('in a group the total upload stays within the limit', () => {
  for (const viewers of [2, 5, 9]) {
    assert.ok(quality.shareBitrate(quality.DESKTOP_PRESETS, 'smooth', viewers) * viewers <= 12_000_000);
  }
});

test('a phone sharing to a group stays within its upload limit', () => {
  for (const viewers of [2, 4, 9]) {
    assert.ok(quality.shareBitrate(quality.MOBILE_PRESETS, 'smooth', viewers) * viewers <= 5_000_000);
  }
});

test('phone presets are lighter than the desktop ones', () => {
  const preset = (name) => pick(quality.getPreset(quality.MOBILE_PRESETS, name));
  assert.deepEqual(preset('smooth'), { height: 720, frameRate: 30, bitrate: 2_500_000 });
  assert.deepEqual(preset('sharp'), { height: 1080, frameRate: 15, bitrate: 2_000_000 });
  assert.deepEqual(preset('light'), { height: 480, frameRate: 20, bitrate: 800_000 });
});

test('an unknown saved quality falls back to the default', () => {
  const profile = quality.DESKTOP_PRESETS;
  assert.equal(quality.getPreset(profile, 'inexistente'), quality.getPreset(profile, quality.DEFAULT_QUALITY));
});
