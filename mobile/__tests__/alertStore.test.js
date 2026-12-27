import { createAlertStore } from '../src/state/alertStore';
import { createFakeAlerts, createFakeAppState } from './helpers/fakeAlerts';
import { createFakeApi } from './helpers/fakeApi';

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

/** ringing: what the server has for this person: { kind, id } or nothing. */
function setup({ alerts = createFakeAlerts(), ringing = null, accepts = true, mayRecord = true } = {}) {
  const server = { ringing };
  const api = createFakeApi({
    'call:pending': () => {
      if (server.ringing && call.phase === 'idle') calls.become({ phase: 'ringing', kind: server.ringing.kind, entity: { id: server.ringing.id } });
      return { ringing: !!server.ringing };
    },
  });
  let call = { phase: 'idle', kind: null, entity: null };
  const listeners = [];
  const order = [];
  const calls = {
    get: () => call,
    subscribe: (listener) => { listeners.push(listener); },
    become(next) { call = { ...call, ...next }; listeners.forEach((listener) => listener()); },
    accept: jest.fn(async () => { order.push('accept'); if (accepts) calls.become({ phase: 'connected' }); return accepts; }),
    setQuiet: jest.fn((on) => { order.push(on ? 'quiet' : 'loud'); }),
    silence: jest.fn(),
  };
  const handlers = { in: [], out: [] };
  const session = { onSignedIn: (h) => handlers.in.push(h), onSignedOut: (h) => handlers.out.push(h) };
  const appState = createFakeAppState();
  const notices = [];
  const store = createAlertStore({
    emit: api.emit, native: alerts, calls, session, appState, notify: (text) => notices.push(text), serverUrl: 'https://s', readMs: 5,
    mayRecord: async () => mayRecord,
  });
  return {
    store, alerts, api, calls, notices, server, order, appState,
    signIn: async () => { handlers.in.forEach((h) => h()); await settle(); },
    signOut: () => handlers.out.forEach((h) => h()),
    registered: () => api.asked('push:register').map(({ pushId }) => pushId),
  };
}
const ANSWER = { action: 'answer', kind: 'direct', id: 'bia' };

test('every sign-in tells the server where to alert this phone', async () => {
  const { alerts, signIn, registered } = setup();
  expect(alerts.did('register')).toEqual([]); // Google hears nothing before that
  await signIn();
  expect(alerts.did('register')).toEqual([['register', 'https://s']]);
  expect(registered()).toEqual(['fid']);
  await signIn();
  expect(registered()).toEqual(['fid', 'fid']);
  alerts.tell('onRegistered', 'fid');
  alerts.tell('onRegistered', 'novo');
  expect(registered()).toEqual(['fid', 'fid', 'novo']);
});

test('a phone that cannot be alerted goes on without it', async () => {
  const { signIn, registered } = setup({ alerts: createFakeAlerts({ id: null }) });
  await signIn();
  expect(registered()).toEqual([]);
});

test('leaving the account stops the alerts even without a connection', async () => {
  const { alerts, signIn, signOut, registered, api } = setup();
  await signIn();
  const asked = api.sent.length;
  signOut();
  expect(alerts.did('unregister')).toHaveLength(1);
  expect(api.sent).toHaveLength(asked);
  alerts.tell('onRegistered', 'depois');
  expect(registered()).toEqual(['fid']);
});

test('leaving while the phone is still being registered tells the server nothing', async () => {
  const alerts = createFakeAlerts();
  let give;
  alerts.register.mockImplementation(() => new Promise((resolve) => { give = resolve; }));
  const { signIn, signOut, registered } = setup({ alerts });
  await signIn();
  signOut();
  give('fid');
  await settle();
  expect(registered()).toEqual([]);
});

test('answering from the notification joins the call once connected', async () => {
  const { store, calls, signIn, order, api, notices } = setup({ alerts: createFakeAlerts({ opening: ANSWER }), ringing: { kind: 'direct', id: 'bia' } });
  expect(store.get()).toMatchObject({ answering: true });
  expect(api.sent).toEqual([]);
  await signIn();
  expect(calls.accept).toHaveBeenCalledTimes(1);
  expect(order).toEqual(['quiet', 'accept', 'loud']); // it does not start to ring again
  expect(store.get()).toMatchObject({ answering: false, show: 'call' });
  store.shown();
  expect(store.get().show).toBe(null);
  await signIn();
  expect(calls.accept).toHaveBeenCalledTimes(1);
  expect(notices).toEqual([]);
});

test('answering with the app already ringing does not ask the server', async () => {
  const { alerts, calls, signIn, api } = setup();
  await signIn();
  calls.become({ phase: 'ringing', kind: 'direct', entity: { id: 'bia' } });
  const asked = api.asked('call:pending').length;
  alerts.tap('answer', 'direct', 'bia');
  await settle();
  expect(calls.accept).toHaveBeenCalledTimes(1);
  expect(api.asked('call:pending')).toHaveLength(asked);
});

test('a tap answers only the call it was for', async () => {
  const { store, calls, signIn } = setup({ alerts: createFakeAlerts({ opening: ANSWER }), ringing: { kind: 'group', id: 'g1' } });
  await signIn();
  expect(calls.accept).not.toHaveBeenCalled();
  expect(store.get()).toMatchObject({ answering: false, show: null });
  expect(calls.setQuiet).toHaveBeenLastCalledWith(false); // the other one rings
});

test('answering too late says so and stops what may still ring', async () => {
  const { store, calls, signIn, notices } = setup({ alerts: createFakeAlerts({ opening: ANSWER }) });
  await signIn();
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  expect(notices).toEqual(['A chamada já tinha terminado']);
  expect(calls.accept).not.toHaveBeenCalled();
  expect(calls.silence).toHaveBeenCalled();
  expect(store.get()).toMatchObject({ answering: false, show: null });
});

test('a connection lost while asking is asked again', async () => {
  const { calls, signIn, api, server } = setup({ alerts: createFakeAlerts({ opening: ANSWER }), ringing: { kind: 'direct', id: 'bia' } });
  const answer = api.replies['call:pending'];
  api.replies['call:pending'] = new Error('disconnected');
  await signIn();
  expect(calls.accept).not.toHaveBeenCalled();
  api.replies['call:pending'] = answer;
  expect(server.ringing).toBeTruthy();
  await signIn();
  expect(calls.accept).toHaveBeenCalledTimes(1);
});

test('opening from the call without answering keeps it ringing in the app', async () => {
  for (const opening of [{ ...ANSWER, action: 'call' }, null]) {
    const { calls, signIn } = setup({ alerts: createFakeAlerts({ opening }), ringing: { kind: 'direct', id: 'bia' } });
    await signIn();
    expect(calls.get().phase).toBe('ringing');
    expect(calls.accept).not.toHaveBeenCalled();
    expect(calls.setQuiet).not.toHaveBeenCalledWith(true);
  }
});

test('a connection that comes back during a call does not look for another', async () => {
  const { calls, signIn, api } = setup();
  calls.become({ phase: 'connected', kind: 'direct', entity: { id: 'bia' } });
  await signIn();
  expect(api.asked('call:pending')).toEqual([]);
});

test('answering while signed out goes to the login without a word', async () => {
  const { store, alerts, calls, signIn, signOut, notices } = setup({ alerts: createFakeAlerts({ opening: ANSWER, locked: true }) });
  signOut();
  expect(store.get()).toMatchObject({ answering: false, locked: true });
  expect(alerts.log.at(-1)).toEqual(['callOverLock', false]);
  alerts.lock(false);
  expect(store.get().locked).toBe(false);
  await signIn();
  expect(calls.accept).not.toHaveBeenCalled();
  expect(notices).toEqual([]);
});

test('tapping a message shows its conversation, the app being closed or open', async () => {
  const { store, alerts } = setup({ alerts: createFakeAlerts({ opening: { action: 'conversation', kind: 'dm', id: 'bia' } }) });
  expect(store.get().show).toBe('dm:bia');
  store.shown();
  alerts.tap('conversation', 'group', 'g1');
  expect(store.get().show).toBe('group:g1');
});

test('a locked phone only shows the call, and nothing more until it is unlocked', async () => {
  for (const end of ['hang up', 'unlock']) {
    const { store, alerts, calls, signIn } = setup({ alerts: createFakeAlerts({ opening: ANSWER, locked: true }), ringing: { kind: 'direct', id: 'bia' } });
    expect(store.get().locked).toBe(true);
    await signIn();
    expect(store.get()).toMatchObject({ locked: true, show: 'call' });
    expect(alerts.did('callOverLock')).toEqual([]);
    store.covered();
    expect(alerts.did('callOverLock')).toEqual([['callOverLock', true]]);
    alerts.lock(true); // the screen went off and on again
    expect(store.get().locked).toBe(true);
    if (end === 'unlock') alerts.lock(false);
    else calls.become({ phase: 'idle' });
    expect(alerts.did('callOverLock').at(-1)).toEqual(['callOverLock', false]);
    // The lock screen takes a moment to be back over the app.
    expect(store.get().locked).toBe(end !== 'unlock');
    alerts.lock(false);
    expect(store.get().locked).toBe(false);
  }
});

test('an unlocking that nobody told of is noticed as the app comes back', async () => {
  const { store, alerts, calls, signIn, appState } = setup({ alerts: createFakeAlerts({ opening: ANSWER, locked: true }), ringing: { kind: 'direct', id: 'bia' } });
  await signIn();
  calls.become({ phase: 'idle' });
  appState.become('background');
  alerts.isLocked = () => false;
  appState.become('active');
  expect(store.get().locked).toBe(false);
});

test('without the microphone allowed, a locked phone asks to be unlocked before answering', async () => {
  const start = () => setup({ alerts: createFakeAlerts({ opening: ANSWER, locked: true }), ringing: { kind: 'direct', id: 'bia' }, mayRecord: false });
  const unlocked = start();
  await unlocked.signIn();
  expect(unlocked.alerts.did('askUnlock')).toHaveLength(1);
  expect(unlocked.calls.accept).not.toHaveBeenCalled();
  unlocked.alerts.lock(false);
  expect(unlocked.store.get().locked).toBe(false); // or it would cover Android's question
  await settle();
  expect(unlocked.calls.accept).toHaveBeenCalledTimes(1);
  expect(unlocked.store.get()).toMatchObject({ answering: false, show: 'call' });

  const givenUp = start();
  await givenUp.signIn();
  givenUp.calls.become({ phase: 'idle' });
  await settle();
  expect(givenUp.calls.accept).not.toHaveBeenCalled();
  expect(givenUp.store.get()).toMatchObject({ answering: false, locked: true });

  const left = start();
  await left.signIn();
  left.signOut();
  await settle();
  await left.signIn();
  left.alerts.tap('answer', 'direct', 'bia');
  await settle();
  expect(left.alerts.did('askUnlock')).toHaveLength(2); // not stuck waiting for the first
});

test('answered with the phone unlocked, locking it later hides the app as always', async () => {
  const { store, alerts, signIn } = setup({ alerts: createFakeAlerts({ opening: ANSWER }), ringing: { kind: 'direct', id: 'bia' } });
  expect(alerts.did('callOverLock')).toEqual([['callOverLock', false]]);
  await signIn();
  alerts.lock(true);
  expect(store.get().locked).toBe(false);
});

test('too late with the phone locked, it goes back to being locked', async () => {
  const { store, alerts, signIn, notices } = setup({ alerts: createFakeAlerts({ opening: ANSWER, locked: true }) });
  await signIn();
  expect(notices).toHaveLength(1);
  expect(store.get().locked).toBe(true); // long enough to be read
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  expect(alerts.log.at(-1)).toEqual(['callOverLock', false]);
  expect(store.get()).toMatchObject({ answering: false, locked: true });
  alerts.lock(false);
  expect(store.get().locked).toBe(false);
});

test('coming to the front clears the message notifications', () => {
  const { alerts, appState } = setup();
  expect(alerts.did('clearMessages')).toHaveLength(1);
  appState.become('background');
  expect(alerts.did('clearMessages')).toHaveLength(1);
  appState.become('active');
  expect(alerts.did('clearMessages')).toHaveLength(2);
});
