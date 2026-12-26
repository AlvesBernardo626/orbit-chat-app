const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { createDb, MAX_FILE_BYTES } = require('./db');
const { getIceServers } = require('./turn');
const { createCallRegistry } = require('./calls');
const { createPush } = require('./push');
const { createAlerts } = require('./alerts');
const { SLOTS, parseImage, hashOf, toLight } = require('./media');
const { PORT, STATUSES } = require('../shared/constants');

const VALID_STATUSES = STATUSES;
// How long a phone stays connected after the person leaves the app.
const BACKGROUND_MS = 30000;

// Ids go straight into database queries, where an object would be read as a
// query operator and match other people's data — only plain strings pass.
const ID_FIELDS = ['id', 'to', 'groupId', 'withUserId', 'friendId', 'friendshipId', 'replyToId'];

function isValidPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  if (ID_FIELDS.some((field) => payload[field] != null && typeof payload[field] !== 'string')) return false;
  if (payload.clientId != null && (typeof payload.clientId !== 'string' || payload.clientId.length > 64)) return false;
  return !Array.isArray(payload.memberIds) || payload.memberIds.every((id) => typeof id === 'string');
}

async function startServer(mongoUri, {
  port = PORT, host = '127.0.0.1', backgroundMs = BACKGROUND_MS,
  push = createPush({ serviceAccount: process.env.FIREBASE_SERVICE_ACCOUNT }),
} = {}) {
  const db = await createDb(mongoUri);
  const app = express();
  const httpServer = http.createServer(app);
  // Files travel over the socket (so uploads are tied to the logged-in
  // user), which needs room for one attachment per message frame.
  const io = new Server(httpServer, { cors: { origin: '*' }, maxHttpBufferSize: MAX_FILE_BYTES + 512 * 1024 });

  app.get('/health', (req, res) => res.json({ ok: true, commit: process.env.RENDER_GIT_COMMIT || null }));

  // Attachment ids are random 128-bit tokens, so a link is only reachable by
  // people who were sent it. Only well-known raster images render inline;
  // everything else is forced to download as an opaque binary.
  const INLINE_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  app.get('/files/:id', async (req, res) => {
    if (!/^[0-9a-f]{32}$/.test(req.params.id)) return res.status(404).end();
    const file = await db.getFile(req.params.id).catch(() => null);
    if (!file) return res.status(404).end();
    const inline = INLINE_IMAGE_TYPES.has(file.type) && req.query.download === undefined;
    res.set({
      'Content-Type': inline ? file.type : 'application/octet-stream',
      'Content-Length': String(file.size),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    file.stream().on('error', () => res.destroy()).pipe(res);
  });

  // An address stops working when the photo changes, and only people who were
  // sent it can know it.
  app.get('/media/:kind/:id/:slot/:hash', async (req, res) => {
    const { kind, id, slot, hash } = req.params;
    if (!SLOTS[kind]?.includes(slot)) return res.status(404).end();
    const owner = await (kind === 'users' ? db.getUserById(id) : db.getGroupById(id)).catch(() => null);
    const dataUrl = owner && owner[slot] && owner[slot].dataUrl;
    const image = dataUrl && hashOf(dataUrl) === hash && parseImage(dataUrl);
    if (!image) return res.status(404).end();
    res.set({
      'Content-Type': image.type,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(image.data);
  });

  // Phones send files here: on a slow network, a big file on the socket keeps
  // it from answering the server's heartbeat, which drops the connection.
  async function requireSession(req, res, next) {
    const [, token] = String(req.headers.authorization || '').match(/^Bearer (.+)$/) || [];
    try {
      req.user = token ? await db.getUserBySession(token) : null;
    } catch (err) {
      return next(err);
    }
    if (!req.user) return res.status(401).json({ error: 'unauthorized' });
    next();
  }

  app.post('/files', requireSession, express.raw({ type: () => true, limit: MAX_FILE_BYTES }), async (req, res, next) => {
    let name;
    try {
      name = decodeURIComponent(req.headers['x-file-name'] || '');
    } catch {
      return res.status(400).json({ error: 'invalid_file' });
    }
    try {
      const type = String(req.headers['content-type'] || '').split(';')[0].trim();
      const result = await db.saveFile(req.user.id, { name, type, data: req.body });
      res.status(result.error ? 400 : 200).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/calls/decline', express.json({ limit: '1kb' }), async (req, res, next) => {
    try {
      const call = alerts.ticketFor(req.body.ticket);
      if (!call) return res.status(404).end();
      if (call.kind === 'direct') declineCall(call.userId, null, call.id);
      else declineGroupCall(call.userId, call.id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_request' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
    if (err.type === 'request.aborted') return res.end();
    console.error(`[orbit] erro em ${req.method} ${req.path}:`, err);
    res.status(500).json({ error: 'server_error' });
  });

  // Phones ask for image addresses when they connect (`media: 'url'`); every
  // other app gets the images embedded, as always.
  const isLight = (socket) => socket.handshake.auth.media === 'url';

  function send(target, room, event, payload) {
    target.to(room).except('light').emit(event, payload);
    if (io.sockets.adapter.rooms.has(`${room}:light`)) {
      target.to(`${room}:light`).emit(event, toLight(payload));
    }
  }

  const notify = (userId, event, payload) => send(io, `user:${userId}`, event, payload);
  /** `device` is one login session of someone: see server/calls.js. */
  const notifyDevice = (device, event, payload) => send(io, `device:${device}`, event, payload);

  /** userId -> Set<socket.id> */
  const presence = new Map();
  /** Connections of phones whose app is not on the screen: Android may have
   * frozen it, so what is sent there may only be seen much later. */
  const asleep = new Set();
  const awake = (userId) => [...(presence.get(userId) || [])].some((id) => !asleep.has(id));
  const awakeDevice = (device) => [...(io.sockets.adapter.rooms.get(`device:${device}`) || [])].some((id) => !asleep.has(id));
  const alerts = createAlerts({ push, db, awake, awakeDevice });

  function effectiveStatus(user) {
    if (!presence.has(user.id) || presence.get(user.id).size === 0) return 'offline';
    return user.status === 'invisible' ? 'offline' : user.status;
  }

  async function broadcastPresence(user) {
    const friends = await db.listFriends(user.id);
    const status = effectiveStatus(user);
    friends.forEach((f) => {
      notify(f.id, 'presence:update', { userId: user.id, status });
    });
  }

  async function broadcastProfile(user) {
    const friends = await db.listFriends(user.id);
    const payload = publicUser(user);
    friends.forEach((f) => {
      notify(f.id, 'friend:profile', payload);
    });
  }

  function publicUser(user) {
    if (!user) return null;
    const result = {
      id: user.id,
      username: user.username,
      tag: user.tag,
      avatar: user.avatar,
      banner: user.banner,
      profileColor: user.profileColor || null,
      status: effectiveStatus(user),
      statusMessage: user.statusMessage,
      createdAt: user.createdAt,
    };
    if (user.friendshipId) result.friendshipId = user.friendshipId;
    return result;
  }

  /** Like publicUser, but keeps the raw chosen status (e.g. "invisible")
   * instead of the effective status shown to others. Used only for the
   * "this is you" payload so your own profile screen reflects your real pick. */
  function selfUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      username: user.username,
      tag: user.tag,
      avatar: user.avatar,
      banner: user.banner,
      profileColor: user.profileColor || null,
      status: user.status,
      statusMessage: user.statusMessage,
      createdAt: user.createdAt,
    };
  }

  const calls = createCallRegistry({
    onRingOver: alerts.ringOver,
    // Someone talking may still hear the other side without the server, so
    // only a call that was ringing needs to be called off.
    onExpired: ({ from, to, answered }) => {
      if (!answered) notify(to.userId, 'call:cancelled', { from: from.userId });
    },
  });

  function activeCallMemberIds(groupId) {
    return calls.participants(groupId).map((p) => p.userId);
  }

  function tellGroupCall(groupId, event, payload) {
    calls.participants(groupId).forEach((p) => {
      if (p.userId !== payload.userId) notifyDevice(p.device, event, payload);
    });
  }

  async function publicGroup(group) {
    if (!group) return null;
    const members = await Promise.all(group.members.map((id) => db.getUserById(id)));
    return {
      id: group.id,
      name: group.name,
      icon: group.icon,
      createdBy: group.createdBy,
      members: members.map(publicUser).filter(Boolean),
      activeCallMemberIds: activeCallMemberIds(group.id),
    };
  }

  // Broadcast to EVERY group member (not just people currently on the call)
  // so the "who's on this call" facepile stays live even for someone just
  // looking at the group's chat header.
  async function broadcastGroupCallRoster(groupId) {
    const group = await db.getGroupById(groupId);
    if (!group) return;
    const participantIds = activeCallMemberIds(groupId);
    group.members.forEach((id) => {
      notify(id, 'call:group-roster', { groupId, participantIds });
    });
  }

  const callText = (caller, group) => (group ? `${caller.username} iniciou uma chamada em grupo` : 'Chamada de voz');

  /** Says no to a 1:1 call on every device of whoever was called. */
  function declineCall(userId, device, callerId) {
    const call = calls.finish(userId, device, callerId);
    if (!call) return;
    notifyDevice(call.from.device, 'call:declined', { from: userId });
    notify(userId, 'call:cancelled', { from: callerId, reason: 'declined' });
  }

  // An empty list is what every version of the app takes as "stop ringing".
  function declineGroupCall(userId, groupId) {
    calls.stopGroupRing(groupId, userId);
    notify(userId, 'call:group-roster', { groupId, participantIds: [] });
    notify(userId, 'call:group-roster', { groupId, participantIds: activeCallMemberIds(groupId) });
  }

  // Mentions are only kept for people who can actually see the message.
  function cleanMentions(mentions, allowedIds) {
    if (!Array.isArray(mentions)) return [];
    const allowed = new Set(allowedIds);
    return [...new Set(mentions.map(String))].filter((id) => allowed.has(id)).slice(0, 20);
  }

  io.on('connection', (socket) => {
    let currentUserId = null;
    let device = null;

    // Every request goes through here: whatever a client sends, and whatever
    // fails while handling it, must never take the server down for everyone.
    function handle(event, handler) {
      socket.on(event, async (payload, ack) => {
        const answer = typeof ack === 'function' ? ack : () => {};
        const reply = isLight(socket) ? (result) => answer(toLight(result)) : answer;
        if (event !== 'disconnect' && !isValidPayload(payload)) return reply({ error: 'invalid_request' });
        try {
          await handler(payload, reply);
        } catch (err) {
          console.error(`[orbit] erro em ${event}:`, err);
          reply({ error: 'server_error' });
        }
      });
    }

    /** Call events are handled one at a time, in the order they were sent:
     * giving up on a call must not overtake starting it. */
    let previous = Promise.resolve();
    function handleCall(event, handler) {
      handle(event, (payload, ack) => {
        const mine = previous.then(() => handler(payload, ack));
        previous = mine.catch(() => {});
        return mine;
      });
    }

    /** Tells this person everywhere else, even in the same app open twice. */
    function toOwnDevices(event, payload) {
      send(socket, `user:${currentUserId}`, event, payload);
    }

    let sleepTimer = null;
    function setBackground(background) {
      clearTimeout(sleepTimer);
      if (!background) { asleep.delete(socket.id); return; }
      asleep.add(socket.id);
      sleepTimer = setTimeout(() => {
        if (calls.isOn(currentUserId, device)) setBackground(true);
        else socket.disconnect(true);
      }, backgroundMs);
    }

    async function joinSession(user, token) {
      currentUserId = user.id;
      device = db.sessionId(token);
      calls.deviceBack(device);
      const rooms = [`user:${user.id}`, `device:${device}`];
      socket.join(isLight(socket) ? [...rooms, ...rooms.map((room) => `${room}:light`), 'light'] : rooms);
      if (!presence.has(user.id)) presence.set(user.id, new Set());
      presence.get(user.id).add(socket.id);

      const [friendRows, incomingRows, outgoingRows] = await Promise.all([
        db.listFriends(user.id),
        db.listPendingIncoming(user.id),
        db.listPendingOutgoing(user.id),
      ]);

      const [, iceServers] = await Promise.all([broadcastPresence(user), getIceServers()]);

      return {
        iceServers,
        user: selfUser(user),
        friends: friendRows.map(publicUser),
        incoming: incomingRows.map(publicUser),
        outgoing: outgoingRows.map(publicUser),
      };
    }

    handle('auth:register', async ({ username, password, confirmPassword }, ack) => {
      if (password !== confirmPassword) return ack({ error: 'password_mismatch' });
      const result = await db.createAccount({ username, password });
      if (result.error) return ack({ error: result.error });
      const token = await db.createSession(result.user.id);
      const recoveryCode = await db.createRecoveryCode(result.user.id);
      ack({ ...(await joinSession(result.user, token)), token, recoveryCode });
    });

    handle('auth:login', async ({ username, password }, ack) => {
      const result = await db.authenticate({ username, password });
      if (result.error) return ack({ error: result.error });
      const token = await db.createSession(result.user.id);
      ack({ ...(await joinSession(result.user, token)), token });
    });

    // Silent relogin using the token saved locally after a previous
    // successful login/register — lets the app skip the login screen until
    // the user explicitly logs out, without storing the password on disk.
    handle('auth:session', async ({ token }, ack) => {
      const user = await db.getUserBySession(token);
      if (!user) return ack({ error: 'not_found' });
      ack(await joinSession(user, token));
    });

    handle('auth:logout', async ({ token }, ack) => {
      await db.deleteSession(token);
      ack({ ok: true });
    });

    // The code comes from the user's own profile or from the server owner
    // (see server/recovery-code.js) — there is no e-mail to send a link to.
    handle('auth:reset-password', async ({ username, code, password, confirmPassword }, ack) => {
      if (password !== confirmPassword) return ack({ error: 'password_mismatch' });
      const result = await db.resetPassword({ username, code, password });
      if (result.error) return ack({ error: result.error });
      // Closing the transport (rather than disconnecting) makes the app
      // reconnect, find its session gone and return to the login screen.
      const others = await io.in(`user:${result.user.id}`).fetchSockets();
      others.forEach(({ id }) => io.sockets.sockets.get(id)?.conn.close());
      const token = await db.createSession(result.user.id);
      ack({ ...(await joinSession(result.user, token)), token, recoveryCode: result.recoveryCode });
    });

    handle('recovery:create', async ({ password }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.checkPassword(currentUserId, password))) return ack({ error: 'invalid_credentials' });
      ack({ recoveryCode: await db.createRecoveryCode(currentUserId) });
    });

    handle('ice:config', async (_payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      ack({ iceServers: await getIceServers() });
    });

    /** null: this phone wants no alerts. */
    handle('push:register', async ({ pushId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (pushId !== null && (typeof pushId !== 'string' || !pushId || pushId.length > 4096)) return ack({ error: 'invalid_request' });
      await db.setPushId(device, pushId);
      ack({ ok: true });
    });

    handle('app:background', ({ background }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      setBackground(!!background);
      ack({ ok: true });
    });

    handle('profile:update', async (patch, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const result = await db.updateUserProfile(currentUserId, patch);
      if (result.error) return ack({ error: result.error });
      ack({ user: selfUser(result.user) });
      toOwnDevices('account:updated', { user: selfUser(result.user) });
      await broadcastProfile(result.user);
    });

    handle('status:update', async ({ status }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!VALID_STATUSES.includes(status)) return ack({ error: 'invalid_status' });
      const user = await db.updateUserStatus(currentUserId, status);
      ack({ user: selfUser(user) });
      toOwnDevices('account:updated', { user: selfUser(user) });
      await broadcastPresence(user);
    });

    handle('friend:request', async ({ username, tag }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const result = await db.createFriendRequest(currentUserId, String(username || ''), String(tag || ''));
      if (result.error) return ack({ error: result.error });
      const fromUser = await db.getUserById(currentUserId);
      // Both sides need friendshipId attached so their Accept/Decline/Cancel
      // buttons work immediately — db.getUserById() doesn't carry it (only
      // listPendingIncoming/Outgoing do), so it must be added by hand here.
      notify(result.target.id, 'friend:incoming', { ...publicUser(fromUser), friendshipId: result.friendship.id });
      toOwnDevices('friend:updated', {});
      ack({ ok: true, target: { ...publicUser(result.target), friendshipId: result.friendship.id } });
    });

    handle('friend:respond', async ({ friendshipId, accept }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const result = await db.respondFriendRequest(friendshipId, currentUserId, !!accept);
      if (result.error) return ack({ error: result.error });
      const { friendship } = result;
      const otherId = friendship
        ? (friendship.userA === currentUserId ? friendship.userB : friendship.userA)
        : null;
      ack({ ok: true });
      if (otherId) {
        const [me, other] = await Promise.all([db.getUserById(currentUserId), db.getUserById(otherId)]);
        notify(currentUserId, 'friend:updated', {});
        notify(otherId, 'friend:updated', {});
        if (accept) {
          await broadcastPresence(me);
          await broadcastPresence(other);
        }
      }
    });

    handle('friend:remove', async ({ friendId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      await db.removeFriend(currentUserId, friendId);
      notify(currentUserId, 'friend:updated', {});
      notify(friendId, 'friend:updated', {});
      ack({ ok: true });
    });

    handle('friends:list', async (_payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const [friends, incoming, outgoing] = await Promise.all([
        db.listFriends(currentUserId),
        db.listPendingIncoming(currentUserId),
        db.listPendingOutgoing(currentUserId),
      ]);
      ack({ friends: friends.map(publicUser), incoming: incoming.map(publicUser), outgoing: outgoing.map(publicUser) });
    });

    handle('file:upload', async ({ name, type, data }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      try {
        const result = await db.saveFile(currentUserId, { name, type, data });
        ack(result);
      } catch {
        ack({ error: 'upload_failed' });
      }
    });

    // Apps up to 1.6.1 don't say what was read (tellsReads); there, whoever
    // answers has read what came before. The message goes on if this fails.
    async function readByAnswering(type, id, { createdAt }) {
      try {
        const counts = await db.markConversationRead(currentUserId, type, id, createdAt);
        toOwnDevices('conversation:read', { type, id, ...counts });
      } catch (err) {
        console.error('Could not note what was read:', err.message);
      }
    }

    handle('message:send', async ({ to, text, replyToId, attachmentIds, mentions, clientId, tellsReads }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.areFriends(currentUserId, to))) return ack({ error: 'not_friends' });
      const result = await db.addMessage(currentUserId, to, {
        text, replyToId, attachmentIds, mentions: cleanMentions(mentions, [to]), clientId,
      });
      if (result.error) return ack({ error: result.error });
      if (!result.repeated && !tellsReads) await readByAnswering('dm', to, result.message);
      ack({ ok: true, message: result.message });
      if (result.repeated) return;
      toOwnDevices('message:own', { message: result.message });
      notify(to, 'message:receive', result.message);
      alerts.directMessage(currentUserId, to);
    });

    handle('messages:history', async ({ withUserId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const history = await db.getConversation(currentUserId, withUserId);
      ack({ messages: history });
    });

    // Shared by both DM and group messages — the message itself carries
    // `to` or `groupId`, which decides who this gets broadcast to.
    handle('message:edit', async ({ id, text, mentions, mentionAll }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const original = await db.getMessage(id);
      if (!original) return ack({ error: 'not_found' });
      let allowed = [original.to];
      if (original.groupId) {
        const group = await db.getGroupById(original.groupId);
        allowed = group ? group.members : [];
      }
      const result = await db.editMessage(id, currentUserId, text, {
        mentions: cleanMentions(mentions, allowed),
        mentionAll: !!original.groupId && !!mentionAll,
      });
      if (result.error) return ack({ error: result.error });
      const { message } = result;
      ack({ ok: true, message });
      toOwnDevices('message:own', { message });
      if (message.groupId) {
        const group = await db.getGroupById(message.groupId);
        if (group) {
          group.members.forEach((memberId) => {
            if (memberId !== currentUserId) notify(memberId, 'message:edited', message);
          });
        }
      } else if (message.to) {
        notify(message.to, 'message:edited', message);
      }
    });

    handle('conversations:list', async (_payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      ack({ conversations: await db.listConversations(currentUserId) });
    });

    handle('conversation:read', async ({ type, id, upTo }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!['dm', 'group'].includes(type) || !id || !Number.isFinite(upTo)) return ack({ error: 'invalid_request' });
      if (type === 'group' && !(await db.isGroupMember(id, currentUserId))) return ack({ error: 'not_member' });
      if (type === 'dm' && !(await db.areFriends(currentUserId, id))) return ack({ error: 'not_friends' });
      const counts = await db.markConversationRead(currentUserId, type, id, upTo);
      ack(counts);
      toOwnDevices('conversation:read', { type, id, ...counts });
    });

    // --- Groups ---
    handle('group:create', async ({ name, memberIds }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const others = Array.isArray(memberIds) ? memberIds : [];
      for (const id of others) {
        if (!(await db.areFriends(currentUserId, id))) return ack({ error: 'not_friends' });
      }
      const result = await db.createGroup(currentUserId, name, [currentUserId, ...others]);
      if (result.error) return ack({ error: result.error });
      const payload = await publicGroup(result.group);
      result.group.members.forEach((id) => notify(id, 'group:created', payload));
      ack({ ok: true, group: payload });
    });

    handle('group:update', async ({ groupId, name, icon }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.isGroupMember(groupId, currentUserId))) return ack({ error: 'not_member' });
      const updated = await db.updateGroup(groupId, { name, icon });
      if (updated.error) return ack({ error: updated.error });
      const payload = await publicGroup(updated);
      updated.members.forEach((id) => notify(id, 'group:updated', payload));
      ack({ ok: true, group: payload });
    });

    handle('group:delete', async ({ groupId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const result = await db.deleteGroup(groupId, currentUserId);
      if (result.error) return ack({ error: result.error });
      calls.participants(groupId).forEach((p) => (
        notifyDevice(p.device, 'call:group-participant-left', { groupId, userId: p.userId })));
      calls.closeGroup(groupId);
      result.group.members.forEach((id) => notify(id, 'group:deleted', { groupId }));
      ack({ ok: true });
    });

    handle('group:add-members', async ({ groupId, memberIds }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.isGroupMember(groupId, currentUserId))) return ack({ error: 'not_member' });
      const others = Array.isArray(memberIds) ? memberIds : [];
      for (const id of others) {
        if (!(await db.areFriends(currentUserId, id))) return ack({ error: 'not_friends' });
      }
      const result = await db.addGroupMembers(groupId, others);
      if (result.error) return ack({ error: result.error });
      const payload = await publicGroup(result.group);
      result.group.members.forEach((id) => notify(id, 'group:updated', payload));
      ack({ ok: true, group: payload });
    });

    handle('groups:list', async (_payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const groups = await db.listGroupsForUser(currentUserId);
      const payloads = await Promise.all(groups.map(publicGroup));
      ack({ groups: payloads });
    });

    handle('group:message:send', async ({ groupId, text, replyToId, attachmentIds, mentions, mentionAll, clientId, tellsReads }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const group = await db.getGroupById(groupId);
      if (!group || !group.members.includes(currentUserId)) return ack({ error: 'not_member' });
      const result = await db.addGroupMessage(groupId, currentUserId, {
        text, replyToId, attachmentIds, mentions: cleanMentions(mentions, group.members), mentionAll: !!mentionAll, clientId,
      });
      if (result.error) return ack({ error: result.error });
      const { message } = result;
      if (!result.repeated && !tellsReads) await readByAnswering('group', groupId, message);
      ack({ ok: true, message });
      if (result.repeated) return;
      toOwnDevices('message:own', { message });
      group.members.forEach((id) => {
        if (id !== currentUserId) notify(id, 'group:message:receive', message);
      });
      alerts.groupMessage(currentUserId, group);
    });

    handle('group:messages:history', async ({ groupId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.isGroupMember(groupId, currentUserId))) return ack({ error: 'not_member' });
      const history = await db.getGroupConversation(groupId);
      ack({ messages: history });
    });

    // --- Calls: one at a time per account, on one of its devices ---
    // Whoever lost the connection while the database was being read is not put
    // in a call: 'disconnect' already went by, and nothing would take them out.

    /** Whether this device may start or join a call. Whatever it was in
     * before is over: apps only ask for this when they are free. */
    function makeRoom() {
      const old = calls.clear(currentUserId, device);
      if (old?.call) {
        const { from, to, answered } = old.call;
        const other = from.userId === currentUserId ? to : from;
        if (answered) notifyDevice(other.device, 'call:end', { from: currentUserId });
        else notify(other.userId, 'call:cancelled', { from: currentUserId });
      } else if (old) {
        tellGroupCall(old.groupId, 'call:group-participant-left', { groupId: old.groupId, userId: currentUserId });
        broadcastGroupCallRoster(old.groupId).catch(() => {});
      }
      return !calls.busy(currentUserId);
    }

    // An empty list is what every version of the app takes as "stop ringing".
    function stopRingingElsewhere(groupId) {
      toOwnDevices('call:group-roster', { groupId, participantIds: [] });
    }

    // Group calls are a mesh: every participant connects to every other.
    handleCall('call:group-start', async ({ groupId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const group = await db.getGroupById(groupId);
      if (!group || !group.members.includes(currentUserId)) return ack({ error: 'not_member' });
      const [groupPayload, caller] = await Promise.all([publicGroup(group), db.getUserById(currentUserId)]);
      if (!socket.connected) return;
      if (!makeRoom()) return ack({ error: 'in_call_elsewhere' });
      calls.join(groupId, currentUserId, device, socket.id);
      const free = group.members.filter((id) => id !== currentUserId && !calls.busy(id));
      calls.ringGroup(groupId, currentUserId, free);
      free.forEach((id) => {
        notify(id, 'call:group-incoming', {
          group: { ...groupPayload, activeCallMemberIds: activeCallMemberIds(groupId) }, from: publicUser(caller),
        });
        alerts.ring({ userId: id, kind: 'group', id: groupId, title: group.name, text: callText(caller, group) });
      });
      await broadcastGroupCallRoster(groupId);
      ack({ ok: true });
    });

    handleCall('call:group-join', async ({ groupId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const group = await db.getGroupById(groupId);
      if (!group || !group.members.includes(currentUserId)) return ack({ error: 'not_member' });
      const members = new Map((await Promise.all(group.members.map((id) => db.getUserById(id)))).filter(Boolean).map((u) => [u.id, u]));
      if (!socket.connected) return;
      if (!makeRoom()) return ack({ error: 'in_call_elsewhere' });
      const existing = activeCallMemberIds(groupId);
      calls.join(groupId, currentUserId, device, socket.id);
      const user = publicUser(members.get(currentUserId));
      calls.participants(groupId).forEach((p) => {
        if (p.userId !== currentUserId) notifyDevice(p.device, 'call:group-participant-joined', { groupId, user });
      });
      stopRingingElsewhere(groupId);
      await broadcastGroupCallRoster(groupId);
      ack({ ok: true, participants: existing.map((id) => publicUser(members.get(id))).filter(Boolean) });
    });

    handleCall('call:group-decline', async ({ groupId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.isGroupMember(groupId, currentUserId))) return ack({ error: 'not_member' });
      calls.stopGroupRing(groupId, currentUserId, device);
      stopRingingElsewhere(groupId);
      toOwnDevices('call:group-roster', { groupId, participantIds: activeCallMemberIds(groupId) });
      ack({ ok: true });
    });

    handleCall('call:group-leave', async ({ groupId }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (calls.leave(groupId, currentUserId, device)) {
        tellGroupCall(groupId, 'call:group-participant-left', { groupId, userId: currentUserId });
        await broadcastGroupCallRoster(groupId);
      }
      ack({ ok: true });
    });

    const inGroupCall = (groupId) => calls.participants(groupId)
      .some((p) => p.userId === currentUserId && p.device === device);

    const groupRelay = (event) => (payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const { groupId, to } = payload;
      if (!inGroupCall(groupId)) return ack({ error: 'not_in_call' });
      const target = calls.participants(groupId).find((p) => p.userId === to);
      if (target) notifyDevice(target.device, event, { ...payload, from: currentUserId });
      ack({ ok: true });
    };
    handleCall('call:group-offer', groupRelay('call:group-offer'));
    handleCall('call:group-answer', groupRelay('call:group-answer'));
    handleCall('call:group-ice-candidate', groupRelay('call:group-ice-candidate'));

    handleCall('screenshare:group-state', ({ groupId, sharing }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!inGroupCall(groupId)) return ack({ error: 'not_in_call' });
      tellGroupCall(groupId, 'screenshare:group-state', { groupId, userId: currentUserId, sharing });
      ack({ ok: true });
    });

    handleCall('call:group-mic-state', ({ groupId, muted }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!inGroupCall(groupId)) return ack({ error: 'not_in_call' });
      tellGroupCall(groupId, 'call:group-mic-state', { groupId, userId: currentUserId, muted });
      ack({ ok: true });
    });

    // --- 1:1 calls ---
    // call:incoming carries the caller's whole profile, because the person
    // being called may know nothing about them yet; every other event only
    // says who it is `from`.
    handleCall('call:invite', async ({ to }, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      if (!(await db.areFriends(currentUserId, to))) return ack({ error: 'not_friends' });
      const caller = await db.getUserById(currentUserId);
      if (!socket.connected) return;
      if (!makeRoom()) return ack({ error: 'in_call_elsewhere' });
      if (calls.busy(to)) return ack({ error: 'busy' });
      const connected = !!presence.get(to)?.size;
      if (!connected && !push.enabled) return ack({ error: 'offline' });
      const call = calls.invite({ userId: currentUserId, device }, to);
      notify(to, 'call:incoming', publicUser(caller));
      const reached = alerts.ring({ userId: to, kind: 'direct', id: currentUserId, title: caller.username, text: callText(caller) });
      if (connected) return ack({ ok: true });
      // Not waited for here: giving up has to work meanwhile.
      reached.then((any) => ack(!any && calls.withdraw(call) ? { error: 'offline' } : { ok: true }));
    });

    /** For an app just opened from the notification of a call: tells it about
     * the call again, if it is still ringing. */
    handleCall('call:pending', async (_payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const ringing = calls.ringingFor(currentUserId);
      if (!ringing) return ack({ ringing: false });
      const [caller, group] = await Promise.all([
        db.getUserById(ringing.fromId), ringing.kind === 'group' ? db.getGroupById(ringing.id).then(publicGroup) : null,
      ]);
      const now = calls.ringingFor(currentUserId);
      if (now?.kind !== ringing.kind || now.id !== ringing.id) return ack({ ringing: false });
      const from = publicUser(caller);
      const [event, payload] = group ? ['call:group-incoming', { group, from }] : ['call:incoming', from];
      socket.emit(event, isLight(socket) ? toLight(payload) : payload);
      ack({ ringing: true });
    });

    handleCall('call:accept', (payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const call = calls.answer(currentUserId, device, payload.to);
      if (!call) return ack({ error: 'call_ended' });
      toOwnDevices('call:cancelled', { from: call.from.userId, reason: 'answered' });
      notifyDevice(call.from.device, 'call:accepted', { ...payload, from: currentUserId });
      ack({ ok: true });
    });

    /** Signals of a call this server knows go to the device that is in it.
     * Others may be from a call older than the server, so they go to friends
     * everywhere; apps ignore what is not about their call. */
    const relay = (event) => async (payload, ack) => {
      if (!currentUserId) return ack({ error: 'unauthorized' });
      const { to } = payload;
      if (!calls.together(currentUserId, to) && !(await db.areFriends(currentUserId, to))) return ack({ error: 'not_friends' });
      const target = calls.route(currentUserId, device, to);
      const signal = { ...payload, from: currentUserId };
      if (target?.device) notifyDevice(target.device, event, signal);
      else if (target) notify(to, event, signal);
      ack({ ok: true });
    };

    const hangUp = (event) => {
      const pass = relay(event);
      return async (payload, ack) => {
        if (!currentUserId) return ack({ error: 'unauthorized' });
        const call = calls.finish(currentUserId, device, payload.to);
        if (!call) return pass(payload, ack);
        const { from, to, answered } = call;
        const signal = { ...payload, from: currentUserId };
        if (from.userId !== currentUserId) {
          notifyDevice(from.device, event, signal);
          if (!answered) toOwnDevices('call:cancelled', { from: from.userId, reason: 'declined' });
        } else if (answered) {
          notifyDevice(to.device, 'call:end', signal); // even if cancelled: the answer was on its way
        } else {
          notify(to.userId, 'call:cancelled', signal);
        }
        ack({ ok: true });
      };
    };

    handleCall('call:cancel', hangUp('call:cancelled'));
    handleCall('call:decline', hangUp('call:declined'));
    handleCall('call:end', hangUp('call:end'));
    handleCall('call:offer', relay('call:offer'));
    handleCall('call:answer', relay('call:answer'));
    handleCall('call:ice-candidate', relay('call:ice-candidate'));
    handleCall('call:reconnect', relay('call:reconnect'));
    handleCall('screenshare:state', relay('screenshare:state'));
    handleCall('call:mic-state', relay('call:mic-state'));

    handle('disconnect', async () => {
      setBackground(false);
      if (!currentUserId) return;
      if (!io.sockets.adapter.rooms.has(`device:${device}`)) calls.deviceGone(device);
      const left = calls.dropSocket(socket.id);
      left.forEach(({ groupId, userId }) => tellGroupCall(groupId, 'call:group-participant-left', { groupId, userId }));
      const set = presence.get(currentUserId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          presence.delete(currentUserId);
          const user = await db.getUserById(currentUserId);
          if (user) await broadcastPresence(user);
        }
      }
      for (const { groupId } of left) await broadcastGroupCallRoster(groupId);
    });
  });

  return new Promise((resolve, reject) => {
    httpServer.once('error', (err) => reject(err));
    httpServer.listen(port, host, () => resolve({ port, host }));
  });
}

module.exports = { startServer, PORT };
