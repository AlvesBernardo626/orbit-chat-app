/** Android's part of a call. `log` keeps the order things were asked in. */
export function createFakeNative(log = []) {
  const handlers = { onRoutes: [], onAction: [], onHold: [] };
  const listen = (name) => (handler) => {
    handlers[name].push(handler);
    return { remove: () => { handlers[name] = handlers[name].filter((h) => h !== handler); } };
  };
  const did = (name) => jest.fn((...args) => { log.push([name, ...args]); });
  return {
    log,
    start: jest.fn(async (title) => { log.push(['start', title]); }),
    update: jest.fn(),
    stop: did('stop'),
    setRoute: did('setRoute'),
    ring: did('ring'),
    stopRinging: did('stopRinging'),
    keepScreenOn: did('keepScreenOn'),
    onRoutes: listen('onRoutes'),
    onAction: listen('onAction'),
    onHold: listen('onHold'),
    tell: (name, value) => handlers[name].forEach((handler) => handler(value)),
  };
}

export function createFakePrefs(saved = {}) {
  return { saved, get: (key) => saved[key] ?? null, set: (key, value) => { saved[key] = value; } };
}
