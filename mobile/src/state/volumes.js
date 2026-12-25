// How loud each person is on this phone, from one call to the next.
const keyOf = (userId) => `volume:${userId}`;

/** 0 to 2; 1 is as they sent it. */
export function volumeOf(prefs, userId) {
  const saved = prefs.get(keyOf(userId));
  return saved === null || saved === undefined ? 1 : Number(saved);
}

export const saveVolume = (prefs, userId, volume) => prefs.set(keyOf(userId), String(volume));
