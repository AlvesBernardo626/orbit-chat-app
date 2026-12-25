import { Alert, Linking, PermissionsAndroid } from 'react-native';
import { askPermission } from '../src/platform/permissions';

const ASK = { permission: 'android.permission.RECORD_AUDIO', title: 'Microfone', text: 'Para falar na chamada.' };
let shown;
let check;
let request;

beforeEach(() => {
  jest.clearAllMocks();
  shown = [];
  check = jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(false);
  request = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('granted');
  jest.spyOn(Alert, 'alert').mockImplementation((title, text, buttons) => { shown.push({ title, text, buttons }); });
  jest.spyOn(Linking, 'openSettings').mockResolvedValue();
});
afterEach(() => jest.restoreAllMocks());

const settle = () => new Promise((resolve) => { setImmediate(resolve); });
async function press(label) {
  await settle();
  shown.at(-1).buttons.find((b) => b.text === label).onPress();
  await settle();
}

test('explains before asking and offers the settings when Android no longer asks', async () => {
  const first = askPermission(ASK);
  await settle();
  expect(shown).toEqual([expect.objectContaining({ title: 'Microfone', text: 'Para falar na chamada.' })]);
  expect(request).not.toHaveBeenCalled();
  await press('Continuar');
  expect(await first).toBe(true);

  request.mockResolvedValue('never_ask_again');
  const second = askPermission(ASK);
  await press('Continuar');
  await press('Abrir configurações');
  expect(Linking.openSettings).toHaveBeenCalled();
  expect(await second).toBe(false);
});

test('an allowed permission asks nothing; giving up or refusing is a no', async () => {
  check.mockResolvedValueOnce(true);
  expect(await askPermission(ASK)).toBe(true);
  expect(shown).toEqual([]);

  const givenUp = askPermission(ASK);
  await press('Agora não');
  expect(await givenUp).toBe(false);
  expect(request).not.toHaveBeenCalled();

  request.mockResolvedValue('denied');
  const refused = askPermission(ASK);
  await press('Continuar');
  expect(await refused).toBe(false);
  expect(Linking.openSettings).not.toHaveBeenCalled();
});
