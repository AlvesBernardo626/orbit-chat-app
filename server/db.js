const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { MongoClient, GridFSBucket } = require('mongodb');
const { createReads } = require('./reads');
const { cleanMedia } = require('./media');

const MAX_GROUP_MEMBERS = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const REPLY_SNIPPET = 160;
const SALT_ROUNDS = 10;
const OWNER_CODE_TTL_MS = 24 * 60 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I/L)
const SESSION_IDLE_MS = 90 * 24 * 60 * 60 * 1000;
const NO_ID = { projection: { _id: 0 } };

// Only the hash is stored, so reading the database doesn't hand out logins.
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function generateCode() {
  const chars = Array.from({ length: 16 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]);
  return chars.join('').match(/.{4}/g).join('-');
}

function pickColor(seed) {
  const palettes = [
    ['#22d3c9', '#0e7c86'],
    ['#ff9d5c', '#c2410c'],
    ['#f472b6', '#a3175e'],
    ['#a78bfa', '#5b34c9'],
    ['#fbbf24', '#b45309'],
    ['#60a5fa', '#1d4ed8'],
    ['#34d399', '#047857'],
    ['#fb7185', '#9f1239'],
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return palettes[hash % palettes.length];
}

// Records from before photos were checked may hold anything.
function withSafeImages(record) {
  if (!record) return null;
  const safe = { ...record };
  if (record.avatar) safe.avatar = cleanMedia(record.avatar) || { type: 'initials', color: pickColor(record.id) };
  if (record.banner) safe.banner = cleanMedia(record.banner) || { type: 'gradient' };
  if (record.icon) safe.icon = cleanMedia(record.icon) || { type: 'initials', color: pickColor(record.id) };
  return safe;
}

// Users are persisted permanently in MongoDB Atlas (not the app's local
// filesystem), so accounts survive redeploys of the signaling server and
// restarts/sleeps of the Render instance — only an explicit profile edit
// changes a stored record.
async function createDb(mongoUri) {
  if (!mongoUri) throw new Error('MONGODB_URI não configurada');
  const client = new MongoClient(mongoUri);
  await client.connect();
  const db = client.db('orbit');

  const users = db.collection('users');
  const friendships = db.collection('friendships');
  const messages = db.collection('messages');
  const groups = db.collection('groups');
  const sessions = db.collection('sessions');
  // Attachments live in GridFS inside the same Atlas database, so they
  // survive Render redeploys (its disk is wiped on every deploy).
  const bucket = new GridFSBucket(db, { bucketName: 'attachments' });
  const fileDocs = db.collection('attachments.files');
  const reads = createReads(db);

  await Promise.all([
    reads.init(),
    users.createIndex({ usernameLower: 1 }, { unique: true }),
    users.createIndex({ id: 1 }, { unique: true }),
    friendships.createIndex({ id: 1 }, { unique: true }),
    friendships.createIndex({ userA: 1 }),
    friendships.createIndex({ userB: 1 }),
    messages.createIndex({ id: 1 }, { unique: true }),
    messages.createIndex({ from: 1, to: 1 }),
    messages.createIndex({ groupId: 1 }),
    messages.createIndex({ from: 1, to: 1, createdAt: 1 }),
    messages.createIndex({ groupId: 1, createdAt: 1 }),
    messages.createIndex({ from: 1, clientId: 1 }, {
      unique: true, partialFilterExpression: { clientId: { $exists: true } },
    }),
    groups.createIndex({ id: 1 }, { unique: true }),
    groups.createIndex({ members: 1 }),
    sessions.createIndex({ tokenHash: 1 }, { unique: true }),
    sessions.createIndex({ userId: 1 }),
    sessions.createIndex({ lastUsedAt: 1 }, { expireAfterSeconds: SESSION_IDLE_MS / 1000 }),
    fileDocs.createIndex({ 'metadata.fileId': 1 }, { unique: true }),
  ]);

  async function generateTag(usernameLower) {
    let tag;
    let exists;
    do {
      tag = String(Math.floor(1 + Math.random() * 9999)).padStart(4, '0');
      exists = await users.findOne({ usernameLower, tag }, NO_ID);
    } while (exists);
    return tag;
  }

  // --- Accounts (username + password) ---
  function validatePassword(password) {
    return typeof password === 'string' && password.length >= 6 && password.length <= 72;
  }

  async function createAccount({ username, password }) {
    const trimmed = String(username || '').trim().slice(0, 24);
    if (trimmed.length < 2) return { error: 'invalid_username' };
    if (!validatePassword(password)) return { error: 'invalid_password' };

    const usernameLower = trimmed.toLowerCase();
    const existing = await users.findOne({ usernameLower }, NO_ID);
    if (existing) return { error: 'username_taken' };

    const tag = await generateTag(usernameLower);
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = {
      id: crypto.randomUUID(),
      username: trimmed,
      usernameLower,
      tag,
      passwordHash,
      avatar: { type: 'initials', color: pickColor(trimmed + tag) },
      banner: { type: 'gradient' },
      status: 'online',
      statusMessage: '',
      createdAt: Date.now(),
    };
    try {
      await users.insertOne(user);
    } catch (err) {
      if (err && err.code === 11000) return { error: 'username_taken' };
      throw err;
    }
    delete user._id;
    return { user };
  }

  async function authenticate({ username, password }) {
    const usernameLower = String(username || '').trim().toLowerCase();
    if (!usernameLower || !password) return { error: 'invalid_credentials' };
    const user = await users.findOne({ usernameLower });
    if (!user) return { error: 'invalid_credentials' };
    const ok = await bcrypt.compare(String(password), user.passwordHash || '');
    if (!ok) return { error: 'invalid_credentials' };
    return { user: await getUserById(user.id) };
  }

  async function checkPassword(userId, password) {
    const user = await getUserById(userId);
    return !!user && bcrypt.compare(String(password || ''), user.passwordHash || '');
  }

  // --- Password recovery ---
  // One code per user: creating another replaces it, using it consumes it.
  async function createRecoveryCode(userId, expiresAt = null) {
    const code = generateCode();
    await users.updateOne({ id: userId }, { $set: { recovery: { hash: hashToken(normalizeCode(code)), expiresAt } } });
    return code;
  }

  // For the server owner to help someone who has neither password nor code.
  async function issueRecoveryCode(username) {
    const user = await users.findOne({ usernameLower: String(username || '').trim().toLowerCase() }, NO_ID);
    if (!user) return { error: 'not_found' };
    return { user, code: await createRecoveryCode(user.id, Date.now() + OWNER_CODE_TTL_MS) };
  }

  async function resetPassword({ username, code, password }) {
    if (!validatePassword(password)) return { error: 'invalid_password' };
    const user = await users.findOne({ usernameLower: String(username || '').trim().toLowerCase() }, NO_ID);
    const recovery = user && user.recovery;
    if (!recovery || recovery.hash !== hashToken(normalizeCode(code))) return { error: 'invalid_code' };
    if (recovery.expiresAt && recovery.expiresAt < Date.now()) return { error: 'invalid_code' };
    await users.updateOne({ id: user.id }, { $set: { passwordHash: await bcrypt.hash(password, SALT_ROUNDS) } });
    await sessions.deleteMany({ userId: user.id });
    return { user: await getUserById(user.id), recoveryCode: await createRecoveryCode(user.id) };
  }

  // --- Sessions ---
  // User ids are visible to other people, so staying logged in relies on a
  // random token that only the logged-in app and this server ever see.
  async function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    await sessions.insertOne({ tokenHash: hashToken(token), userId, createdAt: now, lastUsedAt: now });
    return token;
  }

  /** Names a login session without giving away its token. */
  const sessionId = (token) => hashToken(token);

  async function getUserBySession(token) {
    if (typeof token !== 'string') return null;
    const tokenHash = hashToken(token);
    // MongoDB's TTL cleanup runs with a delay, so expiry is also checked here.
    const oldest = new Date(Date.now() - SESSION_IDLE_MS);
    const session = await sessions.findOne({ tokenHash, lastUsedAt: { $gt: oldest } }, NO_ID);
    if (!session) return null;
    await sessions.updateOne({ tokenHash }, { $set: { lastUsedAt: new Date() } });
    return getUserById(session.userId);
  }

  async function deleteSession(token) {
    if (typeof token === 'string') await sessions.deleteOne({ tokenHash: hashToken(token) });
  }

  // How to alert the phone of a session. Kept in the session itself, so
  // whatever ends the login ends the alerts too.
  async function setPushId(tokenHash, pushId) {
    if (pushId) await forgetPushIds([pushId]); // the same phone, under another login
    await sessions.updateOne({ tokenHash }, { $set: { pushId } });
  }

  async function pushIds(userId) {
    const oldest = new Date(Date.now() - SESSION_IDLE_MS);
    const found = await sessions.find({ userId, pushId: { $ne: null }, lastUsedAt: { $gt: oldest } }, NO_ID).toArray();
    return found.map((session) => ({ device: session.tokenHash, pushId: session.pushId }));
  }

  async function forgetPushIds(ids) {
    await sessions.updateMany({ pushId: { $in: ids } }, { $set: { pushId: null } });
  }

  async function getUserById(id) {
    return withSafeImages(await users.findOne({ id }, NO_ID));
  }

  async function getUserByUsernameTag(username, tag) {
    const usernameLower = String(username || '').trim().toLowerCase();
    return withSafeImages(await users.findOne({ usernameLower, tag }, NO_ID));
  }

  async function updateUserProfile(id, { avatar, banner, statusMessage, username, tag, profileColor }) {
    const current = await getUserById(id);
    if (!current) return { error: 'not_found' };
    const patch = {};
    if (avatar !== undefined) patch.avatar = cleanMedia(avatar);
    if (banner !== undefined) patch.banner = cleanMedia(banner);
    if (patch.avatar === null || patch.banner === null) return { error: 'invalid_image' };
    if (statusMessage !== undefined) patch.statusMessage = String(statusMessage).slice(0, 140);
    if (username !== undefined) patch.username = String(username).trim().slice(0, 24);
    if (profileColor !== undefined) {
      if (profileColor !== null && !/^#[0-9a-f]{6}$/i.test(String(profileColor))) return { error: 'invalid_color' };
      patch.profileColor = profileColor;
    }

    let paddedTag = current.tag;
    if (tag !== undefined) {
      const cleanTag = String(tag).trim();
      if (!/^\d{1,4}$/.test(cleanTag)) return { error: 'invalid_tag' };
      paddedTag = cleanTag.padStart(4, '0');
      patch.tag = paddedTag;
    }

    if (patch.username !== undefined) {
      const finalUsernameLower = patch.username.toLowerCase();
      if (finalUsernameLower !== current.usernameLower) {
        const clash = await users.findOne({ id: { $ne: id }, usernameLower: finalUsernameLower }, NO_ID);
        if (clash) return { error: 'username_taken' };
      }
      patch.usernameLower = finalUsernameLower;
    }

    await users.updateOne({ id }, { $set: patch });
    return { user: await getUserById(id) };
  }

  async function updateUserStatus(id, status) {
    await users.updateOne({ id }, { $set: { status } });
    return getUserById(id);
  }

  async function friendshipBetween(userIdA, userIdB) {
    return friendships.findOne({
      $or: [
        { userA: userIdA, userB: userIdB },
        { userA: userIdB, userB: userIdA },
      ],
    }, NO_ID);
  }

  async function createFriendRequest(fromId, toUsername, toTag) {
    const target = await getUserByUsernameTag(toUsername, toTag);
    if (!target) return { error: 'not_found' };
    if (target.id === fromId) return { error: 'self' };
    const existing = await friendshipBetween(fromId, target.id);
    if (existing) {
      return { error: existing.status === 'accepted' ? 'already_friends' : 'already_pending' };
    }
    const friendship = {
      id: crypto.randomUUID(),
      userA: fromId,
      userB: target.id,
      requestedBy: fromId,
      status: 'pending',
      createdAt: Date.now(),
    };
    await friendships.insertOne(friendship);
    delete friendship._id;
    return { friendship, target };
  }

  async function respondFriendRequest(friendshipId, userId, accept) {
    const friendship = await friendships.findOne({ id: friendshipId }, NO_ID);
    if (!friendship) return { error: 'not_found' };
    if (friendship.userB !== userId && friendship.userA !== userId) return { error: 'forbidden' };
    if (friendship.requestedBy === userId) return { error: 'forbidden' };
    if (accept) {
      await friendships.updateOne({ id: friendshipId }, { $set: { status: 'accepted' } });
    } else {
      await friendships.deleteOne({ id: friendshipId });
    }
    return { friendship: await friendships.findOne({ id: friendshipId }, NO_ID) };
  }

  async function removeFriend(userId, friendId) {
    await friendships.deleteMany({
      $or: [
        { userA: userId, userB: friendId },
        { userA: friendId, userB: userId },
      ],
    });
  }

  async function listFriends(userId) {
    const rows = await friendships.find({
      status: 'accepted',
      $or: [{ userA: userId }, { userB: userId }],
    }, NO_ID).toArray();
    const others = await Promise.all(rows.map(async (f) => {
      const otherId = f.userA === userId ? f.userB : f.userA;
      const other = await getUserById(otherId);
      return other ? { ...other, friendshipId: f.id } : null;
    }));
    return others.filter(Boolean);
  }

  async function listPendingIncoming(userId) {
    const rows = await friendships.find({
      status: 'pending',
      requestedBy: { $ne: userId },
      $or: [{ userA: userId }, { userB: userId }],
    }, NO_ID).toArray();
    const others = await Promise.all(rows.map(async (f) => {
      const otherId = f.userA === userId ? f.userB : f.userA;
      const other = await getUserById(otherId);
      return other ? { ...other, friendshipId: f.id } : null;
    }));
    return others.filter(Boolean);
  }

  async function listPendingOutgoing(userId) {
    const rows = await friendships.find({ status: 'pending', requestedBy: userId }, NO_ID).toArray();
    const others = await Promise.all(rows.map(async (f) => {
      const otherId = f.userA === userId ? f.userB : f.userA;
      const other = await getUserById(otherId);
      return other ? { ...other, friendshipId: f.id } : null;
    }));
    return others.filter(Boolean);
  }

  async function areFriends(userIdA, userIdB) {
    const f = await friendshipBetween(userIdA, userIdB);
    return !!(f && f.status === 'accepted');
  }

  // --- Attachments ---
  async function saveFile(uploaderId, { name, type, data }) {
    if (!Buffer.isBuffer(data) || data.length === 0) return { error: 'invalid_file' };
    if (data.length > MAX_FILE_BYTES) return { error: 'too_large' };
    const fileId = crypto.randomBytes(16).toString('hex');
    const meta = {
      id: fileId,
      name: String(name || 'arquivo').slice(0, 180),
      type: String(type || 'application/octet-stream').slice(0, 100),
      size: data.length,
    };
    await new Promise((resolve, reject) => {
      const upload = bucket.openUploadStream(meta.name, {
        metadata: { fileId, uploaderId, type: meta.type, size: meta.size, createdAt: Date.now() },
      });
      upload.once('finish', resolve);
      upload.once('error', reject);
      upload.end(data);
    });
    return { file: meta };
  }

  async function getFile(fileId) {
    const doc = await fileDocs.findOne({ 'metadata.fileId': String(fileId) });
    if (!doc) return null;
    return {
      name: doc.filename,
      type: doc.metadata.type,
      size: doc.length,
      stream: () => bucket.openDownloadStream(doc._id),
    };
  }

  // Only files the sender uploaded themselves can be attached to a message.
  async function resolveAttachments(uploaderId, ids) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const wanted = [...new Set(ids.map(String))].slice(0, MAX_ATTACHMENTS);
    const docs = await fileDocs.find({ 'metadata.fileId': { $in: wanted }, 'metadata.uploaderId': uploaderId }).toArray();
    const byId = new Map(docs.map((d) => [d.metadata.fileId, d]));
    return wanted.filter((id) => byId.has(id)).map((id) => {
      const d = byId.get(id);
      return { id, name: d.filename, type: d.metadata.type, size: d.length };
    });
  }

  async function deleteFiles(fileIds) {
    if (!fileIds.length) return;
    const docs = await fileDocs.find({ 'metadata.fileId': { $in: fileIds } }, { projection: { _id: 1 } }).toArray();
    await Promise.all(docs.map((d) => bucket.delete(d._id).catch(() => {})));
  }

  // --- Messages (DMs and groups share one collection) ---
  // A reply stores a small snapshot of the original, so it still reads fine
  // even if the original is edited later.
  async function buildReply(replyToId, scope) {
    if (!replyToId) return null;
    const original = await messages.findOne({ id: String(replyToId), ...scope }, NO_ID);
    if (!original) return null;
    return {
      id: original.id,
      from: original.from,
      text: String(original.text || '').slice(0, REPLY_SNIPPET),
      attachmentCount: (original.attachments || []).length,
    };
  }

  function dmScope(userIdA, userIdB) {
    return { $or: [{ from: userIdA, to: userIdB }, { from: userIdB, to: userIdA }] };
  }

  // The app repeats a request whose answer was lost with the connection; the
  // clientId it chose tells a repeat from a new message with the same text.
  async function sentBefore(from, clientId) {
    const message = clientId && await messages.findOne({ from, clientId }, NO_ID);
    return message ? { message, repeated: true } : null;
  }

  async function createMessage(base, scope, { text, replyToId, attachmentIds, mentions, mentionAll, clientId }) {
    const before = await sentBefore(base.from, clientId);
    if (before) return before;
    const attachments = await resolveAttachments(base.from, attachmentIds);
    const trimmed = String(text || '').trim().slice(0, 4000);
    if (!trimmed && attachments.length === 0) return { error: 'empty' };
    const message = {
      id: crypto.randomUUID(),
      ...base,
      text: trimmed,
      createdAt: Date.now(),
    };
    const replyTo = await buildReply(replyToId, scope);
    if (replyTo) message.replyTo = replyTo;
    if (attachments.length) message.attachments = attachments;
    if (mentions && mentions.length) message.mentions = mentions;
    if (mentionAll) message.mentionAll = true;
    if (clientId) message.clientId = clientId;
    try {
      await messages.insertOne(message);
    } catch (err) {
      const twin = err && err.code === 11000 && await sentBefore(base.from, clientId);
      if (twin) return twin;
      throw err;
    }
    delete message._id;
    return { message };
  }

  async function addMessage(fromId, toId, content) {
    return createMessage({ from: fromId, to: toId }, dmScope(fromId, toId), content);
  }

  async function getConversation(userIdA, userIdB, limit = 200) {
    const all = await messages.find(dmScope(userIdA, userIdB), NO_ID).sort({ createdAt: 1 }).toArray();
    return all.slice(-limit);
  }

  async function lastMessageWith(userIdA, userIdB) {
    return latest(dmScope(userIdA, userIdB));
  }

  async function latest(scope) {
    const [message] = await messages.find(scope, NO_ID).sort({ createdAt: -1 }).limit(1).toArray();
    return message || null;
  }

  // --- Conversation list and unread counts ---
  function unreadIn(userId, type, id, upTo) {
    const others = type === 'dm' ? { from: id, to: userId } : { groupId: id, from: { $ne: userId } };
    return reads.summary(userId, `${type}:${id}`, others, upTo);
  }

  async function listConversations(userId) {
    const [friends, joined] = await Promise.all([listFriends(userId), listGroupsForUser(userId)]);
    // Counts only up to lastMessage: the app adds what arrives after it.
    const entry = async (type, id, finding) => {
      const lastMessage = await finding;
      const counts = lastMessage ? await unreadIn(userId, type, id, lastMessage.createdAt) : { unread: 0, mentioned: false };
      return { type, id, lastMessage, ...counts };
    };
    return Promise.all([
      ...friends.map((f) => entry('dm', f.id, lastMessageWith(userId, f.id))),
      ...joined.map((g) => entry('group', g.id, latest({ groupId: g.id }))),
    ]);
  }

  async function markConversationRead(userId, type, id, upTo) {
    await reads.markRead(userId, `${type}:${id}`, upTo);
    return unreadIn(userId, type, id);
  }

  // People who join a group later aren't behind on what was said before.
  async function startReading(groupId, memberIds) {
    await Promise.all(memberIds.map((id) => reads.markRead(id, `group:${groupId}`, Date.now())));
  }

  async function getMessage(id) {
    return messages.findOne({ id: String(id) }, NO_ID);
  }

  // Shared by DM and group messages — both live in the same collection,
  // distinguished only by having `to` vs `groupId` set.
  async function editMessage(id, userId, text, { mentions, mentionAll } = {}) {
    const message = await messages.findOne({ id }, NO_ID);
    if (!message) return { error: 'not_found' };
    if (message.from !== userId) return { error: 'forbidden' };
    const trimmed = String(text || '').trim().slice(0, 4000);
    if (!trimmed && !(message.attachments || []).length) return { error: 'empty' };
    const set = { text: trimmed, editedAt: Date.now(), mentions: mentions || [], mentionAll: !!mentionAll };
    await messages.updateOne({ id }, { $set: set });
    return { message: await messages.findOne({ id }, NO_ID) };
  }

  async function createGroup(creatorId, name, memberIds) {
    const uniqueMembers = [...new Set(memberIds)];
    if (uniqueMembers.length < 2) return { error: 'need_more_members' };
    if (uniqueMembers.length > MAX_GROUP_MEMBERS) return { error: 'too_many_members' };
    const id = crypto.randomUUID();
    const group = {
      id,
      name: (name && name.trim().slice(0, 40)) || 'Novo grupo',
      icon: { type: 'initials', color: pickColor(id) },
      members: uniqueMembers,
      createdBy: creatorId,
      createdAt: Date.now(),
    };
    await groups.insertOne(group);
    delete group._id;
    await startReading(id, uniqueMembers);
    return { group };
  }

  async function getGroupById(id) {
    return withSafeImages(await groups.findOne({ id }, NO_ID));
  }

  async function isGroupMember(groupId, userId) {
    const group = await getGroupById(groupId);
    return !!(group && group.members.includes(userId));
  }

  async function updateGroup(id, { name, icon }) {
    const patch = {};
    if (name !== undefined) patch.name = name.trim().slice(0, 40) || 'Novo grupo';
    if (icon !== undefined) patch.icon = cleanMedia(icon);
    if (patch.icon === null) return { error: 'invalid_image' };
    await groups.updateOne({ id }, { $set: patch });
    return getGroupById(id);
  }

  async function addGroupMembers(groupId, newMemberIds) {
    const group = await getGroupById(groupId);
    if (!group) return { error: 'not_found' };
    const merged = [...new Set([...group.members, ...newMemberIds])];
    if (merged.length > MAX_GROUP_MEMBERS) return { error: 'too_many_members' };
    await startReading(groupId, merged.filter((id) => !group.members.includes(id)));
    await groups.updateOne({ id: groupId }, { $set: { members: merged } });
    return { group: await getGroupById(groupId) };
  }

  async function listGroupsForUser(userId) {
    return (await groups.find({ members: userId }, NO_ID).toArray()).map(withSafeImages);
  }

  async function addGroupMessage(groupId, fromId, content) {
    return createMessage({ groupId, from: fromId }, { groupId }, content);
  }

  async function getGroupConversation(groupId, limit = 200) {
    const all = await messages.find({ groupId }, NO_ID).sort({ createdAt: 1 }).toArray();
    return all.slice(-limit);
  }

  // Only the group's creator can delete it — any member can leave the
  // conversation view aside, but wiping it for everyone else is scoped to
  // whoever made it, same as most chat apps.
  async function deleteGroup(groupId, userId) {
    const group = await getGroupById(groupId);
    if (!group) return { error: 'not_found' };
    if (group.createdBy !== userId) return { error: 'forbidden' };
    const withFiles = await messages.find({ groupId, attachments: { $exists: true } }, NO_ID).toArray();
    await groups.deleteOne({ id: groupId });
    await messages.deleteMany({ groupId });
    await reads.forget(`group:${groupId}`);
    await deleteFiles(withFiles.flatMap((m) => m.attachments.map((a) => a.id)));
    return { group };
  }

  return {
    close: () => client.close(),
    createAccount,
    authenticate,
    checkPassword,
    createRecoveryCode,
    issueRecoveryCode,
    resetPassword,
    createSession,
    getUserBySession,
    sessionId,
    deleteSession,
    setPushId,
    pushIds,
    forgetPushIds,
    getUserById,
    getUserByUsernameTag,
    updateUserProfile,
    updateUserStatus,
    createFriendRequest,
    respondFriendRequest,
    removeFriend,
    listFriends,
    listPendingIncoming,
    listPendingOutgoing,
    areFriends,
    saveFile,
    getFile,
    getMessage,
    addMessage,
    getConversation,
    lastMessageWith,
    listConversations,
    markConversationRead,
    editMessage,
    createGroup,
    getGroupById,
    isGroupMember,
    updateGroup,
    addGroupMembers,
    listGroupsForUser,
    addGroupMessage,
    getGroupConversation,
    deleteGroup,
  };
}

module.exports = { createDb, MAX_GROUP_MEMBERS, MAX_FILE_BYTES };
