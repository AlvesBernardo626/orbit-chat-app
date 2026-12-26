/** Android's part of the alerts. `log` keeps the order things were asked in. */
export function createFakeAlerts({ id = 'fid', opening = null, locked = false } = {}) {
  const handlers = {};
  const listen = (name) => (handler) => { handlers[name] = handler; return { remove() {} }; };
  const log = [];
  const did = (name, answer) => jest.fn((...args) => { log.push([name, ...args]); return answer?.(); });
  const alerts = {
    log,
    opening,
    locked,
    register: did('register', async () => id),
    unregister: did('unregister', async () => {}),
    takeOpening: () => { const taken = alerts.opening; alerts.opening = null; return taken; },
    isLocked: () => alerts.locked,
    askUnlock: did('askUnlock'),
    callOverLock: did('callOverLock'),
    clearMessages: did('clearMessages'),
    onRegistered: listen('onRegistered'),
    onOpening: listen('onOpening'),
    onLocked: listen('onLocked'),
    tell: (name, value) => handlers[name](value),
    /** A tap on a notification while the app is open somewhere. */
    tap(action, kind, id_) { alerts.opening = { action, kind, id: id_ }; handlers.onOpening(); },
    lock(on) { alerts.locked = on; handlers.onLocked(on); },
    did: (name) => log.filter(([what]) => what === name),
  };
  return alerts;
}

/** React Native's AppState. */
export function createFakeAppState() {
  const handlers = [];
  const appState = {
    currentState: 'active',
    addEventListener: (_, handler) => { handlers.push(handler); return { remove() {} }; },
    become(state) { appState.currentState = state; handlers.forEach((handler) => handler(state)); },
  };
  return appState;
}
