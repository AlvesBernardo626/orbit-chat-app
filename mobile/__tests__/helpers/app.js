import { AppContext } from '../../src/state/AppContext';
import { createComposerStore } from '../../src/state/composerStore';
import { createFakeApi } from './fakeApi';

export const person = (id, extra) => ({
  id, username: id, tag: '0001', status: 'online', statusMessage: '', avatar: { type: 'initials', color: ['#22d3c9', '#0e7c86'] }, ...extra,
});
export const ME = person('ana');
export const NO_CALL = {
  kind: null, phase: 'idle', entity: null, from: null, people: [], micMuted: false, deafened: false, held: false,
  connectedAt: null, routes: [], route: '', sharing: false, shareCut: false, screens: [],
};
let clock = 0;
export const message = (from, text, extra) => {
  clock += 1;
  return { id: `m${clock}`, from, to: 'x', text, createdAt: Date.now() + clock, ...extra };
};

function fakeStore(initial, actions) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    set(next) { state = next; listeners.forEach((listener) => listener()); },
    ...actions,
  };
}

/** Everything a screen needs, with invented people and conversations. */
export function createFakeApp({ friends = [], groups = [], incoming = [], outgoing = [], conversations = [], me = ME, upload = jest.fn(), account: given, call = {}, alert = {}, missing = [], update = {} } = {}) {
  const api = createFakeApi();
  const listeners = {};
  api.socket.on = (event, handler) => { listeners[event] = handler; };
  const account = given || fakeStore({ me, friends, incoming, outgoing, groups }, {
    person: (id) => [me, ...friends, ...groups.flatMap((g) => g.members)].find((p) => p.id === id) || null,
  });
  const byKey = Object.fromEntries(conversations.map((c) => [c.key, {
    messages: null, unread: 0, mentioned: false, lastMessage: c.messages?.at(-1) ?? null, ...c,
  }]));
  const chat = fakeStore({ ready: true, conversations: byKey }, {
    open: jest.fn(async () => {}), setViewing: jest.fn(), send: jest.fn(async () => ({})), edit: jest.fn(async () => ({})), load: jest.fn(async () => {}),
  });
  const calls = fakeStore({ ...NO_CALL, ...call }, {
    ...Object.fromEntries(['decline', 'hangUp', 'toggleMic', 'toggleDeafen', 'setRoute', 'setVolume',
      'stopSharing', 'dismissShareCut', 'setScreenVolume', 'keepScreenOn'].map((name) => [name, jest.fn()])),
    ...Object.fromEntries(['callFriend', 'callGroup', 'accept', 'shareScreen'].map((name) => [name, jest.fn(async () => true)])),
    shareOptions: jest.fn(async () => ({ quality: 'smooth', mobileData: false })), screenVolumeOf: jest.fn(() => 1),
    volumeOf: jest.fn(() => 1), isSpeaking: jest.fn(() => false), makeGroup: jest.fn(() => true),
  });
  const alerts = fakeStore({ locked: false, answering: false, show: null, ...alert }, {
    ...Object.fromEntries(['covered', 'askUnlock'].map((name) => [name, jest.fn()])),
    getMissing: jest.fn(async () => missing), openSetting: jest.fn(),
    shown: jest.fn(() => alerts.set({ ...alerts.get(), show: null })),
  });
  const updates = fakeStore({ phase: 'none', asking: false, version: null, size: 0, progress: 0, problem: null, ...update }, {
    ...Object.fromEntries(['check', 'accept', 'later', 'show'].map((name) => [name, jest.fn()])),
  });
  const session = { getToken: () => 'token', logout: jest.fn(), createRecoveryCode: jest.fn(async () => {}) };
  const composer = createComposerStore({ chat, upload });
  const navigation = { navigate: jest.fn(), goBack: jest.fn(), dispatch: jest.fn(), replace: jest.fn(), popToTop: jest.fn(), popTo: jest.fn(), setOptions: jest.fn() };
  const wrap = (element) => (
    <AppContext.Provider value={{ api, account, chat, session, composer, calls, alerts, updates }}>{element}</AppContext.Provider>
  );
  return {
    api, account, chat, session, composer, navigation, calls, alerts, updates, wrap,
    callIs: (patch) => calls.set({ ...calls.get(), ...patch }),
    loseConnection: () => { api.socket.connected = false; listeners.disconnect(); },
    screen: (Screen, params) => wrap(<Screen navigation={navigation} route={{ params }} />),
  };
}
