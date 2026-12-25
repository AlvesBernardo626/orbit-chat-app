// Who a conversation is with, and how the list of conversations is put together.
import { availabilityLabel } from '@shared/labels';
import { previewText } from '@shared/chatText';

/** { entity, isGroup, people }; entity is null when it no longer exists. */
export function conversationWith(key, { me, friends, groups }) {
  const isGroup = key.startsWith('group:');
  const id = key.slice(key.indexOf(':') + 1);
  const entity = (isGroup ? groups : friends).find((x) => x.id === id) || null;
  const people = isGroup ? (entity ? entity.members : []) : [me, entity].filter(Boolean);
  return { entity, isGroup, people };
}

export function aboutLine(entity, isGroup) {
  if (isGroup) return entity.members.length === 1 ? '1 pessoa' : `${entity.members.length} pessoas`;
  return entity.status === 'offline' ? 'Offline' : entity.statusMessage || availabilityLabel(entity.status);
}

function lastLine(message, isGroup, entity, me) {
  const text = previewText(message);
  if (message.from === me.id) return `Você: ${text}`;
  if (!isGroup) return text;
  const author = entity.members.find((m) => m.id === message.from);
  return `${author ? author.username : 'Alguém'}: ${text}`;
}

/** What waits for the person in each tab; undefined shows nothing. */
export function tabBadges({ incoming }, conversations) {
  return {
    conversations: Object.values(conversations).filter((c) => c.unread > 0).length || undefined,
    friends: incoming.length || undefined,
  };
}

/** Rows for the list: latest first, then those without messages by name. */
export function conversationRows({ me, friends, groups }, conversations, search) {
  const wanted = search.trim().toLowerCase();
  const row = (key, entity, isGroup) => {
    const { lastMessage = null, unread = 0, mentioned = false } = conversations[key] || {};
    return {
      key, entity, isGroup, unread, mentioned,
      name: isGroup ? entity.name : entity.username,
      line: lastMessage ? lastLine(lastMessage, isGroup, entity, me) : aboutLine(entity, isGroup),
      at: lastMessage ? lastMessage.createdAt : 0,
    };
  };
  return [
    ...friends.map((f) => row(`dm:${f.id}`, f, false)),
    ...groups.map((g) => row(`group:${g.id}`, g, true)),
  ]
    .filter((r) => r.name.toLowerCase().includes(wanted))
    .sort((a, b) => b.at - a.at || a.name.localeCompare(b.name, 'pt-BR'));
}
