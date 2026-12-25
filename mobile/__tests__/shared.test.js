import { shareBitrate, MOBILE_PRESETS } from '@shared/shareQuality';

test('the phone app uses the code shared with the desktop', () => {
  expect(shareBitrate(MOBILE_PRESETS, 'smooth', 1)).toBe(2_500_000);
});
