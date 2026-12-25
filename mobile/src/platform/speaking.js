// Who is talking, from the numbers WebRTC already keeps about each voice.
const ASK_EVERY_MS = 250;
const SPEAKING_LEVEL = 0.015;
const HOLD_MS = 400; // people pause between words

function loudest(stats) {
  let level = 0;
  if (stats) stats.forEach(({ audioLevel }) => { if (audioLevel > level) level = audioLevel; });
  return level;
}

/** Only asks while someone keeps calling isSpeaking().
 * @param getStats may answer nothing while there is no connection */
export function createTracker(getStats, { now = Date.now } = {}) {
  let askedAt = -Infinity;
  let asking = false;
  let litUntil = 0;
  let stopped = false;

  async function ask() {
    asking = true;
    askedAt = now();
    try {
      if (loudest(await getStats()) > SPEAKING_LEVEL) litUntil = now() + HOLD_MS;
    } catch {
      // the connection closed meanwhile
    }
    asking = false;
  }

  return {
    isSpeaking() {
      if (stopped) return false;
      if (!asking && now() - askedAt >= ASK_EVERY_MS) ask();
      return now() < litUntil;
    },
    stop() { stopped = true; },
  };
}
