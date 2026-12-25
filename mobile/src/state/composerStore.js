// What is being written in each conversation, kept while the app is open,
// and the messages on their way to the server.
import { extractMentions } from '@shared/chatText';

const BLANK = { text: '', replyTo: null, editing: null, sending: [] };

export function createComposerStore({ chat }) {
  let state = {};
  let account = 0;
  let sent = 0;
  const listeners = new Set();

  const of = (key) => state[key] || BLANK;

  function change(key, patch) {
    state = { ...state, [key]: { ...of(key), ...patch } };
    listeners.forEach((listener) => listener());
  }

  function stopEditing(key) {
    const { editing } = of(key);
    if (editing) change(key, { editing: null, text: editing.draft });
  }

  /** What a failed message leaves goes before what was written since. */
  function giveBack(key, { text, replyTo }) {
    const now = of(key);
    const current = now.editing ? now.editing.draft : now.text;
    const joined = [text, current].filter(Boolean).join('\n');
    change(key, {
      replyTo: now.replyTo || replyTo,
      ...(now.editing ? { editing: { ...now.editing, draft: joined } } : { text: joined }),
    });
  }

  async function saveEdit(key, people, scope) {
    const { editing, text: written } = of(key);
    const text = written.trim();
    if (!text && !(editing.message.attachments || []).length) throw new Error('empty_edit');
    const mine = account;
    stopEditing(key);
    try {
      await chat.edit(editing.message.id, { text, ...extractMentions(text, people, scope) });
    } catch {
      // What was written comes back, unless another edit has begun.
      if (mine === account && !of(key).editing) {
        change(key, { editing: { ...editing, draft: of(key).text }, text: written });
      }
      throw new Error('edit_failed');
    }
  }

  async function send(key, people, scope) {
    const mine = account;
    const { text: written, replyTo } = of(key);
    const text = written.trim();
    sent += 1;
    const id = `sending-${sent}`;
    change(key, {
      text: '', replyTo: null, sending: [...of(key).sending, { id, from: scope.myId, text, replyTo, createdAt: Date.now() }],
    });
    const settle = () => change(key, { sending: of(key).sending.filter((m) => m.id !== id) });
    try {
      await chat.send(key, {
        text, replyToId: replyTo ? replyTo.id : null, attachmentIds: [], ...extractMentions(text, people, scope),
      });
      if (mine === account) settle();
    } catch (err) {
      if (mine !== account) return;
      settle();
      giveBack(key, { text, replyTo });
      throw err;
    }
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    of,
    write: (key, text) => change(key, { text }),
    reply(key, message) {
      stopEditing(key);
      change(key, { replyTo: message });
    },
    cancelReply: (key) => change(key, { replyTo: null }),
    edit(key, message) {
      stopEditing(key);
      change(key, { editing: { message, draft: of(key).text }, text: message.text });
    },
    stopEditing,
    /** Sends the message or saves the edit. Refusals come as errors. */
    submit: (key, people, scope) => (of(key).editing ? saveEdit : send)(key, people, scope),
    reset() {
      account += 1;
      state = {};
      listeners.forEach((listener) => listener());
    },
  };
}
