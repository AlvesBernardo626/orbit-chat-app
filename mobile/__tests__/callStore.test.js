import { createCalls } from '@shared/calls';
import { createCallStore } from '../src/state/callStore';
import { createServices } from '../src/state/createServices';
import { createFakeApi } from './helpers/fakeApi';
import { createFakeNative, createFakePrefs } from './helpers/fakeCalls';
import { createPlatforms, settle } from '../../test/helpers/fakeRtc';

const [ANA, BIA, CAIO] = ['ana', 'bia', 'caio'].map((id) => ({ id, username: id }));
const GROUP = { id: 'g1', name: 'turma', members: [ANA, BIA, CAIO], activeCallMemberIds: [] };
const SPEAKER = { id: '1', kind: 'speaker', name: '' };
const EARPIECE = { id: '2', kind: 'earpiece', name: '' };
const BUDS = { id: '3', kind: 'bluetooth', name: 'Buds' };

// Calls left open would keep their timers after the test.
const open = [];
afterEach(() => { open.splice(0).forEach((calls) => calls.hangUp()); });

/** ana is on the phone under test; bia and caio are the shared code alone. */
function setup({ prefs = createFakePrefs(), groups = [GROUP], microphone = true } = {}) {
  const [phone, biaSide, caioSide] = createPlatforms('ana', 'bia', 'caio');
  const native = createFakeNative();
  const openMicrophone = phone.nextMicrophone;
  phone.nextMicrophone = async () => { native.log.push(['microphone']); return openMicrophone(); };
  const known = { me: ANA, friends: [BIA, CAIO], groups };
  const calls = createCalls(phone.platform);
  const notices = [];
  const askMicrophone = jest.fn(async () => microphone);
  const store = createCallStore({
    calls, native, prefs, askMicrophone, notify: (text) => notices.push(text),
    account: { get: () => known, person: (id) => [ANA, BIA, CAIO].find((p) => p.id === id) || null },
  });
  const [bia, caio] = [createCalls(biaSide.platform), createCalls(caioSide.platform)];
  open.push(calls, bia, caio);
  return {
    phone, native, calls, notices, askMicrophone, store, prefs, known, bia, caio, biaSide,
    did: (name) => native.log.filter(([what]) => what === name),
  };
}

async function talkingWithBia(options) {
  const all = setup(options);
  await all.store.callFriend(BIA);
  await settle();
  await all.bia.direct.acceptIncoming();
  await settle();
  expect(all.store.get()).toMatchObject({ kind: 'direct', phase: 'connected' });
  return all;
}

test('calling asks for the microphone first; refusing starts nothing and says why', async () => {
  const { store, native, phone, notices, askMicrophone } = setup({ microphone: false });
  expect(await store.callFriend(BIA)).toBe(false);
  expect(askMicrophone).toHaveBeenCalled();
  expect(native.log).toEqual([]);
  expect(phone.sent).toEqual([]);
  expect(notices).toEqual(['O Orbit precisa do microfone para a chamada']);
  expect(store.get().phase).toBe('idle');
});

test('the service starts before the microphone opens and stops with the call', async () => {
  const { store, native } = await talkingWithBia();
  expect(native.log).toEqual([['start', 'bia'], ['microphone']]);
  expect(native.update).toHaveBeenLastCalledWith('bia', false, store.get().connectedAt);
  store.hangUp();
  expect(native.log.at(-1)).toEqual(['stop']);
  expect(store.get()).toMatchObject({ kind: null, phase: 'idle', people: [], routes: [] });
});

test('if the service cannot start the call does not go on', async () => {
  const { store, native, phone, bia, notices, did } = setup();
  native.start.mockRejectedValue(new Error('no_service'));
  expect(await store.callFriend(BIA)).toBe(false);
  expect(phone.sent).toEqual([]);
  expect(notices).toEqual(['O Android não deixou a chamada começar. Tente de novo.']);

  await bia.direct.startCall(ANA);
  expect(await store.accept()).toBe(false);
  expect(did('microphone')).toEqual([]);
  expect(store.get().phase).toBe('ringing');
});

test('two taps make one call, and hanging up while it starts stops it', async () => {
  const { store, native, phone } = setup();
  const first = store.callFriend(BIA);
  expect(await store.callFriend(BIA)).toBe(false);
  expect(await first).toBe(true);
  expect(native.start).toHaveBeenCalledTimes(1);
  store.hangUp();

  const again = store.callFriend(BIA);
  store.hangUp();
  expect(await again).toBe(false);
  expect(phone.sent.filter((s) => s.event === 'call:invite')).toHaveLength(1);
});

test('someone calling while a call is being prepared rings, and nothing else starts', async () => {
  const { store, native, bia, did, phone } = setup();
  let begin;
  native.start.mockReturnValue(new Promise((resolve) => { begin = resolve; }));
  const calling = store.callFriend(CAIO);
  await bia.direct.startCall(ANA);
  begin();
  expect(await calling).toBe(false);
  expect(store.get()).toMatchObject({ phase: 'ringing', entity: { id: 'bia' } });
  expect(did('stop')).toHaveLength(1);
  expect(phone.sent).toEqual([]);
});

test('ringing plays until answered, declined, cancelled or answered elsewhere', async () => {
  const { store, native, bia, phone, did } = setup();
  const ringing = async () => {
    await bia.direct.startCall(ANA);
    expect(store.get()).toMatchObject({ kind: 'direct', phase: 'ringing', entity: { id: 'bia' } });
    expect(native.log.at(-1)).toEqual(['ring', 'bia', 'Chamada de voz']);
  };
  const endings = [
    () => store.accept(),
    () => store.decline(),
    () => bia.direct.cancelOutgoing(),
    () => phone.deliver('call:cancelled', { from: 'bia', reason: 'answered' }),
  ];
  for (const [i, end] of endings.entries()) {
    await ringing();
    await end();
    await settle();
    expect(did('stopRinging')).toHaveLength(i + 1);
    store.hangUp();
    bia.hangUp();
    await settle();
  }
  expect(phone.toasts).toContain('Você atendeu em outro aparelho');
});

test('a call cancelled while Android asks about the microphone is not answered', async () => {
  const { store, bia, askMicrophone, did, phone } = setup();
  let allow;
  askMicrophone.mockReturnValue(new Promise((resolve) => { allow = resolve; }));
  await bia.direct.startCall(ANA);
  const answering = store.accept();
  bia.direct.cancelOutgoing();
  await settle();
  allow(true);
  expect(await answering).toBe(false);
  expect(did('microphone')).toEqual([]);
  expect(phone.sent).toEqual([]);
});

test('a group rings with its name and who called', async () => {
  const { store, native, caio } = setup();
  caio.group.startGroupCall(GROUP);
  await settle();
  // The server sends the group as it is; the pretend one only sends its id.
  expect(store.get()).toMatchObject({ kind: 'group', phase: 'ringing', entity: { name: 'turma' }, from: { id: 'caio' } });
  expect(native.log.at(-1)).toEqual(['ring', 'turma', 'caio iniciou uma chamada em grupo']);
  await store.accept();
  await settle();
  expect(store.get().people.map((p) => p.id)).toEqual(['ana', 'caio']);
});

test('the notification buttons mute and hang up, also in the background', async () => {
  const { store, native, bia } = await talkingWithBia();
  native.tell('onAction', 'mute');
  expect(store.get().micMuted).toBe(true);
  expect(native.update).toHaveBeenLastCalledWith('bia', true, expect.any(Number));
  await settle();
  expect(bia.direct.remoteMicMuted).toBe(true);
  native.tell('onAction', 'hangUp');
  await settle();
  expect(store.get().phase).toBe('idle');
  expect(bia.direct.state).toBe('idle');
});

test('a phone call holds the call and lets it go', async () => {
  const { store, native, calls } = await talkingWithBia();
  native.tell('onHold', true);
  expect(store.get().held).toBe(true);
  expect(calls.direct.localStream.getAudioTracks()[0].enabled).toBe(false);
  native.tell('onHold', false);
  expect(store.get().held).toBe(false);
  expect(calls.direct.localStream.getAudioTracks()[0].enabled).toBe(true);
  native.tell('onHold', true);
  store.hangUp();
  expect(calls.direct.held).toBe(false); // the next one starts fresh
});

test('a headset plugged in takes the sound and the choice of the person is kept', async () => {
  const { store, native, did } = await talkingWithBia();
  native.tell('onRoutes', { routes: [EARPIECE, SPEAKER] });
  expect(store.get()).toMatchObject({ route: SPEAKER.id, routes: [EARPIECE, SPEAKER] });
  native.tell('onRoutes', { routes: [EARPIECE, SPEAKER, BUDS] });
  expect(store.get().route).toBe(BUDS.id);
  store.setRoute(EARPIECE.id);
  native.tell('onRoutes', { routes: [EARPIECE, SPEAKER, BUDS] });
  expect(store.get().route).toBe(EARPIECE.id);
  expect(did('setRoute').map(([, id]) => id)).toEqual([SPEAKER.id, BUDS.id, EARPIECE.id, EARPIECE.id]);
});

test('the volume of each person is remembered for the next call', async () => {
  const prefs = createFakePrefs();
  const { store, phone } = await talkingWithBia({ prefs });
  expect(store.volumeOf('bia')).toBe(1);
  store.setVolume('bia', 1.5);
  expect(phone.voices[0].volume).toBe(1.5);
  expect(setup({ prefs }).store.volumeOf('bia')).toBe(1.5);
  store.setVolume('bia', 0);
  expect(store.volumeOf('bia')).toBe(0);
});

test('calling while in another call explains instead of calling', async () => {
  const { store, notices, native } = await talkingWithBia();
  expect(await store.callFriend(BIA)).toBe(true); // just goes back to it
  expect(await store.callFriend(CAIO)).toBe(false);
  expect(await store.callGroup(GROUP)).toBe(false);
  store.hangUp();
  await settle();
  await store.callGroup(GROUP);
  expect(await store.callGroup(GROUP)).toBe(true);
  expect(await store.callGroup({ ...GROUP, id: 'g2' })).toBe(false);
  expect(await store.callFriend(BIA)).toBe(false);
  expect(notices).toEqual([
    'Você já está em uma chamada', 'Encerre a chamada atual primeiro',
    'Você já está em uma chamada em grupo', 'Você já está em uma chamada em grupo',
  ]);
  expect(native.start).toHaveBeenCalledTimes(2);
});

test('calling a group with people already in it joins them', async () => {
  const { store, phone, caio, bia, known } = setup();
  caio.group.startGroupCall(GROUP);
  await settle();
  store.decline();
  bia.hangUp();
  known.groups = [{ ...GROUP, activeCallMemberIds: ['caio'] }];
  await store.callGroup(GROUP); // what the screen had may be older
  await settle();
  const asked = phone.sent.map((s) => s.event);
  expect(asked).toContain('call:group-join');
  expect(asked).not.toContain('call:group-start');
  expect(store.get().people.map((p) => p.id)).toEqual(['ana', 'caio']);
});

test('turning a call into a group ends the first and calls everyone', async () => {
  const { store, phone, bia, caio, did } = await talkingWithBia();
  expect(store.makeGroup(GROUP)).toBe(true);
  await settle();
  const asked = phone.sent.map((s) => s.event);
  expect(asked.indexOf('call:end')).toBeLessThan(asked.indexOf('call:group-start'));
  expect(asked).toContain('call:end');
  expect(store.get()).toMatchObject({ kind: 'group', phase: 'connected', entity: { id: 'g1' } });
  expect([bia.group.state, caio.group.state]).toEqual(['ringing', 'ringing']);
  expect(did('stop')).toEqual([]); // the same service goes on
  store.hangUp();
  expect(store.makeGroup(GROUP)).toBe(false); // the call ended while choosing people
});

test('shows who is muted, sharing and in the call', async () => {
  const { store, bia, biaSide } = await talkingWithBia();
  bia.direct.toggleMic();
  biaSide.platform.emit('screenshare:state', { to: 'ana', sharing: true });
  await settle();
  expect(store.get().people).toEqual([
    { id: 'ana', user: ANA, muted: false, sharing: false },
    { id: 'bia', user: BIA, muted: true, sharing: true },
  ]);
  const before = store.get();
  const listener = jest.fn();
  store.subscribe(listener);
  store.toggleDeafen();
  expect(listener).toHaveBeenCalled();
  expect(store.get()).not.toBe(before);
  expect(store.get()).toMatchObject({ deafened: true, micMuted: true });
});

test('signing out or losing the session hangs up before leaving', async () => {
  const LOGIN = { user: ANA, friends: [BIA], incoming: [], outgoing: [], iceServers: [{ urls: 'turn:teste' }] };
  for (const how of ['logout', 'expired']) {
    const api = createFakeApi({ 'auth:session': LOGIN, 'groups:list': { groups: [] }, 'chat:list': { conversations: [] } });
    const [{ platform }] = createPlatforms('ana');
    const native = createFakeNative();
    const services = createServices({
      api, uploadFile: jest.fn(), native, prefs: createFakePrefs(), callPlatform: platform,
      askMicrophone: async () => true, notify: jest.fn(),
      store: { load: async () => 'guardado', save: async () => {}, clear: async () => {} },
    });
    await services.session.start();
    await services.calls.callFriend(BIA);
    api.push('call:accepted', { from: 'bia' });
    await settle();
    expect(services.calls.get().phase).toBe('connected');
    if (how === 'logout') await services.session.logout();
    else await api.connection.expired();
    const asked = api.sent.map((s) => s.event);
    expect(asked).toContain('call:end');
    if (how === 'logout') expect(asked.indexOf('call:end')).toBeLessThan(asked.indexOf('auth:logout'));
    expect(native.log.at(-1)).toEqual(['stop']);
  }
});

test('coming back to the server asks for a new connection with fresh servers', async () => {
  const LOGIN = { user: ANA, friends: [BIA], incoming: [], outgoing: [], iceServers: [{ urls: 'turn:um' }] };
  const api = createFakeApi({ 'auth:session': LOGIN, 'groups:list': { groups: [] } });
  const [{ platform, connections }] = createPlatforms('ana');
  const configs = [];
  const { RTCPeerConnection } = platform.rtc;
  platform.rtc.RTCPeerConnection = class extends RTCPeerConnection { constructor(c) { super(c); configs.push(c); } };
  const services = createServices({
    api, uploadFile: jest.fn(), native: createFakeNative(), prefs: createFakePrefs(), callPlatform: platform,
    askMicrophone: async () => true, notify: jest.fn(),
    store: { load: async () => 'guardado', save: async () => {}, clear: async () => {} },
  });
  await services.session.start();
  await services.calls.callFriend(BIA);
  api.push('call:accepted', { from: 'bia' });
  await settle();
  expect(configs).toEqual([{ iceServers: LOGIN.iceServers }]);
  const restart = jest.spyOn(connections[0], 'restartIce');
  api.connection.restored(LOGIN);
  expect(restart).toHaveBeenCalled();
  await services.session.logout();
});
