import { AccessibilityInfo, AppState, StyleSheet } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { CallScreen } from '../src/screens/CallScreen';
import { WatchScreen } from '../src/screens/WatchScreen';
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

describe('watching in full', () => {
  const sharing = (...users) => ({ people: [one(ME), ...users.map((u) => one(u, { sharing: true }))], screens: users.map(seen) });
  const image = () => screen.root.findByType('RTCView');
  const arrives = (width, height) => screen.act(() => image().props.onDimensionsChange({ nativeEvent: { width, height } }));
  const options = () => Object.assign({}, ...app.navigation.setOptions.mock.calls.map(([o]) => o));
  const wait = (ms) => screen.act(() => jest.advanceTimersByTime(ms));
  const surface = () => screen.root.find((node) => typeof node.type === 'string' && node.props.onResponderGrant && node.props.onLayout);
  const touch = (kind, ...touches) => screen.act(() => surface().props[kind]({ nativeEvent: { touches: touches.map(([pageX, pageY]) => ({ pageX, pageY })) } }));
  async function tap(at = [400, 200]) {
    await touch('onResponderGrant', at);
    await touch('onResponderRelease');
  }
  const scale = () => {
    const { transform } = StyleSheet.flatten(screen.root.findByProps({ testID: 'zoom' }).props.style);
    return transform.find((t) => 'scale' in t).scale;
  };

  let reader;
  beforeEach(() => {
    jest.useFakeTimers();
    reader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  });
  afterEach(async () => { if (screen) await screen.close(); screen = null; jest.restoreAllMocks(); jest.useRealTimers(); });

  async function watch(call, id = 'bia') {
    app = createFakeApp({ friends: others, call: { ...TALKING, ...call } });
    screen = await show(app.screen(WatchScreen, { id }));
    await screen.act(() => surface().props.onLayout({ nativeEvent: { layout: { width: 800, height: 400 } } }));
  }

  test('turns the way the shared screen is, and follows it', async () => {
    await watch(sharing(bia));
    expect(image().props.streamURL).toBe('tela-de-bia');
    await arrives(1920, 1080);
    expect(options().orientation).toBe('landscape');
    await arrives(720, 1560);
    expect(options().orientation).toBe('portrait');
    await arrives(1560, 720);
    expect(options().orientation).toBe('landscape');
  });

  test('the controls go away three seconds after the last touch', async () => {
    await watch(sharing(bia));
    expect(screen.has('Voltar')).toBe(true);
    await wait(3100);
    expect(screen.has('Voltar')).toBe(false);
    await tap();
    await wait(2000);
    expect(screen.has('Voltar')).toBe(true);
    await touch('onResponderGrant', [10, 10]);
    await touch('onResponderMove', [200, 10]);
    await touch('onResponderRelease');
    await wait(2000);
    expect(screen.has('Voltar')).toBe(true);
    await wait(1100);
    expect(screen.has('Voltar')).toBe(false);
    await tap();
    await wait(500);
    await tap();
    expect(screen.has('Voltar')).toBe(false);
  });

  test('with a screen reader the controls stay', async () => {
    reader.mockResolvedValue(true);
    await watch(sharing(bia));
    await wait(10_000);
    expect(screen.has('Voltar')).toBe(true);
  });

  test('two fingers zoom, one drags, and two taps go back and forth', async () => {
    await watch(sharing(bia));
    await touch('onResponderGrant', [350, 200]);
    await touch('onResponderMove', [350, 200], [450, 200]);
    await touch('onResponderMove', [300, 200], [500, 200]);
    await touch('onResponderRelease');
    expect(scale()).toBe(2);
    await wait(500);
    await tap();
    await wait(100);
    await tap();
    expect(scale()).toBe(1);
    await wait(500);
    await tap();
    await wait(100);
    await tap();
    expect(scale()).toBe(2);
  });

  test('several shared screens can be switched by name', async () => {
    await watch(sharing(bia, caio));
    await screen.press('Ver a tela de caio');
    expect(image().props.streamURL).toBe('tela-de-caio');
    expect(screen.get('Ver a tela de caio').accessibilityState).toEqual({ selected: true });
  });

  test('when the one being watched ends it goes to another, or closes', async () => {
    await watch(sharing(bia, caio));
    await screen.act(() => app.callIs(sharing(caio)));
    expect(image().props.streamURL).toBe('tela-de-caio');
    await screen.act(() => app.callIs(sharing(caio, bia))); // bia again: stays where it is
    expect(image().props.streamURL).toBe('tela-de-caio');
    expect(app.navigation.dispatch).not.toHaveBeenCalled();
    await screen.act(() => app.callIs(sharing()));
    expect(app.navigation.dispatch).toHaveBeenCalledTimes(1);
  });

  test('the phone stays lit while watching', async () => {
    await watch(sharing(bia));
    expect(app.calls.keepScreenOn.mock.calls).toEqual([[true]]);
    await screen.close();
    screen = null;
    expect(app.calls.keepScreenOn.mock.calls).toEqual([[true], [false]]);
  });

  test('the volume is of the screen, not of the voice, and keeps the controls', async () => {
    await watch(sharing(bia));
    await screen.press('Volume da tela de bia');
    await wait(5000);
    await screen.press('Aumentar o volume');
    expect(app.calls.setScreenVolume).toHaveBeenCalledWith('bia', 1.1);
    expect(app.calls.setVolume).not.toHaveBeenCalled();
    expect(screen.has('Voltar')).toBe(true);
  });
});
