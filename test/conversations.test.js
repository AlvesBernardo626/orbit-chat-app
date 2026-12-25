const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, connect, call, register, befriend, pause, record } = require('./helpers/server');

const DAY_MS = 24 * 60 * 60 * 1000;
let server;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

let round = 0;
/** Two friends; ana is on two devices. */
async function people() {
  round += 1;
  const ana = open();
  const ana2 = open();
  const bia = open();
  const { user: anaUser, token } = await register(ana, `ana${round}`);
  const { user: biaUser } = await register(bia, `bia${round}`);
  await call(ana2, 'auth:session', { token });
  await befriend(ana, bia, biaUser);
  return { ana, ana2, bia, anaId: anaUser.id, biaId: biaUser.id };
}

const say = (socket, to, text, extra) => call(socket, 'message:send', { to, text, ...extra });
const sayIn = (socket, groupId, text, extra) => call(socket, 'group:message:send', { groupId, text, ...extra });

async function conversation(socket, id) {
  const { conversations } = await call(socket, 'conversations:list');
  return conversations.find((c) => c.id === id);
}

test('the list brings the last message and the unread count of each conversation', async () => {
  const { ana, bia, anaId, biaId } = await people();
  await say(bia, anaId, 'um');
  await pause(5);
  await say(bia, anaId, 'dois');
  const seen = await conversation(ana, biaId);
  assert.equal(seen.type, 'dm');
  assert.equal(seen.unread, 2);
  assert.equal(seen.mentioned, false);
  assert.equal(seen.lastMessage.text, 'dois');
  assert.equal((await conversation(bia, anaId)).unread, 0);
});

test('friends and groups without messages are listed too', async () => {
  const { ana, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  assert.deepEqual(await conversation(ana, biaId), { type: 'dm', id: biaId, lastMessage: null, unread: 0, mentioned: false });
  assert.deepEqual(await conversation(ana, group.id), { type: 'group', id: group.id, lastMessage: null, unread: 0, mentioned: false });
});

test('reading on one device clears the count on the other', async () => {
  const { ana, ana2, bia, anaId, biaId } = await people();
  const { message } = await say(bia, anaId, 'oi');
  const [here, there] = [record(ana), record(ana2)];
  const res = await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo: message.createdAt });
  assert.equal(res.unread, 0);
  assert.deepEqual(await there.of('conversation:read'), [{ type: 'dm', id: biaId, unread: 0, mentioned: false }]);
  assert.deepEqual(await here.of('conversation:read'), []);
  assert.equal((await conversation(ana2, biaId)).unread, 0);
});

test('reading up to a message keeps the later ones unread', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const { message } = await say(bia, anaId, 'um');
  await pause(5);
  await say(bia, anaId, 'dois');
  assert.equal((await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo: message.createdAt })).unread, 1);
});

test('the read mark never goes back nor into the future', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const { message } = await say(bia, anaId, 'um');
  await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo: message.createdAt });
  assert.equal((await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo: 1 })).unread, 0);
  await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo: Date.now() + DAY_MS });
  await pause(5);
  await say(bia, anaId, 'dois');
  assert.equal((await conversation(ana, biaId)).unread, 1);
});

test('a read mark that is not a time is refused', async () => {
  const { ana, biaId } = await people();
  for (const upTo of [undefined, '5', NaN, { $gt: 0 }]) {
    assert.equal((await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo })).error, 'invalid_request');
  }
});

test('what existed before the change counts as read', async () => {
  const { ana, bia, anaId, biaId } = await people();
  await say(bia, anaId, 'antiga');
  await pause(5);
  const since = server.collection('settings').docs.find((d) => d.id === 'unreadSince');
  const original = since.at;
  since.at = Date.now();
  try {
    assert.equal((await conversation(ana, biaId)).unread, 0);
  } finally {
    since.at = original;
  }
});

test('answering counts as having read, so older apps stay right', async () => {
  const { ana, bia, anaId, biaId } = await people();
  await say(bia, anaId, 'oi');
  await pause(5);
  await say(ana, biaId, 'oi!');
  assert.equal((await conversation(ana, biaId)).unread, 0);
});

test('someone added to a group starts with nothing unread', async () => {
  const { ana, bia, biaId } = await people();
  const caio = open();
  const { user: caioUser } = await register(caio, `caio${round}`);
  await befriend(ana, caio, caioUser);
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  await pause(5);
  for (const text of ['1', '2', '3']) await sayIn(bia, group.id, text);
  await pause(5);
  await call(ana, 'group:add-members', { groupId: group.id, memberIds: [caioUser.id] });
  assert.equal((await conversation(caio, group.id)).unread, 0);
  assert.equal((await conversation(ana, group.id)).unread, 3);
  await pause(5);
  await sayIn(bia, group.id, '4');
  assert.equal((await conversation(caio, group.id)).unread, 1);
});

test('a message sent on one device reaches the other as message:own', async () => {
  const { ana, ana2, bia, biaId } = await people();
  const [here, there, friend] = [record(ana), record(ana2), record(bia)];
  const { message } = await say(ana, biaId, 'oi');
  assert.deepEqual(await there.of('message:own'), [{ message }]);
  assert.deepEqual(await there.of('message:receive'), []);
  assert.deepEqual(await here.of('message:own'), []);
  assert.deepEqual(await friend.of('message:receive'), [message]);
});

test('a group message reaches the other devices of the author as message:own', async () => {
  const { ana, ana2, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  const there = record(ana2);
  const { message } = await sayIn(ana, group.id, 'oi');
  assert.deepEqual(await there.of('message:own'), [{ message }]);
  assert.deepEqual(await there.of('group:message:receive'), []);
});

test('an edit reaches the other devices of the author as message:own', async () => {
  const { ana, ana2, biaId } = await people();
  const { message } = await say(ana, biaId, 'oi');
  await pause(80); // the first message:own is not what is being tested
  const there = record(ana2);
  await call(ana, 'message:edit', { id: message.id, text: 'olá' });
  assert.deepEqual((await there.of('message:own')).map((p) => p.message.text), ['olá']);
});

test('sending the same clientId twice delivers one message', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const friend = record(bia);
  const first = await say(ana, biaId, 'oi', { clientId: 'c1' });
  const second = await say(ana, biaId, 'oi', { clientId: 'c1' });
  assert.equal(second.message.id, first.message.id);
  assert.equal((await friend.of('message:receive')).length, 1);
  assert.equal((await call(bia, 'messages:history', { withUserId: anaId })).messages.length, 1);
});

test('a clientId of someone else does not return their message', async () => {
  const { ana, bia, anaId, biaId } = await people();
  await say(ana, biaId, 'segredo', { clientId: 'c2' });
  const { message } = await say(bia, anaId, 'oi', { clientId: 'c2' });
  assert.equal(message.text, 'oi');
});

test('a clientId that is not a short text is refused', async () => {
  const { ana, biaId } = await people();
  for (const clientId of [{ $ne: null }, 'x'.repeat(65)]) {
    assert.equal((await say(ana, biaId, 'oi', { clientId })).error, 'invalid_request');
  }
});

test('a mention in an unread message is reported', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const { message } = await say(bia, anaId, '@ana', { mentions: [anaId] });
  assert.equal((await conversation(ana, biaId)).mentioned, true);
  await call(ana, 'conversation:read', { type: 'dm', id: biaId, upTo: message.createdAt });
  assert.equal((await conversation(ana, biaId)).mentioned, false);
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  await pause(5);
  await sayIn(bia, group.id, '@todos', { mentionAll: true });
  assert.equal((await conversation(ana, group.id)).mentioned, true);
});

test('only members can mark a group as read', async () => {
  const { ana, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  const eva = open();
  await register(eva, `eva${round}`);
  assert.equal((await call(eva, 'conversation:read', { type: 'group', id: group.id, upTo: 1 })).error, 'not_member');
});

test('deleting a group forgets who read it', async () => {
  const { ana, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  const marks = () => server.collection('reads').docs.filter((d) => d.key === `group:${group.id}`).length;
  assert.equal(marks(), 2);
  await call(ana, 'group:delete', { groupId: group.id });
  assert.equal(marks(), 0);
});

test('profile, status and friend requests reach the other devices of the same person', async () => {
  const { ana, ana2 } = await people();
  const { user: evaUser } = await register(open(), `eva${round}x`);
  const [here, there] = [record(ana), record(ana2)];
  await call(ana, 'profile:update', { statusMessage: 'viajando' });
  await call(ana, 'status:update', { status: 'invisible' });
  await call(ana, 'friend:request', { username: evaUser.username, tag: evaUser.tag });
  const updates = await there.of('account:updated');
  assert.equal(updates[0].user.statusMessage, 'viajando');
  assert.equal(updates[1].user.status, 'invisible');
  assert.equal((await there.of('friend:updated')).length, 1);
  assert.deepEqual(await here.of('account:updated'), []);
});

test('an app that reports what it read is not taken to have read more by answering', async () => {
  const { ana, bia, anaId, biaId } = await people();
  await say(bia, anaId, 'oi');
  await pause(5);
  await say(ana, biaId, 'arquivo', { tellsReads: true });
  assert.equal((await conversation(ana, biaId)).unread, 1);
});

test('answering from an older app clears the count on the other devices', async () => {
  const { ana, ana2, bia, anaId, biaId } = await people();
  await say(bia, anaId, 'oi');
  await pause(5);
  const there = record(ana2);
  await say(ana, biaId, 'oi!');
  assert.deepEqual(await there.of('conversation:read'), [{ type: 'dm', id: biaId, unread: 0, mentioned: false }]);
});

test('failing to note what was read does not stop a message', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const reads = server.collection('reads');
  const { updateOne } = reads;
  const friend = record(bia);
  reads.updateOne = async () => { throw new Error('banco fora'); };
  try {
    assert.equal((await say(ana, biaId, 'oi')).ok, true);
    assert.equal((await friend.of('message:receive')).length, 1);
  } finally {
    reads.updateOne = updateOne;
  }
  const { messages } = await call(bia, 'messages:history', { withUserId: anaId });
  assert.equal(messages.length, 1);
});

test('a message that arrives while the list is made is not both counted and announced as new', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const { message: first } = await say(bia, anaId, 'um');
  await pause(5);
  // "dois" arrives right after the list looked for the last message.
  const messages = server.collection('messages');
  const { countDocuments } = messages;
  messages.countDocuments = async (query) => {
    messages.countDocuments = countDocuments;
    await say(bia, anaId, 'dois');
    return messages.countDocuments(query);
  };
  const seen = await conversation(ana, biaId);
  assert.equal(seen.lastMessage.id, first.id);
  assert.equal(seen.unread, 1);
});
