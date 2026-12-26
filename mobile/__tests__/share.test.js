import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { CallScreen } from '../src/screens/CallScreen';
import { createFakeApp, ME, person } from './helpers/app';
import { settle, show } from './helpers/screen';

let screen;
let app;
const others = ['bia', 'caio', 'davi', 'zeca', 'lia'].map((id) => person(id));
const [bia, caio] = others;
const one = (user, extra) => ({ id: user.id, user, muted: false, sharing: false, ...extra });
const seen = (user) => ({ id: user.id, user, url: `tela-de-${user.id}` });
const TALKING = { kind: 'group', phase: 'connected', entity: { id: 'g1', name: 'turma' }, connectedAt: Date.now(), people: [one(ME), one(bia)] };

beforeEach(() => { AppState.currentState = 'active'; });
afterEach(async () => { if (screen) await screen.close(); screen = null; useIsFocused.mockImplementation(() => true); });

async function open(call, options) {
  app = createFakeApp({ friends: others, call: { ...TALKING, ...call } });
  if (options) app.calls.shareOptions.mockResolvedValue(options);
  screen = await show(app.screen(CallScreen));
}

test('sharing starts by choosing the quality, with the usual one marked', async () => {
  await open({}, { quality: 'sharp', mobileData: false });
  await screen.press('Transmitir a tela');
  await settle();
  const marked = ['Jogos e vídeos', 'Texto nítido', 'Internet lenta'].map((label) => screen.get(label).accessibilityState.selected);
  expect(marked).toEqual([false, true, false]);
  expect(screen.text()).not.toContain('dados móveis');
  expect(app.calls.shareScreen).not.toHaveBeenCalled();
  await screen.press('Jogos e vídeos');
  expect(app.calls.shareScreen).toHaveBeenCalledWith('smooth');
});

test('on mobile data it says what sharing costs', async () => {
  await open({}, { quality: 'light', mobileData: true });
  await screen.press('Transmitir a tela');
  await settle();
  expect(screen.text()).toContain('Você está nos dados móveis. Transmitir gasta cerca de 6 MB por minuto para cada pessoa que assiste.');
  expect(screen.get('Internet lenta').accessibilityState.selected).toBe(true);
});

test('past four viewers it warns that the image gets worse', async () => {
  const warning = 'Com mais de 4 pessoas assistindo, a imagem perde qualidade.';
  await open({ people: [ME, ...others.slice(0, 4)].map((p) => one(p)) });
  await screen.press('Transmitir a tela');
  await settle();
  expect(screen.text()).not.toContain(warning);
  await screen.act(() => app.callIs({ people: [ME, ...others].map((p) => one(p)) }));
  expect(screen.text()).toContain(warning);
});

test('the screen can only be shared once the call connects', async () => {
  await open({ phase: 'calling', connectedAt: null, people: [one(bia)] });
  expect(screen.get('Transmitir a tela').disabled).toBe(true);
});

test('while sharing, the button stops it and the own screen is not shown', async () => {
  await open({ sharing: true, people: [one(ME, { sharing: true }), one(bia)] });
  expect(screen.text()).toContain('Você está transmitindo a tela');
  expect(screen.root.findAllByType('RTCView')).toHaveLength(0);
  await screen.press('Parar de transmitir');
  expect(app.calls.stopSharing).toHaveBeenCalled();
  expect(app.calls.shareOptions).not.toHaveBeenCalled();
});

test('a share Android ended is explained until read', async () => {
  await open({ shareCut: true });
  expect(screen.text()).toContain('O Android encerrou a transmissão da sua tela. A chamada continua.');
  await screen.press('Entendi');
  expect(app.calls.dismissShareCut).toHaveBeenCalled();
});

test('each shared screen appears in the call and opens in full', async () => {
  await open({ people: [one(ME), one(bia, { sharing: true }), one(caio, { sharing: true })], screens: [seen(caio), seen(bia)] });
  expect(screen.root.findAllByType('RTCView').map((view) => view.props.streamURL)).toEqual(['tela-de-caio', 'tela-de-bia']);
  expect(screen.root.findAllByType('RTCView')[0].props.objectFit).toBe('contain');
  expect(screen.text()).toContain('Tela de caio');
  await screen.press('Ver a tela de bia inteira');
  expect(app.navigation.navigate).toHaveBeenCalledWith('Tela', { id: 'bia' });
});

test('until the image arrives it says who is sharing', async () => {
  await open({ people: [one(ME), one(bia, { sharing: true })], screens: [] });
  expect(screen.text()).toContain('bia está transmitindo a tela');
  await screen.act(() => app.callIs({ screens: [seen(bia)] }));
  expect(screen.text()).not.toContain('bia está transmitindo a tela');
});
