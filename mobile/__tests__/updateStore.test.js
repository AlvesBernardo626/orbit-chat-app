import { createUpdateStore } from '../src/state/updateStore';
import { createFakeAppState } from './helpers/fakeAlerts';
import { createFakePrefs } from './helpers/fakeCalls';
import { createFakeUpdates } from './helpers/fakeUpdates';

const URL = 'https://exemplo.test/releases';
const SHA = 'ab'.repeat(32);
const NEXT = { version: '1.10.0', versionCode: 11000, size: 62_000_000, sha256: SHA };
const HOUR = 3_600_000;

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function createFakeCalls() {
  let state = { phase: 'idle' };
  const listeners = [];
  return {
    get: () => state,
    subscribe: (listener) => { listeners.push(listener); return () => {}; },
    become(phase) { state = { phase }; listeners.forEach((listener) => listener()); },
  };
}

/** A phone with 1.9.0; `published`: what the releases page answers. */
function setUp({ published = NEXT, allowed, saved } = {}) {
  const native = createFakeUpdates({ allowed });
  const calls = createFakeCalls();
  const appState = createFakeAppState();
  const prefs = createFakePrefs(saved);
  const clock = { now: 1_000 * HOUR };
  const answer = { json: published };
  const fetch = jest.fn(async () => {
    if (answer.json instanceof Error) throw answer.json;
    return { ok: answer.json !== 404, json: async () => { if (answer.json === 'text') throw new SyntaxError('x'); return answer.json; } };
  });
  const create = () => createUpdateStore({ native, fetch, calls, prefs, appState, releasesUrl: URL, now: () => clock.now });
  return { native, calls, appState, prefs, clock, answer, fetch, create, store: create() };
}

const accepted = async (options) => {
  const all = setUp(options);
  await all.store.check();
  all.store.accept();
  await settle();
  return all;
};

test('offers only a newer version', async () => {
  const { store, fetch } = setUp();
  await store.check();
  expect(fetch.mock.calls[0][0]).toBe(`${URL}/latest/download/orbit-android.json`);
  expect(store.get()).toMatchObject({ phase: 'offered', asking: true, version: '1.10.0', size: NEXT.size });

  const odd = [
    { ...NEXT, version: '1.9.0', versionCode: 10900 }, { ...NEXT, version: '1.8.0', versionCode: 10800 },
    404, 'text', new TypeError('Network request failed'), null, [], {},
    { ...NEXT, version: '../../outro' }, { ...NEXT, versionCode: '11000' }, { ...NEXT, size: -1 }, { ...NEXT, size: 1e12 }, { ...NEXT, sha256: 'abc' },
  ];
  for (const published of odd) {
    const { store: other } = setUp({ published });
    await other.check();
    expect(other.get()).toMatchObject({ phase: 'none', asking: false });
  }
});

test('looks again when the person comes back, at most once an hour', async () => {
  const { store, fetch, appState, clock, answer } = setUp({ published: 404 });
  await store.check();
  appState.become('background');
  appState.become('active');
  expect(fetch).toHaveBeenCalledTimes(1);
  clock.now += HOUR;
  answer.json = NEXT;
  appState.become('active');
  await settle();
  expect(store.get().phase).toBe('offered');
});

test('without internet it does not wait an hour', async () => {
  const { store, appState, answer } = setUp({ published: new TypeError('Network request failed') });
  await store.check();
  answer.json = NEXT;
  appState.become('active');
  await settle();
  expect(store.get().phase).toBe('offered');
});

test('downloads from the releases page, never from an address in the file, and installs', async () => {
  const { store, native } = await accepted({ published: { ...NEXT, url: 'https://outro.test/x.apk' } });
  expect(native.download).toHaveBeenCalledWith(`${URL}/download/v1.10.0/Orbit-1.10.0.apk`, NEXT.size, SHA);
  native.progress(0.4);
  expect(store.get()).toMatchObject({ phase: 'downloading', asking: true, progress: 0.4 });
  expect(native.install).not.toHaveBeenCalled();
  native.finish('download');
  await settle();
  expect(store.get().phase).toBe('ready');
  expect(native.install).toHaveBeenCalledTimes(1);
});

test('nothing is offered or installed during a call', async () => {
  const { store, native, calls } = setUp();
  calls.become('connected');
  await store.check();
  expect(store.get()).toMatchObject({ phase: 'offered', asking: false });
  calls.become('idle');
  expect(store.get().asking).toBe(true);

  store.accept();
  calls.become('ringing');
  expect(store.get()).toMatchObject({ phase: 'downloading', asking: false });
  native.finish('download');
  await settle();
  expect(native.install).not.toHaveBeenCalled();
  calls.become('connected');
  expect(native.install).not.toHaveBeenCalled();
  calls.become('idle');
  expect(native.install).toHaveBeenCalledTimes(1);
});

test('the installer waits for the person to be in the app', async () => {
  const { native, appState } = await accepted();
  appState.become('background');
  native.finish('download');
  await settle();
  expect(native.install).not.toHaveBeenCalled(); // Android would not show it
  appState.become('active');
  expect(native.install).toHaveBeenCalledTimes(1);
});

test('later stays quiet for a day', async () => {
  const { store, clock, create } = setUp();
  await store.check();
  store.later();
  expect(store.get()).toMatchObject({ phase: 'offered', asking: false, version: '1.10.0' }); // "Você" still has it
  const opened = create(); // the app was closed and opened
  clock.now += 23 * HOUR;
  await opened.check();
  expect(opened.get()).toMatchObject({ phase: 'offered', asking: false });
  opened.show();
  expect(opened.get().asking).toBe(true);
  opened.later();
  clock.now += 24 * HOUR;
  await opened.check();
  expect(opened.get().asking).toBe(true);
});

test('a broken or cut download is thrown away and can be repeated', async () => {
  const { store, native } = await accepted();
  const problems = [];
  for (const code of ['damaged', 'network', 'space']) {
    native.fail('download', code);
    await settle();
    expect(store.get()).toMatchObject({ phase: 'failed', asking: true });
    problems.push(store.get().problem);
    store.accept();
    await settle();
    expect(store.get()).toMatchObject({ phase: 'downloading', problem: null, progress: 0 });
  }
  expect(new Set(problems).size).toBe(3);
  expect(problems[2]).toContain('124 MB'); // the file and what is installed from it
  expect(native.install).not.toHaveBeenCalled();
  expect(native.download).toHaveBeenCalledTimes(4);
});

test('asks for Android\'s permission to install the first time', async () => {
  const { store, native, appState } = await accepted({ allowed: false });
  expect(native.askToInstall).toHaveBeenCalledTimes(1);
  expect(native.download).not.toHaveBeenCalled();
  appState.become('background');
  appState.become('active'); // came back without giving it
  expect(store.get()).toMatchObject({ phase: 'offered', asking: true });
  expect(native.download).not.toHaveBeenCalled();

  store.accept();
  appState.become('background');
  native.allowed = true;
  appState.become('active');
  expect(native.download).toHaveBeenCalledTimes(1);
});

test('goes on after the permission even when Android closed the app to give it', async () => {
  const { native, create } = await accepted({ allowed: false });
  native.allowed = true;
  const opened = create();
  await opened.check();
  expect(native.download).toHaveBeenCalledTimes(1);
  expect(opened.get().phase).toBe('downloading');

  const again = create(); // only that once
  await again.check();
  expect(native.download).toHaveBeenCalledTimes(1);
  expect(again.get().phase).toBe('offered');
});

test('cancelling Android\'s installer goes back to ready', async () => {
  const { store, native, appState } = await accepted();
  native.finish('download');
  await settle();
  native.fail('install', 'cancelled');
  await settle();
  expect(store.get()).toMatchObject({ phase: 'ready', asking: true, problem: null });
  appState.become('active');
  expect(native.install).toHaveBeenCalledTimes(1); // not again by itself
  store.accept();
  expect(native.install).toHaveBeenCalledTimes(2);
  native.fail('install', 'refused');
  await settle();
  expect(store.get()).toMatchObject({ phase: 'failed', asking: true });
});

test('a check while something is going on changes nothing', async () => {
  const { store, clock, answer } = await accepted();
  clock.now += 2 * HOUR;
  answer.json = { ...NEXT, version: '1.11.0', versionCode: 11100 };
  await store.check();
  expect(store.get()).toMatchObject({ phase: 'downloading', version: '1.10.0' });
});
