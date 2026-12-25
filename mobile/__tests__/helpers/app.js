import { AppContext } from '../../src/state/AppContext';
import { createComposerStore } from '../../src/state/composerStore';
import { createFakeApi } from './fakeApi';

export const person = (id, extra) => ({
  id, username: id, tag: '0001', status: 'online', statusMessage: '', avatar: { type: 'initials', color: ['#22d3c9', '#0e7c86'] }, ...extra,
});
export const ME = person('ana');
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
export function createFakeApp({ friends = [], groups = [], incoming = [], outgoing = [], conversations = [], me = ME, upload = jest.fn(), account: given } = {}) {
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
  const session = { getToken: () => 'token', logout: jest.fn(), createRecoveryCode: jest.fn(async () => {}) };
  const composer = createComposerStore({ chat, upload });
  const navigation = { navigate: jest.fn(), goBack: jest.fn(), replace: jest.fn(), popToTop: jest.fn(), setOptions: jest.fn() };
  return {
    api, account, chat, session, composer, navigation,
    loseConnection: () => { api.socket.connected = false; listeners.disconnect(); },
    screen: (Screen, params) => (
      <AppContext.Provider value={{ api, account, chat, session, composer }}>
        <Screen navigation={navigation} route={{ params }} />
      </AppContext.Provider>
    ),
  };
}
