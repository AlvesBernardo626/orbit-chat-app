// The person using the app and everyone they know: friends, requests, groups.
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

  async function ask(event, apply) {
    const mine = account;
    const answer = await emit(event, {}, { failOnDrop: true });
    if (mine === account) apply(answer);
  }

  const refreshFriends = () => ask('friends:list', ({ friends, incoming, outgoing }) => set({ friends, incoming, outgoing }));
  const refreshGroups = () => ask('groups:list', ({ groups }) => set({ groups }));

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
  on('group:deleted', ({ groupId }) => set({ groups: state.groups.filter((g) => g.id !== groupId) }));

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
    setMe: (user) => set({ me: user }),
    putGroup: (group) => set({ groups: withOne(state.groups, group) }),
    refreshFriends,
    person: (id) => [state.me, ...state.friends, ...state.groups.flatMap((g) => g.members), ...state.incoming, ...state.outgoing]
      .find((p) => p && p.id === id) || null,
    reset() {
      account += 1;
      set(EMPTY);
    },
  };
}
