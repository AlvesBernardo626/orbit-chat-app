// How loud each person, and the screen each one shares, is on this phone,
// from one call to the next. 0 to 2; 1 is as they sent it.
function createVolumes(prefix) {
  const keyOf = (userId) => `${prefix}:${userId}`;
  return {
    of(prefs, userId) {
      const saved = prefs.get(keyOf(userId));
      return saved === null || saved === undefined ? 1 : Number(saved);
    },
    save: (prefs, userId, volume) => prefs.set(keyOf(userId), String(volume)),
  };
}

export const { of: volumeOf, save: saveVolume } = createVolumes('volume');
export const { of: screenVolumeOf, save: saveScreenVolume } = createVolumes('volume-screen');
