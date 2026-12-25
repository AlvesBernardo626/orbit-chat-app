const REFRESH_MS = 4 * 60 * 60 * 1000;

// Server-provided STUN/TURN list (TURN credentials are generated server-side).
// Starts as STUN-only so calls still work before the first fetch completes.
function createIceServers(emit) {
  let list = [{ urls: 'stun:stun.l.google.com:19302' }];
  let timer = null;

  function set(next) {
    if (Array.isArray(next) && next.length) list = next;
  }

  async function refresh() {
    try {
      const res = await emit('ice:config');
      set(res && res.iceServers);
    } catch {
      // keep the last known list
    }
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  // Called once logged in: TURN credentials expire, so keep them fresh for
  // long-running sessions.
  function start(initial) {
    set(initial);
    stop();
    timer = setInterval(refresh, REFRESH_MS);
  }

  return { get: () => list, start, stop };
}

export { createIceServers };
