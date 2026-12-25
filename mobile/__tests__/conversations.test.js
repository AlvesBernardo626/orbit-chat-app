import { ConversationsScreen } from '../src/screens/ConversationsScreen';
import { createFakeApp, message, person } from './helpers/app';
import { show } from './helpers/screen';

let screen;
let app;
const bia = person('bia');
const group = { id: 'g1', name: 'turma', icon: null, members: [person('ana'), bia], activeCallMemberIds: [] };

async function open(options) {
  app = createFakeApp(options);
  screen = await show(app.screen(ConversationsScreen));
}
afterEach(() => screen.close());

const order = (...names) => {
  const text = screen.text();
  const places = names.map((name) => text.indexOf(name));
  expect(places).not.toContain(-1);
  expect(places).toEqual([...places].sort((a, b) => a - b));
};

test('people and groups come together, latest first, with preview and unread', async () => {
  const old = message('bia', 'mais antiga');
  const recent = message('ana', 'oi gente');
  await open({
    friends: [bia],
    groups: [group],
    conversations: [
      { key: 'dm:bia', type: 'dm', id: 'bia', lastMessage: old, unread: 3 },
      { key: 'group:g1', type: 'group', id: 'g1', lastMessage: recent },
    ],
  });
  order('turma', 'Você: oi gente', 'bia', 'mais antiga');
  expect(screen.has('bia, 3 não lidas')).toBe(true);
});

test('in a group the preview says who wrote, and a mention stands out', async () => {
  await open({
    friends: [bia],
    groups: [group],
    conversations: [{ key: 'group:g1', type: 'group', id: 'g1', lastMessage: message('bia', '@ana'), unread: 2, mentioned: true }],
  });
  expect(screen.text()).toContain('bia: @ana');
  expect(screen.get('turma, 2 não lidas, mencionaram você')).toBeTruthy();
});

test('a friend without messages is listed after the conversations', async () => {
  await open({
    friends: [person('caio', { status: 'offline' }), bia],
    conversations: [{ key: 'dm:bia', type: 'dm', id: 'bia', lastMessage: message('bia', 'oi') }],
  });
  order('bia', 'caio', 'Offline');
});

test('the search filters by name', async () => {
  await open({ friends: [bia, person('caio')] });
  await screen.type('Buscar conversa', 'CAI');
  expect(screen.text()).toContain('caio');
  expect(screen.text()).not.toContain('bia');
  await screen.type('Buscar conversa', 'zzz');
  expect(screen.text()).toContain('Nenhuma conversa encontrada.');
});

test('someone without friends is told what to do', async () => {
  await open({});
  expect(screen.text()).toContain('Adicione amigos para começar a conversar.');
});

test('touching a conversation opens it', async () => {
  await open({ friends: [bia] });
  await screen.press('bia');
  expect(app.navigation.navigate).toHaveBeenCalledWith('Chat', { key: 'dm:bia' });
});

test('losing the connection is shown and the list stays', async () => {
  await open({ friends: [bia] });
  await screen.act(() => app.loseConnection());
  expect(screen.text()).toContain('Reconectando...');
  expect(screen.text()).toContain('bia');
});
