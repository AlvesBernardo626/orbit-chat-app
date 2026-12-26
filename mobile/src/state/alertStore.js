// Being told of calls and messages while the app is closed, and what to do
// when one of those notifications opens it.
const TOO_LATE = 'A chamada já tinha terminado';

/** @param native specs/NativeOrbitAlerts.js
 * @param calls from callStore.js
 * @param readMs how long TOO_LATE stays over a locked phone */
export function createAlertStore({ emit, native, calls, session, appState, notify, serverUrl, readMs = 3500 }) {
  // show: what to open, 'call' or the key of a conversation, until shown().
  let state = { locked: false, answering: false, show: null };
  const listeners = new Set();
  let signedIn = false;
  let pushId = null;
  let leaving = Promise.resolve();
  let wanted = null; // the call that was tapped, until the server says if it still rings
  let looking = false;
  let overLock = false; // Android lets the app be seen without unlocking
  let phoneLocked = false;

  function set(patch) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  // --- Where to alert this phone ---
  const tell = () => emit('push:register', { pushId }).catch(() => {});

  function identified(id) {
    if (!signedIn || !id || id === pushId) return;
    pushId = id;
    tell();
  }

  async function identify() {
    await leaving;
    if (signedIn) identified(await native.register(serverUrl));
  }

  // --- Over the lock ---
  function hideFromLock() {
    overLock = false;
    native.callOverLock(false);
    if (state.locked) set({ locked: false });
  }

  function lookAtLock() {
    if (overLock && !state.answering && (!phoneLocked || calls.get().phase === 'idle')) hideFromLock();
  }

  // --- The call that was tapped ---
  const isWanted = ({ kind, entity }) => kind === wanted.kind && entity.id === wanted.id;

  function answered(show = null) {
    wanted = null;
    calls.setQuiet(false);
    set({ answering: false, show: show || state.show });
    lookAtLock();
  }

  /** Whether someone is calling at this moment is for the server to say: the
   * app may have been closed, or asleep, when it started. */
  async function lookForCall() {
    if (!signedIn || looking) return;
    looking = true;
    try {
      if (calls.get().phase === 'idle') {
        // If so, it tells of the call again before it answers this.
        const { ringing } = await emit('call:pending', {}, { failOnDrop: true });
        if (!ringing) await nobodyCalling();
      }
      if (wanted?.answer) await answer();
      else wanted = null;
    } catch {
      // Lost with the connection, and asked again when it is back.
    } finally {
      looking = false;
    }
  }

  async function nobodyCalling() {
    calls.silence();
    if (!wanted) return;
    notify(TOO_LATE);
    const { answer: answering } = wanted;
    wanted = null;
    if (!answering) return;
    if (overLock) await new Promise((resolve) => { setTimeout(resolve, readMs); });
    answered();
  }

  async function answer() {
    const now = calls.get();
    if (now.phase === 'ringing' && isWanted(now)) await calls.accept();
    const { phase } = calls.get();
    answered(phase === 'calling' || phase === 'connected' ? 'call' : null);
  }

  function opened() {
    const opening = native.takeOpening();
    if (!opening) return;
    const { action, kind, id } = opening;
    if (action === 'conversation') { set({ show: `${kind}:${id}` }); return; }
    wanted = { kind, id, answer: action === 'answer' };
    if (wanted.answer) {
      calls.setQuiet(true);
      phoneLocked = native.isLocked();
      overLock = true; // as MainActivity.kt already did
      set({ answering: true, locked: phoneLocked });
      if (!phoneLocked) hideFromLock();
    }
    lookForCall();
  }

  native.onRegistered(identified);
  native.onOpening(opened);
  native.onLocked((locked) => { phoneLocked = locked; lookAtLock(); });
  calls.subscribe(lookAtLock);
  session.onSignedIn(() => {
    signedIn = true;
    if (pushId) tell();
    else identify().catch(() => {});
    lookForCall();
  });
  session.onSignedOut(() => {
    signedIn = false;
    pushId = null;
    // Asked of the phone itself: the server may be out of reach.
    leaving = native.unregister().catch(() => {});
    if (wanted?.answer) calls.setQuiet(false);
    wanted = null;
    set({ answering: false, show: null });
    if (overLock) hideFromLock();
  });
  const clear = () => { if (appState.currentState === 'active') native.clearMessages(); };
  appState.addEventListener('change', clear);
  clear();
  opened();

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    shown: () => set({ show: null }),
    /** Nothing but the call can be seen anymore. */
    covered() { if (overLock) native.callOverLock(true); },
    /** See screens/AlertsScreen.js. */
    getMissing: () => native.getMissing(),
    openSetting: (name) => native.openSetting(name),
    askUnlock: () => native.askUnlock(),
  };
}
