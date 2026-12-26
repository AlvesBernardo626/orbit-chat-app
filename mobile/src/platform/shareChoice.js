// The quality to share this phone's screen with, and what it costs in data.
import { DEFAULT_QUALITY, getPreset, MOBILE_PRESETS } from '@shared/shareQuality';

const KEY = 'share:quality';

/** @param netInfo @react-native-community/netinfo */
export function createShareChoice(prefs, netInfo) {
  return {
    /** What to offer first. On mobile data it is the lightest, whatever was
     * chosen before on Wi-Fi. */
    async initial() {
      const { type } = await netInfo.fetch().catch(() => ({}));
      if (type === 'cellular') return { quality: 'light', mobileData: true };
      const saved = prefs.get(KEY);
      return { quality: Object.hasOwn(MOBILE_PRESETS.presets, saved) ? saved : DEFAULT_QUALITY, mobileData: false };
    },
    save(quality) { prefs.set(KEY, quality); },
  };
}

/** In MB, for each person watching. */
export function usagePerMinute(quality) {
  return Math.round((getPreset(MOBILE_PRESETS, quality).bitrate * 60) / 8 / 1_000_000);
}
