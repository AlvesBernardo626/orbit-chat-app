/** Android's part of the updates, on a phone with 1.9.0. */
export function createFakeUpdates({ allowed = true } = {}) {
  let onProgress;
  const failing = (code) => Object.assign(new Error(code), { code });
  const running = {};
  const run = (name) => jest.fn(() => new Promise((resolve, reject) => { running[name] = { resolve, reject }; }));
  const updates = {
    allowed,
    current: () => ({ version: '1.9.0', versionCode: 10900 }),
    mayInstall: jest.fn(() => updates.allowed),
    askToInstall: jest.fn(),
    download: run('download'),
    install: run('install'),
    onProgress: (handler) => { onProgress = handler; return { remove() {} }; },
    progress: (part) => onProgress(part),
    finish: (name) => running[name].resolve(),
    fail: (name, code) => running[name].reject(failing(code)),
  };
  return updates;
}
