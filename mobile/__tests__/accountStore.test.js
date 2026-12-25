import { createAccountStore } from '../src/state/accountStore';
import { createFakeApi } from './helpers/fakeApi';

const person = (id, extra) => ({ id, username: id, tag: '0001', status: 'online', ...extra });
const me = person('ana');
const group = { id: 'g1', name: 'turma', members: [me, person('bia'), person('dora')], activeCallMemberIds: [] };

async function signedIn(replies = {}) {
  const api = createFakeApi({ 'groups:list': { groups: [group] }, ...replies });
  const account = createAccountStore(api);
  await account.apply({ user: me, friends: [person('bia')], incoming: [person('zeca', { friendshipId: 'f1' })], outgoing: [] });
  return { api, account, get: account.get };
}

test('signing in brings people and groups', async () => {
  const { get } = await signedIn();
  expect(get().me.id).toBe('ana');
  expect(get().friends.map((f) => f.id)).toEqual(['bia']);
  expect(get().groups).toEqual([group]);
});

test('people can be found as me, a friend or someone in a group', async () => {
  const { account } = await signedIn();
  for (const id of ['ana', 'bia', 'dora', 'zeca']) expect(account.person(id).id).toBe(id);
  expect(account.person('ninguem')).toBe(null);
});

test('presence and profile changes appear without reloading', async () => {
  const { api, account, get } = await signedIn();
  api.push('presence:update', { userId: 'bia', status: 'offline' });
  expect(get().friends[0].status).toBe('offline');
  api.push('friend:profile', person('bia', { username: 'bianca' }));
  expect(get().friends[0].username).toBe('bianca');
  expect(account.person('bia').username).toBe('bianca');
  api.push('account:updated', { user: person('ana', { statusMessage: 'oi' }) });
  expect(get().me.statusMessage).toBe('oi');
});

test('a request received is added once', async () => {
  const { api, get } = await signedIn();
  api.push('friend:incoming', person('leo', { friendshipId: 'f2' }));
  api.push('friend:incoming', person('leo', { friendshipId: 'f2' }));
  expect(get().incoming.map((f) => f.id)).toEqual(['zeca', 'leo']);
});

test('groups follow what others do', async () => {
  const { api, get } = await signedIn();
  api.push('group:created', { ...group, id: 'g2', name: 'novo' });
  api.push('group:created', { ...group, id: 'g2', name: 'novo' });
  api.push('group:updated', { ...group, name: 'turma 2' });
  expect(get().groups.map((g) => g.name)).toEqual(['turma 2', 'novo']);
  api.push('group:deleted', { groupId: 'g1' });
  expect(get().groups.map((g) => g.id)).toEqual(['g2']);
});

test('when friendships change, the lists come again', async () => {
  const { api, get } = await signedIn({ 'friends:list': { friends: [], incoming: [], outgoing: [person('leo')] } });
  api.push('friend:updated', {});
  await new Promise((resolve) => { setImmediate(resolve); });
  expect(get().friends).toEqual([]);
  expect(get().outgoing.map((f) => f.id)).toEqual(['leo']);
});

test('signing out forgets everything, even an answer still on its way', async () => {
  let answer;
  const { account, api, get } = await signedIn({ 'friends:list': () => new Promise((resolve) => { answer = resolve; }) });
  api.push('friend:updated', {});
  account.reset();
  answer({ friends: [person('bia')], incoming: [], outgoing: [] });
  await new Promise((resolve) => { setImmediate(resolve); });
  expect(get()).toEqual({ me: null, friends: [], incoming: [], outgoing: [], groups: [] });
});

test('groups refused by the server are asked for again', async () => {
  jest.useFakeTimers();
  try {
    let tries = 0;
    const { get } = await (async () => {
      const api = createFakeApi({ 'groups:list': () => { tries += 1; return tries === 1 ? new Error('server_error') : { groups: [group] }; } });
      const account = createAccountStore(api);
      account.apply({ user: me, friends: [], incoming: [], outgoing: [] });
      return account;
    })();
    await jest.advanceTimersByTimeAsync(3000);
    expect(get().groups).toEqual([group]);
  } finally {
    jest.useRealTimers();
  }
});

test('the group shows who is in its call', async () => {
  const { api, get } = await signedIn();
  api.push('call:group-roster', { groupId: 'g1', participantIds: ['bia'] });
  expect(get().groups[0].activeCallMemberIds).toEqual(['bia']);
  api.push('call:group-roster', { groupId: 'outro', participantIds: ['bia'] });
  expect(get().groups).toHaveLength(1);
});
