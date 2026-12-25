// What is being written in each conversation, kept while the app is open,
// and the messages on their way to the server.
import { extractMentions } from '@shared/chatText';
import { MAX_FILE_BYTES } from '../platform/files';

const MAX_FILES = 10;
const BLANK = { text: '', replyTo: null, editing: null, files: [], sending: [] };

/** upload(file, onProgress) → { id } */
export function createComposerStore({ chat, upload }) {
  let state = {};
  let account = 0;
  let made = 0;
  const listeners = new Set();

  const of = (key) => state[key] || BLANK;

  function change(key, patch) {
    state = { ...state, [key]: { ...of(key), ...patch } };
    listeners.forEach((listener) => listener());
  }

  function newId(kind) {
    made += 1;
    return `${kind}-${made}`;
  }

  /** Adds what fits; returns the names of the files left out. */
  function addFiles(key, picked) {
    const files = [...of(key).files];
    const skipped = [];
    picked.forEach((file) => {
      if (files.length >= MAX_FILES || file.size > MAX_FILE_BYTES) skipped.push(file.name);
      else files.push({ ...file, id: newId('file') });
    });
    change(key, { files });
    return skipped;
  }

  function stopEditing(key) {
    const { editing } = of(key);
    if (editing) change(key, { editing: null, text: editing.draft });
  }

  /** What a failed message leaves goes before what was written since. */
  function giveBack(key, { text, replyTo, files }) {
    const now = of(key);
    const current = now.editing ? now.editing.draft : now.text;
    const joined = [text, current].filter(Boolean).join('\n');
    change(key, {
      replyTo: now.replyTo || replyTo,
      files: [...files, ...now.files].slice(0, MAX_FILES),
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
    const { text: written, replyTo, files: chosen } = of(key);
    const text = written.trim();
    const files = [...chosen];
    const id = newId('sending');
    change(key, {
      text: '',
      replyTo: null,
      files: [],
      sending: [...of(key).sending, { id, from: scope.myId, text, replyTo, attachments: chosen, progress: null, createdAt: Date.now() }],
    });
    const report = (progress) => {
      if (mine === account) change(key, { sending: of(key).sending.map((m) => (m.id === id ? { ...m, progress } : m)) });
    };
    const settle = () => change(key, { sending: of(key).sending.filter((m) => m.id !== id) });
    try {
      for (let i = 0; i < files.length; i += 1) {
        const at = (part) => report({ number: i + 1, of: files.length, percent: Math.round(part * 100) });
        at(0);
        // Kept, so trying again does not send it twice.
        if (!files[i].sentId) files[i] = { ...files[i], sentId: (await upload(files[i], at)).id };
        if (mine !== account) return;
      }
      report(null);
      await chat.send(key, {
        text, replyToId: replyTo ? replyTo.id : null, attachmentIds: files.map((f) => f.sentId), ...extractMentions(text, people, scope),
      });
      if (mine === account) settle();
    } catch (err) {
      if (mine !== account) return;
      settle();
      giveBack(key, { text, replyTo, files });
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
    addFiles,
    removeFile: (key, id) => change(key, { files: of(key).files.filter((f) => f.id !== id) }),
    roomForFiles: (key) => MAX_FILES - of(key).files.length,
    /** The text stays for when the person comes back; files are chosen again. */
    leave: (key) => { if (of(key).files.length) change(key, { files: [] }); },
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
