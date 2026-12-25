import { Alert } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { ChatScreen } from '../src/screens/ChatScreen';
import { GroupScreen } from '../src/screens/GroupScreen';
import { NewGroupScreen } from '../src/screens/NewGroupScreen';
import { createAccountStore } from '../src/state/accountStore';
import { createFakeApi } from './helpers/fakeApi';
import { ME, createFakeApp, person } from './helpers/app';
import { show } from './helpers/screen';

const people = (n, from = 0) => Array.from({ length: n }, (_, i) => person(`p${i + from}`));
const GROUP = { id: 'g1', name: 'turma', icon: { type: 'initials' }, members: [ME, person('p0')], createdBy: 'ana', activeCallMemberIds: [] };
let screen;
let app;
let api;

async function open(Screen, { params = { id: 'g1' }, friends = people(3), groups = [GROUP], replies = {} } = {}) {
  api = createFakeApi({ 'groups:list': { groups }, ...replies });
  const account = createAccountStore(api);
  await account.apply({ user: ME, friends, incoming: [], outgoing: [] });
  app = createFakeApp({ account, conversations: [{ key: 'group:g1', type: 'group', id: 'g1', messages: [] }] });
  screen = await show(app.screen(Screen, params));
}
afterEach(async () => { await screen.close(); jest.restoreAllMocks(); });

test('a group needs at least one friend and stops at 10 people', async () => {
  await open(NewGroupScreen, { friends: people(10), replies: { 'group:create': { group: { ...GROUP, id: 'g2' } } } });
  expect(screen.get('Criar grupo').disabled).toBe(true);
  for (let i = 0; i < 9; i += 1) await screen.press(`Escolher p${i}`);
  await screen.press('Escolher p9');
  expect(screen.text()).toContain('Um grupo pode ter até 10 pessoas');
  expect(screen.get('Escolher p9').accessibilityState.checked).toBe(false);
  await screen.type('Nome do grupo', ' amigos ');
  await screen.press('Criar grupo');
  expect(api.asked('group:create')).toEqual([{ name: 'amigos', memberIds: people(9).map((p) => p.id) }]);
  expect(app.navigation.replace).toHaveBeenCalledWith('Chat', { key: 'group:g2' });
});

test('a group that could not be created says so and keeps the choices', async () => {
  await open(NewGroupScreen, { replies: { 'group:create': new Error('server_error') } });
  await screen.press('Escolher p1');
  await screen.press('Criar grupo');
  expect(screen.text()).toContain('Não foi possível criar o grupo');
  expect(screen.get('Escolher p1').accessibilityState.checked).toBe(true);
});

test('any member can rename, change the icon and add friends', async () => {
  const theirs = { ...GROUP, createdBy: 'p0' };
  await open(GroupScreen, { groups: [theirs], replies: {
    'group:update': ({ name }) => ({ group: { ...theirs, name } }),
    'group:add-members': { group: { ...theirs, name: 'nova', members: [...theirs.members, person('p2')] } },
  } });
  expect(screen.has('Excluir grupo')).toBe(false);
  expect(screen.has('Escolher p0')).toBe(false); // already there
  launchImageLibrary.mockResolvedValue({ assets: [{ uri: 'file:///cache/a.jpg' }] });
  await screen.press('Trocar foto do grupo');
  await screen.type('Nome do grupo', 'nova');
  await screen.press('Escolher p2');
  await screen.press('Salvar');
  expect(api.asked('group:update')).toEqual([{ groupId: 'g1', name: 'nova', icon: { type: 'image', dataUrl: 'data:image/jpeg;base64,QUJD' } }]);
  expect(api.asked('group:add-members')).toEqual([{ groupId: 'g1', memberIds: ['p2'] }]);
  expect(screen.text()).toContain('Grupo atualizado');
  expect(screen.has('Escolher p2')).toBe(false);
  expect(screen.get('Salvar').disabled).toBe(true);
});

test('an empty name is not accepted', async () => {
  await open(GroupScreen);
  await screen.type('Nome do grupo', '  ');
  expect(screen.get('Salvar').disabled).toBe(true);
});

test('only the creator can delete, after confirming', async () => {
  const ask = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await open(GroupScreen);
  await screen.press('Excluir grupo');
  expect(api.asked('group:delete')).toEqual([]);
  const [, text, buttons] = ask.mock.calls[0];
  expect(text).toContain('todas as mensagens');
  await screen.act(() => buttons.find((b) => b.style === 'destructive').onPress());
  expect(api.asked('group:delete')).toEqual([{ groupId: 'g1' }]);
  expect(app.account.get().groups).toEqual([]);
});

test('a group deleted by someone else closes its open conversation', async () => {
  await open(ChatScreen, { params: { key: 'group:g1' } });
  await screen.act(() => api.push('group:deleted', { groupId: 'g1' }));
  expect(screen.text()).toContain('Este grupo foi excluído');
  expect(app.navigation.popToTop).toHaveBeenCalled();
});

test('the top of a conversation leads to the group or the person', async () => {
  await open(ChatScreen, { params: { key: 'group:g1' } });
  await screen.press('Ver turma');
  expect(app.navigation.navigate).toHaveBeenCalledWith('Grupo', { id: 'g1' });
});
