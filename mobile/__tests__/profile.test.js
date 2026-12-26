import { Alert } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import NativeOrbitImages from '../specs/NativeOrbitImages';
import { ColorScreen } from '../src/screens/ColorScreen';
import { EditProfileScreen } from '../src/screens/EditProfileScreen';
import { NewCodeScreen } from '../src/screens/NewCodeScreen';
import { YouScreen } from '../src/screens/YouScreen';
import { createAccountStore } from '../src/state/accountStore';
import { createServices } from '../src/state/createServices';
import { createFakeApi } from './helpers/fakeApi';
import { createFakeAlerts, createFakeAppState } from './helpers/fakeAlerts';
import { createFakeUpdates } from './helpers/fakeUpdates';
import { createFakeNative, createFakePrefs } from './helpers/fakeCalls';
import { createFakeApp, message, person } from './helpers/app';
import { settle, show } from './helpers/screen';

const ME = person('ana', { tag: '0007', statusMessage: 'oi', profileColor: null });
let screen;
let app;
let api;

async function open(Screen, replies = {}) {
  api = createFakeApi({ 'groups:list': { groups: [] }, 'profile:update': (patch) => ({ user: { ...ME, ...patch } }), ...replies });
  const account = createAccountStore(api);
  await account.apply({ user: ME, friends: [], incoming: [], outgoing: [] });
  app = createFakeApp({ account });
  screen = await show(app.screen(Screen));
}
afterEach(async () => { if (screen) await screen.close(); screen = null; jest.restoreAllMocks(); });

test('changing the status updates at once and goes back if the server refuses', async () => {
  let answer;
  await open(YouScreen, { 'status:update': () => new Promise((resolve) => { answer = resolve; }) });
  const chosen = (label) => screen.get(label).accessibilityState.selected;
  expect(chosen('Disponível')).toBe(true);
  await screen.press('Não perturbe');
  expect(chosen('Não perturbe')).toBe(true);
  expect(api.asked('status:update')).toEqual([{ status: 'dnd' }]);
  await screen.act(() => answer(new Error('server_error')));
  expect(chosen('Disponível')).toBe(true);
  expect(screen.text()).toContain('Não foi possível atualizar o status');
});

test('name, number and message are saved together', async () => {
  await open(EditProfileScreen);
  expect(screen.get('Salvar').disabled).toBe(true);
  await screen.type('Nome de usuário', ' aninha ');
  await screen.type('Número', '42');
  await screen.type('Mensagem de status', 'jogando');
  await screen.press('Salvar');
  expect(api.asked('profile:update')).toEqual([{ username: 'aninha', tag: '42', statusMessage: 'jogando' }]);
  expect(app.account.get().me.username).toBe('aninha');
  expect(app.navigation.goBack).toHaveBeenCalled();
});

test.each([
  ['username_taken', 'Esse nome de usuário já está em uso por outra pessoa.'],
  ['invalid_tag', 'O número deve ter de 1 a 4 algarismos.'],
  ['server_error', 'Não foi possível salvar o perfil'],
])('a profile refused with %s says why and keeps what was written', async (code, sentence) => {
  await open(EditProfileScreen, { 'profile:update': new Error(code) });
  await screen.type('Nome de usuário', 'bia');
  await screen.press('Salvar');
  expect(screen.text()).toContain(sentence);
  expect(screen.get('Nome de usuário').value).toBe('bia');
  expect(app.navigation.goBack).not.toHaveBeenCalled();
});

test('a name or number that cannot work is not sent', async () => {
  await open(EditProfileScreen);
  await screen.type('Nome de usuário', ' ');
  expect(screen.get('Salvar').disabled).toBe(true);
  await screen.type('Nome de usuário', 'ana');
  await screen.type('Número', '1a');
  await screen.press('Salvar');
  expect(screen.text()).toContain('O número deve ter de 1 a 4 algarismos.');
  expect(api.asked('profile:update')).toEqual([]);
});

test('a new photo is cut to size and saved', async () => {
  await open(YouScreen);
  launchImageLibrary.mockResolvedValue({ assets: [{ uri: 'file:///cache/a.jpg' }] });
  await screen.press('Trocar capa');
  expect(NativeOrbitImages.toDataUrl).toHaveBeenLastCalledWith('file:///cache/a.jpg', 960, 360, 7 * 1024 * 1024);
  await screen.press('Trocar foto');
  expect(NativeOrbitImages.toDataUrl).toHaveBeenLastCalledWith('file:///cache/a.jpg', 256, 256, 7 * 1024 * 1024);
  const image = { type: 'image', dataUrl: 'data:image/jpeg;base64,QUJD' };
  expect(api.asked('profile:update')).toEqual([{ banner: image }, { avatar: image }]);
  expect(screen.text()).toContain('Foto atualizada');
});

test('a GIF over 7 MB is refused with the reason', async () => {
  await open(YouScreen);
  launchImageLibrary.mockResolvedValue({ assets: [{ uri: 'file:///cache/a.gif' }] });
  NativeOrbitImages.toDataUrl.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'too_large' }));
  await screen.press('Trocar foto');
  expect(screen.text()).toContain('Imagem animada muito grande (máx. 7 MB)');
  expect(api.asked('profile:update')).toEqual([]);
});

test('the color is one of 12 tones, a #rrggbb code or none', async () => {
  await open(ColorScreen);
  const tones = screen.root.findAll((node) => (
    typeof node.type !== 'string' && node.props?.accessibilityRole === 'radio' && node.props.onPress
  ), { deep: false });
  expect(tones).toHaveLength(12);
  await screen.act(() => tones[2].props.onPress());
  await screen.press('Salvar');
  expect(api.asked('profile:update')[0].profileColor).toMatch(/^#[0-9a-f]{6}$/);

  await screen.type('Código da cor', 'zzz');
  expect(screen.get('Salvar').disabled).toBe(true);
  expect(screen.text()).toContain('Use um código como #7c3aed');
  await screen.type('Código da cor', '0E7C86');
  await screen.press('Salvar');
  expect(api.asked('profile:update')[1]).toEqual({ profileColor: '#0e7c86' });
  await screen.press('Sem cor');
  await screen.press('Salvar');
  expect(api.asked('profile:update')[2]).toEqual({ profileColor: null });
});

test('a new recovery code asks for the password', async () => {
  await open(NewCodeScreen);
  app.session.createRecoveryCode.mockRejectedValueOnce(new Error('invalid_credentials'));
  expect(screen.get('Gerar código').disabled).toBe(true);
  await screen.type('Sua senha atual', 'errada');
  await screen.press('Gerar código');
  expect(app.session.createRecoveryCode).toHaveBeenCalledWith('errada');
  expect(screen.text()).toContain('Senha incorreta.');
});

test('signing out asks first', async () => {
  const ask = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open(YouScreen);
  await screen.press('Sair da conta');
  expect(app.session.logout).not.toHaveBeenCalled();
  await screen.act(() => ask.mock.calls[0][2].find((b) => b.style === 'destructive').onPress());
  expect(app.session.logout).toHaveBeenCalled();
});

test('signing out clears conversations, friends and drafts', async () => {
  const server = createFakeApi({
    'auth:login': { user: ME, token: 't', friends: [person('bia')], incoming: [], outgoing: [] },
    'groups:list': { groups: [] },
    'conversations:list': { conversations: [{ type: 'dm', id: 'bia', lastMessage: message('bia', 'oi'), unread: 1, mentioned: false }] },
  });
  const store = { load: async () => null, save: async () => {}, clear: async () => {} };
  const { session, account, chat, composer } = createServices({
    nativeUpdates: createFakeUpdates(), nativeAlerts: createFakeAlerts(), appState: createFakeAppState(),
    api: server, store, uploadFile: jest.fn(), native: createFakeNative(), prefs: createFakePrefs(),
  });
  await session.start();
  await session.login({ username: 'ana', password: 'x' });
  await settle();
  composer.write('dm:bia', 'rascunho');
  expect(account.get().friends).toHaveLength(1);
  expect(chat.get().conversations['dm:bia'].unread).toBe(1);

  await session.logout();
  expect(account.get()).toEqual({ me: null, friends: [], incoming: [], outgoing: [], groups: [] });
  expect(chat.get().conversations).toEqual({});
  expect(composer.of('dm:bia').text).toBe('');
});
