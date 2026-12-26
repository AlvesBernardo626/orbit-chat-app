import { AppState, Platform } from 'react-native';
import { AlertsScreen } from '../src/screens/AlertsScreen';
import { YouScreen } from '../src/screens/YouScreen';
import { createFakeApp } from './helpers/app';
import { show } from './helpers/screen';

let screen;
let appIs; // tells the app it is 'active' or in the 'background'
beforeEach(() => {
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, handler) => { appIs = handler; return { remove() {} }; });
});
afterEach(async () => { await screen.close(); jest.restoreAllMocks(); });

async function open(Screen, missing) {
  const app = createFakeApp({ missing });
  screen = await show(app.screen(Screen));
  return app;
}

test('each thing missing says why it matters and opens its setting', async () => {
  const names = ['notifications', 'calls', 'messages', 'fullScreen', 'battery'];
  const { alerts } = await open(AlertsScreen, names);
  const buttons = ['Permitir notificações', 'Ligar o aviso de chamadas', 'Ligar o aviso de mensagens', 'Permitir tela cheia', 'Permitir em segundo plano'];
  for (const button of buttons) await screen.press(button);
  expect(alerts.openSetting.mock.calls.map(([name]) => name)).toEqual(names);
  expect(screen.text()).not.toContain('Tudo certo');
});

test('nothing missing says so', async () => {
  await open(AlertsScreen, []);
  expect(screen.text()).toContain('Tudo certo para receber chamadas');
});

test('coming back from the settings looks again', async () => {
  const { alerts } = await open(AlertsScreen, ['battery']);
  alerts.getMissing.mockResolvedValue([]);
  await screen.act(() => appIs('background'));
  await screen.act(() => appIs('active'));
  expect(screen.has('Permitir em segundo plano')).toBe(false);
  expect(screen.text()).toContain('Tudo certo para receber chamadas');
});

test('a phone without Google Play only rings with the app open', async () => {
  await open(AlertsScreen, ['google', 'battery']);
  expect(screen.text()).toContain('só recebe chamadas com o Orbit aberto');
  expect(screen.has('Permitir em segundo plano')).toBe(false); // would change nothing
  expect(screen.text()).not.toContain('Tudo certo');
});

test('some makers close apps by themselves, and the battery item says what to do', async () => {
  const { constants } = Platform;
  const on = async (Manufacturer) => {
    jest.spyOn(Platform, 'constants', 'get').mockReturnValue({ ...constants, Manufacturer });
    await open(AlertsScreen, ['battery']);
    const text = screen.text();
    await screen.close();
    return text;
  };
  expect(await on('samsung')).toContain('Apps que nunca são suspensos');
  expect(await on('Xiaomi')).toContain('Início automático');
  expect(await on('Google')).not.toMatch(/suspensos|Início automático/);
  await open(AlertsScreen, []);
});

test('"Você" leads there and shows when something is missing', async () => {
  const { navigation } = await open(YouScreen, ['fullScreen']);
  await screen.press('Receber chamadas, falta permitir algo');
  expect(navigation.navigate).toHaveBeenCalledWith('ReceberChamadas');
  await screen.close();
  await open(YouScreen, []);
  expect(screen.has('Receber chamadas')).toBe(true);
});

test('do not disturb says what it really does', async () => {
  await open(YouScreen, []);
  expect(screen.get('Não perturbe').accessibilityHint).toBe('Sem avisos de mensagem. Chamadas ainda tocam');
});
