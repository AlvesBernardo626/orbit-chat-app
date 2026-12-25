import { AppState, Linking } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { ChatScreen } from '../src/screens/ChatScreen';
import { createFakeApp, message, person } from './helpers/app';
import { show } from './helpers/screen';

let screen;
let app;
let setAppState;
const bia = person('bia');
const dm = (messages, extra) => ({ key: 'dm:bia', type: 'dm', id: 'bia', messages, ...extra });
const group = { id: 'g1', name: 'turma', icon: null, members: [person('ana'), bia, person('caio')], activeCallMemberIds: [] };

beforeEach(() => {
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
    setAppState = (state) => screen.act(() => { AppState.currentState = state; handler(state); });
    return { remove: () => {} };
  });
});
afterEach(async () => { await screen.close(); jest.restoreAllMocks(); });

async function open(key, options) {
  app = createFakeApp({ friends: [bia], groups: [group], ...options });
  screen = await show(app.screen(ChatScreen, { key }));
}
const openDm = (messages) => open('dm:bia', { conversations: [dm(messages)] });

test('shows the messages with who wrote and the day', async () => {
  await openDm([message('bia', 'oi'), message('ana', 'tudo bem?', { editedAt: 1 })]);
  expect(screen.text()).toContain('Hoje');
  expect(screen.text()).toContain('oi');
  expect(screen.text()).toContain('tudo bem? (editada)');
  expect(app.chat.open).toHaveBeenCalledWith('dm:bia');
});

test('a history that does not load says so and can be tried again', async () => {
  app = createFakeApp({ friends: [bia], conversations: [dm(null)] });
  app.chat.open = jest.fn(async () => { throw new Error('server_error'); });
  screen = await show(app.screen(ChatScreen, { key: 'dm:bia' }));
  expect(screen.text()).toContain('Não foi possível carregar as mensagens.');
  await screen.press('Tentar de novo');
  expect(app.chat.open).toHaveBeenCalledTimes(2);
});

test("holding my message offers reply, edit and copy; someone else's has no edit", async () => {
  await openDm([message('bia', 'dela'), message('ana', 'minha')]);
  await screen.hold('ana: minha');
  for (const action of ['Responder', 'Editar', 'Copiar']) expect(screen.has(action)).toBe(true);
  await screen.press('Copiar');
  expect(Clipboard.setString).toHaveBeenCalledWith('minha');
  expect(screen.has('Copiar')).toBe(false);
  await screen.hold('bia: dela');
  expect(screen.has('Responder')).toBe(true);
  expect(screen.has('Editar')).toBe(false);
});

test('sending clears the field at once and shows the message on its way', async () => {
  let arrive;
  await openDm([]);
  app.chat.send.mockImplementation(() => new Promise((resolve) => { arrive = resolve; }));
  await screen.type('Mensagem', '  oi  ');
  await screen.press('Enviar');
  expect(app.chat.send).toHaveBeenCalledWith('dm:bia', { text: 'oi', replyToId: null, attachmentIds: [], mentions: [], mentionAll: false });
  expect(screen.get('Mensagem').value).toBe('');
  expect(screen.text()).toContain('oi');
  expect(screen.text()).toContain('Enviando...');
  await screen.act(() => arrive({}));
  expect(screen.text()).not.toContain('Enviando...');
});

test('a failed send gives the text back and says why', async () => {
  await openDm([]);
  app.chat.send.mockRejectedValue(new Error('not_friends'));
  await screen.type('Mensagem', 'oi');
  await screen.press('Enviar');
  expect(screen.get('Mensagem').value).toBe('oi');
  expect(screen.text()).toContain('Vocês não são mais amigos');
});

test('an empty message cannot be sent', async () => {
  await openDm([]);
  await screen.type('Mensagem', '   ');
  expect(screen.get('Enviar').disabled).toBe(true);
});

test('replying shows who and what, and can be cancelled', async () => {
  const original = message('bia', 'bora jogar?');
  await openDm([original]);
  await screen.hold('bia: bora jogar?');
  await screen.press('Responder');
  expect(screen.text()).toContain('Respondendo a bia');
  await screen.press('Cancelar resposta');
  expect(screen.text()).not.toContain('Respondendo');
  await screen.hold('bia: bora jogar?');
  await screen.press('Responder');
  await screen.type('Mensagem', 'bora');
  await screen.press('Enviar');
  expect(app.chat.send.mock.calls[0][1].replyToId).toBe(original.id);
  expect(screen.text()).not.toContain('Respondendo');
});

test('a reply shows the original it answers', async () => {
  await openDm([message('ana', 'bora', { replyTo: { id: 'x', from: 'bia', text: 'jogar?', attachmentCount: 0 } })]);
  expect(screen.text()).toContain('jogar?');
});

test('editing keeps the draft aside, and an empty edit is refused', async () => {
  const mine = message('ana', 'minha');
  await openDm([mine]);
  await screen.type('Mensagem', 'rascunho');
  await screen.hold('ana: minha');
  await screen.press('Editar');
  expect(screen.get('Mensagem').value).toBe('minha');
  await screen.type('Mensagem', '  ');
  await screen.press('Salvar');
  expect(app.chat.edit).not.toHaveBeenCalled();
  expect(screen.text()).toContain('A mensagem não pode ficar vazia');
  await screen.type('Mensagem', 'nossa @bia');
  await screen.press('Salvar');
  expect(app.chat.edit).toHaveBeenCalledWith(mine.id, { text: 'nossa @bia', mentions: ['bia'], mentionAll: false });
  expect(screen.get('Mensagem').value).toBe('rascunho');
});

test('typing @ suggests the people of the conversation, and @todos in groups', async () => {
  await open('group:g1', { conversations: [{ key: 'group:g1', type: 'group', id: 'g1', messages: [] }] });
  await screen.type('Mensagem', 'oi @');
  for (const label of ['Mencionar todos', 'Mencionar bia', 'Mencionar caio']) expect(screen.has(label)).toBe(true);
  expect(screen.has('Mencionar ana')).toBe(false);
  await screen.type('Mensagem', 'oi @ca');
  await screen.press('Mencionar caio');
  expect(screen.get('Mensagem').value).toBe('oi @caio ');
  expect(screen.has('Mencionar caio')).toBe(false);
  await screen.press('Enviar');
  expect(app.chat.send.mock.calls[0][1].mentions).toEqual(['caio']);
});

test('links open outside the app and only http or https', async () => {
  const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await openDm([message('bia', 'veja https://a.com/x e intent://b e file:///c')]);
  await screen.press('Abrir https://a.com/x');
  expect(opened).toHaveBeenCalledWith('https://a.com/x');
  expect(screen.has('Abrir intent://b')).toBe(false);
  expect(screen.has('Abrir file:///c')).toBe(false);
});

test('the conversation is only in view while the app is in front', async () => {
  await openDm([message('bia', 'oi')]);
  expect(app.chat.setViewing).toHaveBeenLastCalledWith('dm:bia');
  await setAppState('background');
  expect(app.chat.setViewing).toHaveBeenLastCalledWith(null);
  await setAppState('active');
  expect(app.chat.setViewing).toHaveBeenLastCalledWith('dm:bia');
});

test('losing the connection shows it and keeps the messages on screen', async () => {
  await openDm([message('bia', 'oi')]);
  await screen.act(() => app.loseConnection());
  expect(screen.text()).toContain('Reconectando...');
  expect(screen.text()).toContain('oi');
});

test('the draft is still there after leaving and coming back', async () => {
  await openDm([]);
  await screen.type('Mensagem', 'rascunho');
  await screen.close();
  screen = await show(app.screen(ChatScreen, { key: 'dm:bia' }));
  expect(screen.get('Mensagem').value).toBe('rascunho');
});

test('a failed edit gives back what was written, and the draft survives', async () => {
  await openDm([message('ana', 'minha')]);
  app.chat.edit.mockRejectedValue(new Error('server_error'));
  await screen.type('Mensagem', 'rascunho');
  await screen.hold('ana: minha');
  await screen.press('Editar');
  await screen.type('Mensagem', 'nossa');
  await screen.press('Salvar');
  expect(screen.text()).toContain('Não foi possível editar a mensagem');
  expect(screen.get('Mensagem').value).toBe('nossa');
  await screen.press('Cancelar edição');
  expect(screen.get('Mensagem').value).toBe('rascunho');
});

test('a failed send does not erase what was written since', async () => {
  let refuse;
  await openDm([]);
  app.chat.send.mockImplementation(() => new Promise((_resolve, reject) => { refuse = reject; }));
  await screen.type('Mensagem', 'primeira');
  await screen.press('Enviar');
  await screen.type('Mensagem', 'segunda');
  await screen.act(() => refuse(new Error('server_error')));
  expect(screen.get('Mensagem').value).toBe('primeira\nsegunda');
});

test('a conversation that no longer exists says so', async () => {
  await open('dm:zeca', {});
  expect(screen.text()).toContain('Esta conversa não está mais disponível.');
  expect(screen.has('Mensagem')).toBe(false);
});
