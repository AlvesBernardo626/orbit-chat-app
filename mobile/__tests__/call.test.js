import { Alert, AppState, PermissionsAndroid, Platform } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { CallBar } from '../src/components/CallBar';
import { askNotificationsOnce } from '../src/platform/permissions';
import { CallScreen } from '../src/screens/CallScreen';
import { ChatScreen } from '../src/screens/ChatScreen';
import { ConversationsScreen } from '../src/screens/ConversationsScreen';
import { NewGroupScreen } from '../src/screens/NewGroupScreen';
import { PersonScreen } from '../src/screens/PersonScreen';
import { createFakeApp, ME, person } from './helpers/app';
import { createFakePrefs } from './helpers/fakeCalls';
import { show } from './helpers/screen';

let screen;
let app;
const [bia, caio] = [person('bia'), person('caio')];
const group = { id: 'g1', name: 'turma', icon: null, members: [ME, bia, caio], activeCallMemberIds: [] };
const one = (user, extra) => ({ id: user.id, user, muted: false, sharing: false, ...extra });
const TALKING = { kind: 'direct', phase: 'connected', entity: bia, connectedAt: Date.now(), people: [one(ME), one(bia)] };
const SPEAKER = { id: '1', kind: 'speaker', name: 'SM-A546E' };
const EARPIECE = { id: '2', kind: 'earpiece', name: 'SM-A546E' };
const BUDS = { id: '3', kind: 'bluetooth', name: 'Buds da Ana' };

beforeEach(() => { AppState.currentState = 'active'; });
afterEach(async () => { if (screen) await screen.close(); screen = null; jest.restoreAllMocks(); useIsFocused.mockImplementation(() => true); jest.useRealTimers(); });

async function open(Screen, { params, ...options } = {}) {
  app = createFakeApp({ friends: [bia, caio], groups: [group], ...options });
  screen = await show(app.screen(Screen, params));
}
const openCall = (call) => open(CallScreen, { call: { ...TALKING, ...call } });

test('the phone button calls and opens the call screen', async () => {
  await open(ChatScreen, { params: { key: 'dm:bia' } });
  await screen.press('Ligar');
  expect(app.calls.callFriend).toHaveBeenCalledWith(bia);
  expect(app.navigation.navigate).toHaveBeenCalledWith('Chamada', undefined, { pop: true });
  await screen.close();

  await open(PersonScreen, { params: { id: 'bia' } });
  app.calls.callFriend.mockResolvedValue(false);
  await screen.press('Ligar');
  expect(app.calls.callFriend).toHaveBeenCalledWith(bia);
  expect(app.navigation.navigate).not.toHaveBeenCalled(); // it did not start
});

test('going back keeps the call and the bar brings it back', async () => {
  await openCall();
  await screen.press('Voltar');
  expect(app.navigation.goBack).toHaveBeenCalled();
  expect(app.calls.hangUp).not.toHaveBeenCalled();
  await screen.close();

  const onPress = jest.fn();
  screen = await show(app.wrap(<CallBar onPress={onPress} />));
  expect(screen.text()).toContain('bia');
  await screen.press('Voltar para a chamada com bia');
  expect(onPress).toHaveBeenCalled();
  await screen.act(() => app.callIs({ phase: 'idle', kind: null, entity: null, people: [] }));
  expect(screen.text()).toBe('');
  await screen.act(() => app.callIs({ ...TALKING, phase: 'ringing' }));
  expect(screen.text()).toBe(''); // the incoming call covers everything by itself
});

test('the call screen closes by itself when the call ends', async () => {
  await openCall({ phase: 'calling', connectedAt: null, people: [one(bia)] });
  expect(screen.text()).toContain('Chamando...');
  await screen.press('Sair da chamada');
  expect(app.calls.hangUp).toHaveBeenCalled();
  expect(app.navigation.dispatch).not.toHaveBeenCalled();
  await screen.act(() => app.callIs({ phase: 'idle', kind: null, entity: null, people: [] }));
  expect(app.navigation.dispatch).toHaveBeenCalledTimes(1);
});

test('shows the time of the call, or that a phone call has it on hold', async () => {
  await openCall({ connectedAt: Date.now() - 65_000 });
  expect(screen.text()).toMatch(/01:0[56]/);
  await screen.act(() => app.callIs({ held: true }));
  expect(screen.text()).toContain('Em espera por causa de outra ligação');
});

test('a group with a call going on offers to join it', async () => {
  await open(ChatScreen, { groups: [{ ...group, activeCallMemberIds: ['bia', 'caio'] }], params: { key: 'group:g1' } });
  expect(screen.text()).toContain('Entrar 2');
  await screen.press('Entrar na chamada, 2 pessoas');
  expect(app.calls.callGroup).toHaveBeenCalledWith(expect.objectContaining({ id: 'g1' }));
  expect(app.navigation.navigate).toHaveBeenCalledWith('Chamada', undefined, { pop: true });
  await screen.close();

  await open(ConversationsScreen, { groups: [{ ...group, activeCallMemberIds: ['bia'] }], call: { ...TALKING, entity: caio } });
  expect(screen.text().match(/Em chamada/g)).toHaveLength(2); // the group, and the person's own with caio
  expect(screen.has('turma, em chamada')).toBe(true);
});

test('each person shows if muted and speaking', async () => {
  jest.useFakeTimers();
  await openCall({ people: [one(ME), one(bia, { muted: true })] });
  expect(screen.has('bia, com o microfone desligado')).toBe(true);
  expect(screen.has('ana (você)')).toBe(true);
  app.calls.isSpeaking.mockImplementation((id) => id === 'ana');
  await screen.act(() => app.callIs({ people: [one(ME), one(bia)] }));
  await screen.act(() => jest.advanceTimersByTime(500));
  expect(screen.has('ana (você), falando')).toBe(true);
  expect(screen.has('bia')).toBe(true);
  app.calls.isSpeaking.mockReturnValue(false);
  await screen.act(() => jest.advanceTimersByTime(500));
  expect(screen.has('ana (você)')).toBe(true);
});

test('the buttons silence, stop hearing and only work once there is a call', async () => {
  await openCall();
  await screen.press('Silenciar microfone');
  await screen.press('Ensurdecer');
  expect(app.calls.toggleMic).toHaveBeenCalled();
  expect(app.calls.toggleDeafen).toHaveBeenCalled();
  await screen.act(() => app.callIs({ micMuted: true, deafened: true }));
  expect(screen.has('Ativar microfone')).toBe(true);
  expect(screen.has('Voltar a ouvir')).toBe(true);
  await screen.act(() => app.callIs({ phase: 'calling', micMuted: false, deafened: false }));
  expect(screen.get('Silenciar microfone').disabled).toBe(true);
});

test('without a headset the sound button goes between the speaker and the ear', async () => {
  await openCall({ routes: [EARPIECE, SPEAKER], route: '1' });
  await screen.press('Saída de som: viva-voz');
  expect(app.calls.setRoute).toHaveBeenLastCalledWith('2');
  await screen.act(() => app.callIs({ route: '2' }));
  await screen.press('Saída de som: ouvido');
  expect(app.calls.setRoute).toHaveBeenLastCalledWith('1');
});

test('with a headset the sound button lists where the sound can go', async () => {
  await openCall({ routes: [EARPIECE, SPEAKER, BUDS], route: '3' });
  await screen.press('Saída de som: Buds da Ana');
  expect(app.calls.setRoute).not.toHaveBeenCalled();
  for (const label of ['Ouvido', 'Viva-voz', 'Buds da Ana']) expect(screen.has(label)).toBe(true);
  expect(screen.get('Buds da Ana').accessibilityState).toEqual({ selected: true });
  await screen.press('Viva-voz');
  expect(app.calls.setRoute).toHaveBeenCalledWith('1');
});

test('the volume of a person goes from 0 to 200%', async () => {
  await openCall();
  app.calls.volumeOf.mockReturnValue(1.9);
  await screen.press('bia');
  expect(screen.text()).toContain('190%');
  await screen.press('Aumentar o volume');
  expect(app.calls.setVolume).toHaveBeenLastCalledWith('bia', 2);
  expect(screen.text()).toContain('200%');
  expect(screen.get('Aumentar o volume').disabled).toBe(true);
  for (let i = 0; i < 20; i++) await screen.press('Diminuir o volume');
  expect(app.calls.setVolume).toHaveBeenLastCalledWith('bia', 0);
  expect(screen.get('Diminuir o volume').disabled).toBe(true);
  expect(screen.get('ana (você)').disabled).toBe(true); // nobody hears themselves
});

test('adding people creates the group and moves the call there', async () => {
  await openCall();
  await screen.press('Adicionar pessoas');
  expect(app.navigation.navigate).toHaveBeenCalledWith('NovoGrupo', { fromCall: true });
  await screen.close();

  const made = { ...group, id: 'g2' };
  const prepare = async (moved) => {
    app = createFakeApp({ friends: [bia, caio], call: TALKING });
    app.account.createGroup = jest.fn(async () => made);
    app.calls.makeGroup.mockReturnValue(moved);
    screen = await show(app.screen(NewGroupScreen, { fromCall: true }));
    expect(screen.get('Escolher bia').accessibilityState.checked).toBe(true);
    expect(screen.get('Criar grupo').disabled).toBe(true); // just the two of them is the call they have
    await screen.press('Escolher caio');
    await screen.press('Criar grupo');
    expect(app.account.createGroup).toHaveBeenCalledWith({ name: '', memberIds: ['bia', 'caio'] });
    expect(app.calls.makeGroup).toHaveBeenCalledWith(made);
  };
  await prepare(true);
  expect(app.navigation.popTo).toHaveBeenCalledWith('Chamada');
  await screen.close();
  await prepare(false); // the call ended meanwhile
  expect(app.navigation.replace).toHaveBeenCalledWith('Chat', { key: 'group:g2' });
});

test('the call screen goes on under the one that chooses people', async () => {
  jest.useFakeTimers();
  await openCall();
  app.calls.isSpeaking.mockReturnValue(true);
  useIsFocused.mockImplementation(() => false);
  await screen.act(() => app.callIs({ micMuted: true }));
  await screen.act(() => jest.advanceTimersByTime(500));
  expect(screen.has('bia')).toBe(true);
  expect(app.calls.isSpeaking).not.toHaveBeenCalled(); // nobody would see it
  useIsFocused.mockImplementation(() => true);
  await screen.act(() => app.callIs({ micMuted: false }));
  await screen.act(() => jest.advanceTimersByTime(500));
  expect(screen.has('bia, falando')).toBe(true);
});

test('in a group there is nobody to add from the call, and being alone is said', async () => {
  await open(CallScreen, { call: { ...TALKING, kind: 'group', entity: group, people: [one(ME)] } });
  expect(screen.text()).toContain('turma');
  expect(screen.text()).toContain('Esperando o pessoal');
  expect(screen.has('Adicionar pessoas')).toBe(false);
});

test('the reason for notifications is shown once, and refusing blocks nothing', async () => {
  const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36);
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  const request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('denied');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((title, text, buttons) => buttons[1].onPress());
  const prefs = createFakePrefs();
  await askNotificationsOnce(prefs);
  await askNotificationsOnce(prefs);
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert.mock.calls[0][1]).toBe('O Orbit mostra a chamada em andamento nas notificações, com botões para silenciar e sair.');
  expect(request).toHaveBeenCalledWith('android.permission.POST_NOTIFICATIONS');

  version.mockReturnValue(30); // older versions do not ask
  await askNotificationsOnce(createFakePrefs());
  expect(alert).toHaveBeenCalledTimes(1);
});

test('someone sharing a screen is announced without breaking the call', async () => {
  await openCall({ people: [one(ME), one(bia, { sharing: true })] });
  expect(screen.text()).toContain('bia está transmitindo a tela');
});
