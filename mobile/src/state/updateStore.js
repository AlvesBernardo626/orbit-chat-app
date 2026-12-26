// New versions of the app, taken from the releases page: there is no store to
// do it. Android asks the person before installing, and refuses an app that
// was not signed with the same key.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LARGEST = 300_000_000;
const QUIET_UNTIL = 'updateQuietUntil';
// Android may close the app when it gives the permission to install.
const ACCEPTED = 'updateAccepted';

const megabytes = (size) => Math.ceil(size / 1_000_000);
const PROBLEMS = {
  network: () => 'Não foi possível baixar a atualização. Confira a internet.',
  damaged: () => 'O arquivo chegou com defeito e foi apagado.',
  space: (size) => `Falta espaço no celular. Libere pelo menos ${megabytes(size * 2)} MB.`,
  refused: () => 'O Android não instalou a atualização.',
};

const isRelease = (found) => /^\d+\.\d+\.\d+$/.test(found?.version) && Number.isInteger(found.versionCode)
  && Number.isInteger(found.size) && found.size > 0 && found.size <= LARGEST && /^[0-9a-f]{64}$/.test(found.sha256);

/** @param native specs/NativeOrbitUpdates.js
 * @param calls from callStore.js: a call is never interrupted */
export function createUpdateStore({ native, fetch, calls, prefs, appState, releasesUrl, now = Date.now }) {
  // phase: 'none' | 'offered' | 'downloading' | 'ready' | 'failed'.
  // asking: whether to have it in front of the person.
  let state = { phase: 'none', asking: false, version: null, size: 0, progress: 0, problem: null };
  const listeners = new Set();
  let release = null;
  let wantsToAsk = false;
  let installing = false; // to be done as soon as it can be
  let permitting = false; // the person is in Android's settings
  let checkedAt = -Infinity;

  const inCall = () => calls.get().phase !== 'idle';
  const inFront = () => appState.currentState === 'active';

  function set(patch) {
    state = { ...state, ...patch, asking: wantsToAsk && !inCall() };
    listeners.forEach((listener) => listener());
  }

  function failed(code) {
    wantsToAsk = true;
    set({ phase: 'failed', problem: (PROBLEMS[code] || PROBLEMS.network)(release.size) });
  }

  async function check() {
    const idle = () => state.phase === 'none' || state.phase === 'offered';
    if (!idle() || permitting || now() - checkedAt < HOUR) return;
    checkedAt = now();
    let found;
    try {
      const answer = await fetch(`${releasesUrl}/latest/download/orbit-android.json`, { cache: 'no-store' });
      found = answer.ok ? await answer.json() : null;
    } catch {
      checkedAt = -Infinity; // no internet, most likely: any time is good to look again
      return;
    }
    if (!idle() || permitting || !isRelease(found) || found.versionCode <= native.current().versionCode) return;
    release = found;
    const goOn = prefs.get(ACCEPTED) === release.version && native.mayInstall();
    prefs.set(ACCEPTED, null);
    wantsToAsk = wantsToAsk || goOn || now() >= Number(prefs.get(QUIET_UNTIL) || 0);
    set({ phase: 'offered', version: release.version, size: release.size });
    if (goOn) download();
  }

  async function download() {
    set({ phase: 'downloading', progress: 0, problem: null });
    const { version, size, sha256 } = release;
    try {
      await native.download(`${releasesUrl}/download/v${version}/Orbit-${version}.apk`, size, sha256);
    } catch (err) {
      failed(err.code);
      return;
    }
    installing = true;
    set({ phase: 'ready' });
    installWhenPossible();
  }

  function installWhenPossible() {
    if (!installing || inCall() || !inFront()) return;
    installing = false;
    // Once installed this app is closed, so only the other endings come back.
    native.install().catch((err) => {
      if (err.code !== 'cancelled') return failed('refused');
      wantsToAsk = true;
      return set({ phase: 'ready' });
    });
  }

  function accept() {
    if (state.phase === 'ready') {
      installing = true;
      installWhenPossible();
    } else if (state.phase === 'offered' || state.phase === 'failed') {
      if (native.mayInstall()) { download(); return; }
      permitting = true;
      prefs.set(ACCEPTED, release.version);
      native.askToInstall();
    }
  }

  function backInFront() {
    if (permitting) {
      permitting = false;
      prefs.set(ACCEPTED, null);
      if (native.mayInstall()) download();
    }
    installWhenPossible();
    check();
  }

  native.onProgress((progress) => { if (state.phase === 'downloading') set({ progress }); });
  appState.addEventListener('change', (next) => { if (next === 'active') backInFront(); });
  calls.subscribe(() => {
    if (state.asking !== (wantsToAsk && !inCall())) set({});
    installWhenPossible();
  });

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check,
    accept,
    /** Puts it in front of the person, after the call if there is one. */
    show() {
      wantsToAsk = true;
      set({});
    },
    /** Out of the way, for a day if nothing was started. */
    later() {
      if (state.phase === 'offered') prefs.set(QUIET_UNTIL, String(now() + DAY));
      wantsToAsk = false;
      set({});
    },
  };
}
