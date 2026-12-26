// The quality to share this phone's screen with, and what it costs in data.
import { DEFAULT_QUALITY, getPreset, MOBILE_PRESETS } from '@shared/shareQuality';

const KEY = 'share:quality';

/** @param netInfo @react-native-community/netinfo */
export function createShareChoice(prefs, netInfo) {
  let mobileData = false;
  return {
    /** What to offer first. On mobile data it is the lightest, whatever was
     * chosen before on Wi-Fi. */
    async initial() {
      const { type } = await netInfo.fetch().catch(() => ({}));
      mobileData = type === 'cellular';
      const saved = prefs.get(KEY);
      const usual = Object.hasOwn(MOBILE_PRESETS.presets, saved) ? saved : DEFAULT_QUALITY;
      return { quality: mobileData ? 'light' : usual, mobileData };
    },
    /** For the next time, unless it was chosen because of mobile data. */
    save(quality) { if (!mobileData) prefs.set(KEY, quality); },
  };
}

/** In MB, for each person watching. */
export function usagePerMinute(quality) {
  return Math.round((getPreset(MOBILE_PRESETS, quality).bitrate * 60) / 8 / 1_000_000);
}
