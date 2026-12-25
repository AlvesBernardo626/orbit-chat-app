// The person using the app and everyone they know: friends, requests, groups.
import { parseFriendTag } from '@shared/chatText';
import { untilDone } from '@shared/retry';

const EMPTY = { me: null, friends: [], incoming: [], outgoing: [], groups: [] };

const withOne = (list, item) => (
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? { ...x, ...item } : x)) : [...list, item]
);
const changed = (list, id, patch) => list.map((x) => (x.id === id ? { ...x, ...patch } : x));

export function createAccountStore({ emit, on }) {
  let state = EMPTY;
  let account = 0; // goes up on reset, so late answers of an old login are ignored
  const listeners = new Set();

  function set(patch) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  /** Asks the server and, if the same person is still here, takes the answer in. */
  async function ask(event, payload, apply = () => {}) {
    const mine = account;
    const answer = await emit(event, payload, { failOnDrop: true });
    if (mine === account) apply(answer);
    return answer;
  }

  const putGroup = ({ group }) => set({ groups: withOne(state.groups, group) });
  const without = (list, id) => list.filter((x) => x.id !== id);

  function askUntilDone(event, apply) {
    const mine = account;
    return untilDone(() => ask(event, {}, apply), { wanted: () => mine === account });
  }
  const refreshFriends = () => askUntilDone('friends:list', ({ friends, incoming, outgoing }) => set({ friends, incoming, outgoing }));
  const refreshGroups = () => askUntilDone('groups:list', ({ groups }) => set({ groups }));

  /** Someone's news, wherever they appear. */
  function updatePerson(id, patch) {
    set({
      friends: changed(state.friends, id, patch),
      groups: state.groups.map((g) => ({ ...g, members: changed(g.members, id, patch) })),
    });
  }

  on('account:updated', ({ user }) => set({ me: user }));
  on('presence:update', ({ userId, status }) => updatePerson(userId, { status }));
  on('friend:profile', (user) => updatePerson(user.id, user));
  on('friend:incoming', (user) => set({ incoming: withOne(state.incoming, user) }));
  on('friend:updated', () => { refreshFriends().catch(() => {}); }); // a drop brings everything back anyway
  on('group:created', (group) => set({ groups: withOne(state.groups, group) }));
  on('group:updated', (group) => set({ groups: withOne(state.groups, group) }));
  on('call:group-roster', ({ groupId, participantIds }) => set({
    groups: changed(state.groups, groupId, { activeCallMemberIds: participantIds }),
  }));
  on('group:deleted', ({ groupId }) => set({ groups: without(state.groups, groupId) }));

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** What the server answers to a login or a reconnect. */
    async apply({ user, friends, incoming, outgoing }) {
      set({ me: user, friends, incoming, outgoing });
      await refreshGroups().catch(() => {});
    },
    saveProfile: (patch) => ask('profile:update', patch, ({ user }) => set({ me: user })),
    /** Shown at once; goes back if the server refuses. */
    async setStatus(status) {
      const mine = account;
      const before = state.me.status;
      set({ me: { ...state.me, status } });
      try {
        await ask('status:update', { status });
      } catch (err) {
        if (mine === account && state.me.status === status) set({ me: { ...state.me, status: before } });
        throw err;
      }
    },
    /** "name#0000"; refuses with 'bad_format' or the server's reason. */
    async addFriend(raw) {
      const wanted = parseFriendTag(raw);
      if (!wanted) throw new Error('bad_format');
      const { target } = await ask('friend:request', wanted, (answer) => set({ outgoing: withOne(state.outgoing, answer.target) }));
      return target;
    },
    /** The request leaves the list at once and comes back if this fails. */
    async respond(friendshipId, accept) {
      const request = state.incoming.find((f) => f.friendshipId === friendshipId);
      const mine = account;
      set({ incoming: without(state.incoming, request.id) });
      try {
        await ask('friend:respond', { friendshipId, accept });
      } catch (err) {
        if (mine === account) set({ incoming: withOne(state.incoming, request) });
        if (err.message === 'not_found') refreshFriends().catch(() => {}); // withdrawn meanwhile
        throw err;
      }
    },
    /** Ends a friendship or withdraws a request. */
    removeFriend: (id) => ask('friend:remove', { friendId: id }, () => set({
      friends: without(state.friends, id), outgoing: without(state.outgoing, id),
    })),
    createGroup: async (group) => (await ask('group:create', group, putGroup)).group,
    async updateGroup(groupId, { name, icon, memberIds = [] }) {
      await ask('group:update', { groupId, name, icon }, putGroup);
      if (memberIds.length) await ask('group:add-members', { groupId, memberIds }, putGroup);
    },
    deleteGroup: (groupId) => ask('group:delete', { groupId }, () => set({ groups: without(state.groups, groupId) })),
    person: (id) => [state.me, ...state.friends, ...state.groups.flatMap((g) => g.members), ...state.incoming, ...state.outgoing]
      .find((p) => p && p.id === id) || null,
    reset() {
      account += 1;
      set(EMPTY);
    },
  };
}
