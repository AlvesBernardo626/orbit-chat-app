const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let quality;
before(async () => { quality = await import('../renderer/js/shareQuality.js'); });

test('a one-to-one share uses the full bitrate of the chosen quality', () => {
  assert.equal(quality.shareBitrate('smooth', 1), 6_000_000);
});

test('in a group the total upload stays within the limit', () => {
  for (const viewers of [2, 5, 9]) {
    assert.ok(quality.shareBitrate('smooth', viewers) * viewers <= 12_000_000);
  }
});

test('an unknown saved quality falls back to the default', () => {
  assert.equal(quality.getPreset('inexistente'), quality.getPreset(quality.DEFAULT_QUALITY));
});
