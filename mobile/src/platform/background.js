// Tells the server that the app left the screen. Android may freeze it there
// at any moment, so from then on it is alerted through Google too, and after
// a while disconnected: the server keeps the time, because this can't.

/** @param appState React Native's AppState
 * @param calls from state/callStore.js: a call goes on in the background */
export function watchBackground({ emit, appState, calls, session }) {
  let signedIn = false;
  let told = false;

  function look() {
    const away = appState.currentState === 'background' && calls.get().phase === 'idle';
    if (!signedIn || away === told) return;
    told = away;
    // Lost with the connection: a new one starts as if in front, see below.
    emit('app:background', { background: away }, { failOnDrop: true }).catch(() => {});
  }

  appState.addEventListener('change', look);
  calls.subscribe(look);
  session.onSignedIn(() => { signedIn = true; told = false; look(); });
  session.onSignedOut(() => { signedIn = false; });
}
