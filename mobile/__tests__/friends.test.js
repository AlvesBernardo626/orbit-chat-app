import { Alert } from 'react-native';
import { AddFriendScreen } from '../src/screens/AddFriendScreen';
import { FriendsScreen } from '../src/screens/FriendsScreen';
import { PersonScreen } from '../src/screens/PersonScreen';
import { createAccountStore } from '../src/state/accountStore';
import { tabBadges } from '../src/state/conversations';
import { createFakeApi } from './helpers/fakeApi';
import { ME, createFakeApp, person } from './helpers/app';
import { settle, show } from './helpers/screen';

const bia = person('bia');
const zeca = person('zeca', { friendshipId: 'f1' });
let screen;
let app;
let api;

/** The screens over the real account store and a made-up server. */
async function open(Screen, { params, replies = {}, ...login } = {}) {
  api = createFakeApi({ 'groups:list': { groups: login.groups || [] }, ...replies });
  const account = createAccountStore(api);
  await account.apply({ user: ME, friends: [], incoming: [], outgoing: [], ...login });
  app = createFakeApp({ account });
  screen = await show(app.screen(Screen, params));
}
afterEach(async () => { if (screen) await screen.close(); screen = null; jest.restoreAllMocks(); });

test.each([
  ['not_found', 'Não encontramos esse usuário. Confira o nome e o número.'],
  ['self', 'Você não pode adicionar a si mesmo.'],
  ['already_friends', 'Vocês já são amigos.'],
  ['already_pending', 'Já existe um pedido de amizade entre vocês.'],
  ['server_error', 'Não foi possível enviar o pedido.'],
])('adding explains %s', async (code, sentence) => {
  await open(AddFriendScreen, { replies: { 'friend:request': new Error(code) } });
  await screen.type('Nome e número', 'bia#1');
  await screen.press('Enviar pedido');
  expect(api.asked('friend:request')).toEqual([{ username: 'bia', tag: '0001' }]);
  expect(screen.text()).toContain(sentence);
  expect(screen.get('Nome e número').value).toBe('bia#1');
});

test('a request without the number is caught before asking the server', async () => {
  await open(AddFriendScreen);
  await screen.type('Nome e número', 'bia');
  await screen.press('Enviar pedido');
  expect(screen.text()).toContain('Use o formato usuario#0000');
  expect(api.asked('friend:request')).toEqual([]);
});

test('a request sent is confirmed, listed and can be cancelled', async () => {
  await open(AddFriendScreen, { replies: { 'friend:request': { target: { ...bia, friendshipId: 'f9' } } } });
  await screen.type('Nome e número', 'bia#0001');
  await screen.press('Enviar pedido');
  expect(screen.text()).toContain('Pedido enviado para bia#0001');
  expect(screen.get('Nome e número').value).toBe('');
  await screen.close();
  screen = await show(app.screen(FriendsScreen));
  expect(screen.text()).toContain('Pedido enviado, aguardando resposta');
  await screen.press('Cancelar pedido para bia');
  expect(api.asked('friend:remove')).toEqual([{ friendId: 'bia' }]);
  expect(screen.text()).not.toContain('bia');
});

test('the tabs count requests and conversations waiting', () => {
  const conversations = { a: { unread: 3 }, b: { unread: 1 }, c: { unread: 0 } };
  expect(tabBadges({ incoming: [zeca] }, conversations)).toEqual({ conversations: 2, friends: 1 });
  expect(tabBadges({ incoming: [] }, {})).toEqual({ conversations: undefined, friends: undefined });
});

test('requests received can be accepted or declined', async () => {
  await open(FriendsScreen, { incoming: [zeca, person('leo', { friendshipId: 'f2' })] });
  await screen.press('Aceitar zeca');
  await screen.press('Recusar leo');
  expect(api.asked('friend:respond')).toEqual([{ friendshipId: 'f1', accept: true }, { friendshipId: 'f2', accept: false }]);
  expect(screen.text()).not.toContain('zeca');
  expect(screen.text()).not.toContain('leo');
});

test('an answer that fails puts the request back', async () => {
  await open(FriendsScreen, { incoming: [zeca], replies: { 'friend:respond': new Error('server_error') } });
  await screen.press('Aceitar zeca');
  expect(screen.has('Aceitar zeca')).toBe(true);
  expect(screen.text()).toContain('Não foi possível responder ao pedido');
});

test('a request that no longer exists goes away', async () => {
  await open(FriendsScreen, {
    incoming: [zeca],
    replies: { 'friend:respond': new Error('not_found'), 'friends:list': { friends: [], incoming: [], outgoing: [] } },
  });
  await screen.press('Aceitar zeca');
  await settle();
  expect(screen.text()).not.toContain('zeca');
});

test('friends come online first, and presence changes the list without reloading', async () => {
  await open(FriendsScreen, { friends: [person('caio', { status: 'offline' }), bia] });
  expect(screen.text()).toMatch(/Online — 1.*bia.*Offline — 1.*caio/);
  await screen.act(() => api.push('presence:update', { userId: 'caio', status: 'dnd' }));
  expect(screen.text()).toMatch(/Online — 2.*bia.*caio.*Não perturbe/);
  expect(screen.text()).not.toContain('Offline');
});

test('someone without friends is told how to add', async () => {
  await open(FriendsScreen);
  expect(screen.text()).toContain('Você ainda não tem amigos aqui.');
  await screen.press('Adicionar amigo');
  expect(app.navigation.navigate).toHaveBeenCalledWith('AdicionarAmigo');
});

test('touching a friend opens their profile, and the button their conversation', async () => {
  await open(FriendsScreen, { friends: [bia] });
  await screen.press('bia');
  expect(app.navigation.navigate).toHaveBeenLastCalledWith('Pessoa', { id: 'bia' });
  await screen.press('Mensagem para bia');
  expect(app.navigation.navigate).toHaveBeenLastCalledWith('Chat', { key: 'dm:bia' });
});

test('removing a friend asks first', async () => {
  const ask = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open(PersonScreen, { friends: [person('bia', { statusMessage: 'jogando' })], params: { id: 'bia' } });
  expect(screen.text()).toContain('jogando');
  await screen.press('Remover amigo');
  expect(api.asked('friend:remove')).toEqual([]);
  const [, text, buttons] = ask.mock.calls[0];
  expect(text).toContain('bia');
  await screen.act(() => buttons.find((b) => b.style === 'destructive').onPress());
  expect(api.asked('friend:remove')).toEqual([{ friendId: 'bia' }]);
  expect(screen.has('Remover amigo')).toBe(false);
  expect(screen.has('Adicionar amigo')).toBe(true);
});

test('someone from a group can be added from their profile', async () => {
  const dora = person('dora', { tag: '0042' });
  await open(PersonScreen, {
    groups: [{ id: 'g1', name: 'turma', members: [ME, dora] }], params: { id: 'dora' },
    replies: { 'friend:request': { target: { ...dora, friendshipId: 'f3' } } },
  });
  await screen.press('Adicionar amigo');
  expect(api.asked('friend:request')).toEqual([{ username: 'dora', tag: '0042' }]);
  expect(screen.text()).toContain('Pedido de amizade enviado');
  expect(screen.has('Mensagem')).toBe(false);
});
