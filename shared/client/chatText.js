// What a message's text means, the same for the desktop and the phone:
// mentions, links, previews and dates. No markup here.
const INLINE_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const SAME_BLOCK_MS = 5 * 60 * 1000;
const URL_PATTERN = /https?:\/\/[^\s<>"]+/g;
const MENTION_START = '(^|[\\s(])@';
const MENTION_END = '(?=$|[\\s.,!?;:)\\]])';
const EVERYONE = 'todos';

const SEND_ERRORS = {
  too_large: 'Arquivo maior que 10 MB',
  empty: 'Escreva algo ou anexe um arquivo',
  not_friends: 'Vocês não são mais amigos',
  not_member: 'Você não faz mais parte deste grupo',
};

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Who a text mentions, by the exact name of someone in the conversation. */
function extractMentions(text, people, { isGroup, myId }) {
  const names = (name) => new RegExp(`${MENTION_START}${escapeRegex(name)}${MENTION_END}`, 'i').test(text);
  return {
    mentions: people.filter((p) => p.id !== myId && names(p.username)).map((p) => p.id),
    mentionAll: isGroup && names(EVERYONE),
  };
}

/** Cuts a text into plain parts, links and mentions, in order. */
function splitRichText(text, people, { isGroup, myId }) {
  const raw = String(text ?? '');
  const parts = [];
  const add = (kind, value, extra) => { if (value) parts.push({ kind, text: value, ...extra }); };

  const names = [...people.map((p) => p.username).filter(Boolean), ...(isGroup ? [EVERYONE] : [])]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegex);
  const me = people.find((p) => p.id === myId);
  const mine = [me && me.username, isGroup && EVERYONE].filter(Boolean).map((n) => n.toLowerCase());

  function addPlain(plain) {
    if (names.length === 0) { add('text', plain); return; }
    const pattern = new RegExp(`${MENTION_START}(${names.join('|')})${MENTION_END}`, 'gi');
    let done = 0;
    for (const match of plain.matchAll(pattern)) {
      const start = match.index + match[1].length;
      add('text', plain.slice(done, start));
      add('mention', `@${match[2]}`, { me: mine.includes(match[2].toLowerCase()) });
      done = match.index + match[0].length;
    }
    add('text', plain.slice(done));
  }

  let done = 0;
  for (const match of raw.matchAll(URL_PATTERN)) {
    addPlain(raw.slice(done, match.index));
    add('link', match[0]);
    done = match.index + match[0].length;
  }
  addPlain(raw.slice(done));
  return parts;
}

/** People to offer while someone types "@..." right before the cursor. */
function suggestMentions(before, people, { isGroup, myId }) {
  const start = before.lastIndexOf('@');
  if (start < 0 || (start > 0 && !/\s/.test(before[start - 1]))) return null;
  const query = before.slice(start + 1).toLowerCase();
  if (query.length > 32 || query.includes('\n')) return null;
  const items = people.filter((p) => p.id !== myId).map((p) => ({ label: p.username, user: p, sub: `#${p.tag}` }));
  if (isGroup) items.unshift({ label: EVERYONE, all: true, sub: 'Notifica todo mundo do grupo' });
  const startsWith = (item) => Number(item.label.toLowerCase().startsWith(query));
  const matches = items
    .filter((item) => item.label.toLowerCase().includes(query))
    .sort((a, b) => startsWith(b) - startsWith(a))
    .slice(0, 8);
  return matches.length ? { start, items: matches } : null;
}

function mentionsMe(message, myId) {
  if (!myId || message.from === myId) return false;
  return !!message.mentionAll || (message.mentions || []).includes(myId);
}

function isInlineImage(attachment) {
  return INLINE_IMAGE_TYPES.has(attachment.type);
}

function previewText(message) {
  if (message.text) return message.text;
  const files = message.attachments || [];
  if (files.length === 0) return '';
  if (files.every(isInlineImage)) return files.length > 1 ? `${files.length} imagens` : 'Imagem';
  return files.length > 1 ? `${files.length} arquivos` : `Arquivo: ${files[0].name}`;
}

function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(ts) {
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(ts) === dayKey(now)) return 'Hoje';
  if (dayKey(ts) === dayKey(yesterday)) return 'Ontem';
  const d = new Date(ts);
  const options = { day: 'numeric', month: 'long' };
  if (d.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return d.toLocaleDateString('pt-BR', options);
}

/** Whether a message goes under the previous one, without name and photo. */
function continues(prev, message) {
  return !!prev && dayKey(prev.createdAt) === dayKey(message.createdAt) && !message.replyTo
    && prev.from === message.from && message.createdAt - prev.createdAt < SAME_BLOCK_MS;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** "ana#7" -> { username: 'ana', tag: '0007' } */
function parseFriendTag(raw) {
  const match = String(raw).trim().match(/^(.+)#(\d{1,4})$/);
  return match && { username: match[1].trim(), tag: match[2].padStart(4, '0') };
}

export {
  SEND_ERRORS, extractMentions, splitRichText, suggestMentions, mentionsMe, isInlineImage, previewText,
  dayKey, dayLabel, continues, formatBytes, parseFriendTag,
};
