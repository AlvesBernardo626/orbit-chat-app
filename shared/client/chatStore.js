// Every conversation this person has: last message, unread count and, once
// opened, the messages. Kept the same on all of their devices by the server.
import { mentionsMe } from './chatText.js';
import { untilDone } from './retry.js';

const EMPTY = { ready: false, conversations: {} };

const keyOf = (type, id) => `${type}:${id}`;

/** wait(ms): only tests replace it. */
function createChatStore({ emit, on, getMyId, wait }) {
  let state = EMPTY;
  let viewing = null; // the conversation in front of the person right now
  let account = 0; // goes up on reset, so late answers of an old login are ignored
  let latestLoad = 0;
  let missedByLoad = null; // what arrives while the list is on its way
  const opened = new Map(); // key -> promise of its first history
  const behind = new Set(); // opened, but may lack messages missed in a drop
  const lastSends = new Map(); // key -> the message before, settled or not
  const listeners = new Set();

  function publish(next) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function blank(key) {
    const type = key.slice(0, key.indexOf(':'));
    return { key, type, id: key.slice(type.length + 1), messages: null, lastMessage: null, unread: 0, mentioned: false };
  }

  function change(key, patch) {
    const conv = state.conversations[key] || blank(key);
    publish({ ...state, conversations: { ...state.conversations, [key]: { ...conv, ...patch } } });
  }

  function drop(key) {
    const { [key]: gone, ...conversations } = state.conversations;
    opened.delete(key);
    if (gone) publish({ ...state, conversations });
  }

  // A connection lost halfway must not leave a request waiting forever.
  const ask = (event, payload) => emit(event, payload, { failOnDrop: true });

  function conversationOf(message) {
    if (message.groupId) return keyOf('group', message.groupId);
    return keyOf('dm', message.from === getMyId() ? message.to : message.from);
  }

  /** The messages with this one in place; an older version never wins. */
  function placed(messages, message) {
    const at = messages.findIndex((m) => m.id === message.id);
    if (at < 0) return [...messages, message];
    if ((messages[at].editedAt || 0) > (message.editedAt || 0)) return messages;
    return messages.map((m, i) => (i === at ? message : m));
  }

  function edited(message) {
    const key = conversationOf(message);
    const conv = state.conversations[key];
    if (!conv) return;
    // One too old to be here stays out.
    const here = conv.messages && conv.messages.some((m) => m.id === message.id);
    change(key, {
      messages: here ? placed(conv.messages, message) : conv.messages,
      lastMessage: conv.lastMessage && conv.lastMessage.id === message.id ? placed([conv.lastMessage], message)[0] : conv.lastMessage,
    });
  }

  function place(message, patch = {}) {
    const key = conversationOf(message);
    const conv = state.conversations[key] || blank(key);
    const last = conv.lastMessage;
    const isLast = !last || last.id === message.id || message.createdAt >= last.createdAt;
    change(key, {
      messages: conv.messages && placed(conv.messages, message),
      lastMessage: isLast ? message : last,
      ...patch,
    });
  }

  // ---------------- What the server sends ----------------
  function receive(message) {
    const key = conversationOf(message);
    const { unread, mentioned } = state.conversations[key] || blank(key);
    place(message, { unread: unread + 1, mentioned: mentioned || mentionsMe(message, getMyId()) });
    markViewed();
  }

  function own({ message }) {
    if (message.editedAt) edited(message);
    else place(message); // what was read comes on its own, as conversation:read
  }

  function readElsewhere({ type, id, unread, mentioned }) {
    if (state.conversations[keyOf(type, id)]) change(keyOf(type, id), { unread, mentioned });
  }

  function listen(event, handler) {
    on(event, (payload) => {
      if (missedByLoad) missedByLoad.push({ handler, payload });
      handler(payload);
    });
  }

  listen('message:receive', receive);
  listen('group:message:receive', receive);
  listen('message:edited', edited);
  listen('message:own', own);
  listen('conversation:read', readElsewhere);
  listen('group:created', ({ id }) => { if (!state.conversations[keyOf('group', id)]) change(keyOf('group', id), {}); });
  listen('group:deleted', ({ groupId }) => drop(keyOf('group', groupId)));
  // Friends come and go; their conversations go with them.
  on('friend:updated', () => { if (state.ready) load().catch(() => {}); });

  // ---------------- What this device does ----------------
  function markViewed() {
    const conv = viewing && state.conversations[viewing];
    if (!conv || !conv.messages || !conv.lastMessage || conv.unread === 0 || behind.has(viewing)) return;
    change(viewing, { unread: 0, mentioned: false });
    // If this is lost with the connection, the next load brings the count back.
    ask('conversation:read', { type: conv.type, id: conv.id, upTo: conv.lastMessage.createdAt }).catch(() => {});
  }

  /** Brings the list and what is missing in the histories already opened. */
  function load() {
    const mine = account;
    latestLoad += 1;
    const thisLoad = latestLoad;
    const wanted = () => mine === account && thisLoad === latestLoad;
    opened.forEach((_history, key) => behind.add(key));
    return untilDone(() => loadOnce(wanted), { wanted, wait });
  }

  async function loadOnce(wanted) {
    const missed = [];
    missedByLoad = missed;
    let list;
    try {
      list = (await ask('conversations:list')).conversations;
    } finally {
      if (missedByLoad === missed) missedByLoad = null;
    }
    if (!wanted()) return;

    const conversations = {};
    list.forEach((item) => {
      const key = keyOf(item.type, item.id);
      const { messages } = state.conversations[key] || blank(key);
      conversations[key] = { key, messages, ...item };
    });
    publish({ ready: true, conversations });
    const readMeanwhile = new Set();
    missed.forEach(({ handler, payload }) => {
      if (handler === readElsewhere) readMeanwhile.add(keyOf(payload.type, payload.id));
      // The list may already take this message into account.
      const message = (handler === receive && payload) || (handler === own && payload.message);
      const last = message && !message.editedAt && conversations[conversationOf(message)]?.lastMessage;
      if (last && last.createdAt >= message.createdAt && !readMeanwhile.has(conversationOf(message))) return;
      handler(payload);
    });
    await Promise.all([...opened.keys()].filter((key) => state.conversations[key]).map(fetchHistory));
    markViewed();
  }

  async function fetchHistory(key) {
    const mine = account;
    const { type, id } = blank(key);
    const { messages: history } = type === 'group'
      ? await ask('group:messages:history', { groupId: id })
      : await ask('messages:history', { withUserId: id });
    if (mine !== account) return;
    const conv = state.conversations[key] || blank(key);
    const lastAt = history.length ? history[history.length - 1].createdAt : 0;
    // Keeps what came in while the history was on its way.
    const messages = [conv.lastMessage, ...(conv.messages || [])]
      .filter((m) => m && (m.createdAt >= lastAt || history.some((h) => h.id === m.id)))
      .reduce(placed, history)
      .sort((a, b) => a.createdAt - b.createdAt);
    behind.delete(key);
    change(key, { messages, lastMessage: messages[messages.length - 1] || null });
    if (opened.has(key)) opened.set(key, Promise.resolve());
  }

  function open(key) {
    if (!opened.has(key)) {
      const loading = fetchHistory(key).then(markViewed);
      opened.set(key, loading);
      loading.catch((err) => {
        // After a drop, the load that follows the reconnect fetches it.
        if (err.message !== 'disconnected' && opened.get(key) === loading) opened.delete(key);
      });
    }
    return opened.get(key);
  }

  function setViewing(key) {
    viewing = key;
    markViewed();
  }

  /** One at a time in each conversation: what is written first arrives first. */
  function send(key, content) {
    const mine = account;
    const before = lastSends.get(key) || Promise.resolve();
    const sending = before.catch(() => {}).then(() => {
      if (mine !== account) throw new Error('signed_out');
      return deliver(key, content);
    });
    lastSends.set(key, sending);
    return sending;
  }

  async function deliver(key, { text, replyToId = null, attachmentIds = [], mentions = [], mentionAll = false }) {
    const mine = account;
    const { type, id } = blank(key);
    const clientId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    // tellsReads: the server must not guess that answering is having read.
    const body = { text, replyToId, attachmentIds, mentions, mentionAll, clientId, tellsReads: true };
    for (;;) {
      try {
        const { message } = type === 'group'
          ? await ask('group:message:send', { groupId: id, ...body })
          : await ask('message:send', { to: id, ...body });
        if (mine === account) place(message);
        return message;
      } catch (err) {
        // It may have arrived before the drop: the server recognizes the
        // clientId and answers with the same message.
        if (err.message !== 'disconnected' || mine !== account) throw err;
      }
    }
  }

  async function edit(id, { text, mentions = [], mentionAll = false }) {
    const mine = account;
    const { message } = await ask('message:edit', { id, text, mentions, mentionAll });
    if (mine === account) edited(message);
    return message;
  }

  function reset() {
    account += 1;
    viewing = null;
    missedByLoad = null;
    opened.clear();
    behind.clear();
    lastSends.clear();
    publish(EMPTY);
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load, open, setViewing, send, edit, reset,
  };
}

export { createChatStore };
