// Watches a WebRTC connection for interruptions. Short blips heal on their
// own; longer ones need an ICE restart, retried until the connection either
// recovers or is given up on. One that never happens is given up on too.
const GRACE_MS = 4000;
const RETRY_MS = 8000;
const GIVE_UP_MS = 30000;

function watchPeer(pc, { onTrouble, onRestart, onRecovered, onLost }) {
  let graceTimer = null;
  let retryTimer = null;
  let lostTimer = giveUpLater();

  function giveUpLater() {
    return setTimeout(() => { stop(); onLost(); }, GIVE_UP_MS);
  }

  function clear() {
    clearTimeout(graceTimer);
    clearInterval(retryTimer);
    clearTimeout(lostTimer);
    graceTimer = null;
    retryTimer = null;
    lostTimer = null;
  }

  function startTrouble() {
    onTrouble();
    onRestart();
    retryTimer = setInterval(onRestart, RETRY_MS);
    clearTimeout(lostTimer);
    lostTimer = giveUpLater();
  }

  function onChange() {
    const troubled = !!retryTimer;
    if (pc.connectionState === 'connected') {
      clear();
      if (troubled) onRecovered();
    } else if (pc.connectionState === 'failed' && !troubled) {
      clear();
      startTrouble();
    } else if (pc.connectionState === 'disconnected' && !troubled && !graceTimer) {
      graceTimer = setTimeout(startTrouble, GRACE_MS);
    }
  }

  function stop() {
    clear();
    pc.removeEventListener('connectionstatechange', onChange);
  }

  pc.addEventListener('connectionstatechange', onChange);
  return stop;
}

export { watchPeer };
