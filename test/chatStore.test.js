const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { startTestServer, connect, call, register, befriend, pause } = require('./helpers/server');

let server;
let createApi;
let createChatStore;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };

before(async () => {
  server = await startTestServer();
  ({ createApi } = await import('../shared/client/api.js'));
  ({ createChatStore } = await import('../shared/client/chatStore.js'));
});
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

async function until(check, what = 'a condição') {
  for (let i = 0; i < 150; i++) {
    if (check()) return;
    await pause(10);
  }
  assert.fail(`${what} não aconteceu`);
}

function appOn(socket, token, myId) {
  const { connection, emit, on } = createApi(socket);
  connection.setToken(token);
  const chat = createChatStore({ emit, on, getMyId: () => myId });
  connection.onRestored(() => chat.load());
  return { socket, chat, emit };
}

let round = 0;
/** ana uses the app under test, with another device; bia is her friend. */
async function people() {
  round += 1;
  const [first, ana2, bia] = [open(), open(), open()];
  const { user: anaUser, token } = await register(first, `ana${round}`);
  const { user: biaUser } = await register(bia, `bia${round}`);
  await call(ana2, 'auth:session', { token });
  await befriend(first, bia, biaUser);
  const app = appOn(first, token, anaUser.id);
  const dm = `dm:${biaUser.id}`;
  return { ...app, ana2, bia, anaId: anaUser.id, biaId: biaUser.id, dm, conv: (key = dm) => app.chat.get().conversations[key] };
}

const say = (socket, to, text) => call(socket, 'message:send', { to, text });
const unreadOnServer = async (socket, id) => (
  (await call(socket, 'conversations:list')).conversations.find((c) => c.id === id).unread);
const texts = (conv) => conv.messages.map((m) => m.text);

test('the list is ready after loading, without the histories', async () => {
  const { chat, bia, anaId, conv, dm } = await people();
  await say(bia, anaId, 'oi');
  assert.equal(chat.get().ready, false);
  await chat.load();
  assert.equal(chat.get().ready, true);
  assert.equal(conv().key, dm);
  assert.equal(conv().type, 'dm');
  assert.equal(conv().unread, 1);
  assert.equal(conv().messages, null);
  assert.equal(conv().lastMessage.text, 'oi');
});

test('an incoming message raises the count and moves the conversation', async () => {
  const { chat, bia, anaId, conv } = await people();
  await chat.load();
  const before1 = chat.get();
  let changes = 0;
  chat.subscribe(() => { changes += 1; });
  await call(bia, 'message:send', { to: anaId, text: '@ana', mentions: [anaId] });
  await until(() => conv().unread === 1);
  assert.equal(conv().mentioned, true);
  assert.equal(conv().lastMessage.text, '@ana');
  assert.ok(changes > 0);
  assert.notEqual(chat.get(), before1, 'as telas comparam o objeto para saber que mudou');
});

test('a message in the conversation being viewed is marked as read on the server', async () => {
  const { chat, bia, anaId, biaId, ana2, conv, dm } = await people();
  await say(bia, anaId, 'antes');
  await chat.load();
  await chat.open(dm);
  chat.setViewing(dm);
  assert.equal(conv().unread, 0);
  await say(bia, anaId, 'depois');
  await until(() => texts(conv()).length === 2);
  await pause(80);
  assert.equal(conv().unread, 0);
  assert.equal(await unreadOnServer(ana2, biaId), 0);
});

test('a message arriving with no conversation in view stays unread, even if it is open', async () => {
  const { chat, bia, anaId, biaId, ana2, conv, dm } = await people();
  await chat.load();
  await chat.open(dm);
  chat.setViewing(dm);
  chat.setViewing(null); // screen locked, or another window in front
  await say(bia, anaId, 'oi');
  await until(() => conv().unread === 1);
  assert.deepEqual(texts(conv()), ['oi']);
  assert.equal(await unreadOnServer(ana2, biaId), 1);
  chat.setViewing(dm);
  assert.equal(conv().unread, 0);
  await pause(80);
  assert.equal(await unreadOnServer(ana2, biaId), 0);
});

test('a conversation whose history did not load is not taken as read', async () => {
  const { chat, bia, anaId, biaId, ana2, conv, dm } = await people();
  await say(bia, anaId, 'oi');
  await chat.load();
  chat.setViewing(dm);
  await pause(50);
  assert.equal(conv().unread, 1);
  assert.equal(await unreadOnServer(ana2, biaId), 1);
  await chat.open(dm);
  assert.equal(conv().unread, 0);
});

/** A store fed by hand, to choose the order in which things arrive. */
function byHand() {
  const handlers = {};
  const asked = [];
  const chat = createChatStore({
    emit: (event, payload) => new Promise((resolve, reject) => { asked.push({ event, payload, resolve, reject }); }),
    on: (event, handler) => { handlers[event] = handler; },
    getMyId: () => 'me',
    wait: () => pause(5),
  });
  return { chat, asked, push: (event, payload) => handlers[event](payload) };
}
const message = (id, createdAt, extra) => ({ id, from: 'bia', to: 'me', text: id, createdAt, ...extra });
const listed = (lastMessage, unread) => ({ conversations: [{ type: 'dm', id: 'bia', lastMessage, unread, mentioned: false }] });

test('a message that arrives while the list loads is neither lost nor counted twice', async () => {
  for (const [name, last, unread] of [['lista de antes', null, 0], ['lista de depois', message('m1', 10), 1]]) {
    const { chat, asked, push } = byHand();
    const loading = chat.load();
    push('message:receive', message('m1', 10));
    asked[0].resolve(listed(last, unread));
    await loading;
    const conv = chat.get().conversations['dm:bia'];
    assert.equal(conv.unread, 1, name);
    assert.equal(conv.lastMessage.id, 'm1', name);
  }
});

test('a message that arrives while the history loads is neither lost nor doubled', async () => {
  for (const history of [[message('m1', 10)], [message('m1', 10), message('m2', 20)]]) {
    const { chat, asked, push } = byHand();
    const loading = chat.load();
    asked[0].resolve(listed(message('m1', 10), 1));
    await loading;
    const opening = chat.open('dm:bia');
    push('message:receive', message('m2', 20));
    asked[1].resolve({ messages: history });
    await opening;
    assert.deepEqual(chat.get().conversations['dm:bia'].messages.map((m) => m.id), ['m1', 'm2']);
  }
});

test('my message from another device does not hide an answer that came after it', async () => {
  const { chat, asked, push } = byHand();
  const loading = chat.load();
  push('message:own', { message: message('m1', 10, { from: 'me', to: 'bia' }) });
  push('message:receive', message('m2', 20));
  asked[0].resolve(listed(message('m2', 20), 1));
  await loading;
  assert.equal(chat.get().conversations['dm:bia'].unread, 1);
});

test('a history lost with the connection comes with the next load', async () => {
  const { chat, asked } = byHand();
  const opening = chat.open('dm:bia');
  asked[0].reject(new Error('disconnected'));
  await assert.rejects(opening);
  const loading = chat.load();
  asked[1].resolve(listed(message('m1', 10), 1));
  await pause(5);
  asked[2].resolve({ messages: [message('m1', 10)] });
  await loading;
  await chat.open('dm:bia');
  assert.equal(chat.get().conversations['dm:bia'].messages.length, 1);
});

test('opening twice asks for the history once, and a failure can be tried again', async () => {
  const { chat, asked } = byHand();
  const [one, two] = [chat.open('dm:bia'), chat.open('dm:bia')];
  assert.equal(asked.length, 1);
  asked[0].reject(new Error('server_error'));
  await assert.rejects(one);
  await assert.rejects(two);
  const again = chat.open('dm:bia');
  asked[1].resolve({ messages: [] });
  await again;
  await chat.open('dm:bia');
  assert.equal(asked.length, 2);
});

test('sending adds the message once and settles the conversation', async () => {
  const { chat, bia, anaId, conv, dm } = await people();
  await say(bia, anaId, 'oi');
  await chat.load();
  await chat.open(dm);
  chat.setViewing(dm);
  const sent = await chat.send(dm, { text: 'tudo bem?' });
  assert.equal(sent.text, 'tudo bem?');
  assert.deepEqual(texts(conv()), ['oi', 'tudo bem?']);
  assert.equal(conv().unread, 0);
});

test('a refused message reports the reason', async () => {
  const { chat, dm } = await people();
  await chat.load();
  await assert.rejects(chat.send(dm, { text: '  ' }), { message: 'empty' });
});

test('a message sent while the connection drops is delivered once', { timeout: 8000 }, async () => {
  const { chat, socket, bia, anaId, conv, dm } = await people();
  await chat.load();
  await chat.open(dm);
  // The server gets it, but the answer is lost with the connection.
  const dropped = once(socket, 'disconnect');
  const sending = chat.send(dm, { text: 'chegou?' });
  bia.once('message:receive', () => socket.io.engine.close());
  await dropped;
  const sent = await sending;
  await pause(100);
  const { messages } = await call(bia, 'messages:history', { withUserId: anaId });
  assert.deepEqual(messages.map((m) => m.id), [sent.id]);
  assert.deepEqual(texts(conv()), ['chegou?']);
});

test('sending and editing on another device show up here', async () => {
  const { chat, ana2, bia, anaId, biaId, conv, dm } = await people();
  await say(bia, anaId, 'oi');
  await chat.load();
  await chat.open(dm);
  assert.equal(conv().unread, 1);
  const { message: sent } = await say(ana2, biaId, 'oi!');
  await until(() => texts(conv()).length === 2);
  assert.equal(conv().unread, 0);
  await say(bia, anaId, 'e aí');
  await until(() => conv().unread === 1);
  await call(ana2, 'message:edit', { id: sent.id, text: 'olá!' });
  await until(() => texts(conv())[1] === 'olá!');
  assert.equal(conv().unread, 1, 'editar não é ler');
  assert.equal(conv().lastMessage.text, 'e aí');
});

test('reading on another device clears the count here', async () => {
  const { chat, ana2, bia, anaId, biaId, conv } = await people();
  const { message: sent } = await say(bia, anaId, 'oi');
  await chat.load();
  await call(ana2, 'conversation:read', { type: 'dm', id: biaId, upTo: sent.createdAt });
  await until(() => conv().unread === 0);
});

test('an edit by a friend changes the message and the preview', async () => {
  const { chat, bia, anaId, conv, dm } = await people();
  const { message: sent } = await say(bia, anaId, 'oi');
  await chat.load();
  await chat.open(dm);
  await call(bia, 'message:edit', { id: sent.id, text: 'olá' });
  await until(() => texts(conv())[0] === 'olá');
  assert.equal(conv().lastMessage.text, 'olá');
  assert.equal(conv().unread, 1);
});

test('editing here changes the message', async () => {
  const { chat, conv, dm } = await people();
  await chat.load();
  await chat.open(dm);
  const sent = await chat.send(dm, { text: 'oi' });
  await chat.edit(sent.id, { text: 'olá', mentions: [], mentionAll: false });
  assert.deepEqual(texts(conv()), ['olá']);
});

test('after a reconnect the missed messages and counts are there', { timeout: 8000 }, async () => {
  const { chat, socket, bia, anaId, conv, dm } = await people();
  await say(bia, anaId, 'um');
  await chat.load();
  await chat.open(dm);
  chat.setViewing(dm);
  chat.setViewing(null);
  socket.io.opts.reconnectionDelay = 200;
  socket.io.reconnectionDelay(200);
  const dropped = once(socket, 'disconnect');
  socket.io.engine.close();
  await dropped;
  await say(bia, anaId, 'dois');
  await until(() => conv().unread === 1, 'a contagem depois de voltar');
  await until(() => texts(conv()).length === 2);
});

test('groups appear when created and leave when deleted', async () => {
  const { chat, bia, conv } = await people();
  await chat.load();
  const { conversations } = await call(bia, 'conversations:list');
  const { group } = await call(bia, 'group:create', { name: 'g', memberIds: [conversations[0].id] });
  const key = `group:${group.id}`;
  await until(() => conv(key));
  assert.equal(conv(key).type, 'group');
  assert.equal(conv(key).unread, 0);
  await call(bia, 'group:message:send', { groupId: group.id, text: '@todos', mentionAll: true });
  await until(() => conv(key).unread === 1 && conv(key).mentioned);
  await chat.open(key);
  chat.setViewing(key);
  assert.equal(conv(key).unread, 0);
  await call(bia, 'group:delete', { groupId: group.id });
  await until(() => !conv(key));
});

test('a new friend gets a conversation and a removed one loses it', async () => {
  const { chat, socket, conv } = await people();
  await chat.load();
  const caio = open();
  const { user } = await register(caio, `caio${round}`);
  await befriend(socket, caio, user);
  await until(() => conv(`dm:${user.id}`), 'a conversa nova');
  await call(socket, 'friend:remove', { friendId: user.id });
  await until(() => !conv(`dm:${user.id}`), 'a conversa sair');
});

test('reset forgets everything of the previous account', async () => {
  const { chat, asked } = byHand();
  const loading = chat.load();
  chat.reset();
  asked[0].resolve(listed(message('m1', 10), 1));
  await loading;
  assert.deepEqual(chat.get(), { ready: false, conversations: {} });
});

// ---------------- Found by the review of the phone's stage 1 ----------------
const own = (id, createdAt) => message(id, createdAt, { from: 'me', to: 'bia' });
const bia = (chat) => chat.get().conversations['dm:bia'];
/** by hand, with the list loaded and bia's history open */
async function opened(messages) {
  const hand = byHand();
  const loading = hand.chat.load();
  hand.asked.pop().resolve(listed(messages.at(-1), 0));
  await loading;
  const opening = hand.chat.open('dm:bia');
  hand.asked.pop().resolve({ messages });
  await opening;
  return hand;
}

test('a message that leaves late does not take as read what came meanwhile', async () => {
  const { chat, bia: friend, anaId, biaId, ana2, conv, dm } = await people();
  await chat.load();
  await chat.open(dm);
  await say(friend, anaId, 'viu?');
  await until(() => conv().unread === 1);
  await pause(5);
  await chat.send(dm, { text: 'segue o arquivo' }); // sent before, arrived now
  assert.equal(conv().unread, 1);
  assert.equal(await unreadOnServer(ana2, biaId), 1);
});

test('messages sent in a row go one at a time, even after a refusal', async () => {
  const { chat, asked } = byHand();
  const sends = ['1', '2', '3'].map((text) => chat.send('dm:bia', { text }));
  const other = chat.send('dm:caio', { text: 'x' });
  await pause(1);
  assert.deepEqual(asked.map((a) => a.payload.text), ['1', 'x'], 'cada conversa tem sua fila');
  asked[0].reject(new Error('server_error'));
  await assert.rejects(sends[0]);
  await pause(1);
  assert.equal(asked[2].payload.text, '2');
  asked[2].resolve({ message: own('m2', 10) });
  await sends[1];
  await pause(1);
  asked[3].resolve({ message: own('m3', 20) });
  await sends[2];
  asked[1].resolve({ message: message('m4', 5, { from: 'me', to: 'caio' }) });
  await other;
});

test('a message still in line is not sent from the next account', async () => {
  const { chat, asked } = byHand();
  const sends = ['1', '2'].map((text) => chat.send('dm:bia', { text }));
  await pause(1);
  chat.reset();
  asked[0].resolve({ message: own('m1', 10) });
  await sends[0];
  await assert.rejects(sends[1]);
  assert.equal(asked.length, 1);
});

test('a list refused by the server is asked again', async () => {
  const { chat, asked } = byHand();
  const loading = chat.load();
  asked[0].reject(new Error('server_error'));
  await until(() => asked.length === 2, 'pedir de novo');
  asked[1].resolve(listed(message('m1', 10), 2));
  await loading;
  assert.equal(bia(chat).unread, 2);
});

test('signing out stops asking for the list', async () => {
  const { chat, asked } = byHand();
  const loading = chat.load();
  asked[0].reject(new Error('server_error'));
  chat.reset();
  await loading.catch(() => {});
  await pause(30);
  assert.equal(asked.length, 1);
});

test('nothing is taken as read while the messages missed in a drop are not here', async () => {
  const { chat, asked, push } = await opened([message('m1', 10)]);
  const reads = () => asked.filter((a) => a.event === 'conversation:read');
  chat.setViewing('dm:bia');
  const loading = chat.load(); // back after a drop: m2 was missed
  push('message:receive', message('m3', 30));
  assert.equal(reads().length, 0);
  asked.find((a) => a.event === 'conversations:list').resolve(listed(message('m3', 30), 2));
  await until(() => asked.some((a) => a.event === 'messages:history'), 'pedir o histórico');
  assert.equal(bia(chat).unread, 2);
  asked.find((a) => a.event === 'messages:history').resolve({ messages: [message('m1', 10), message('m2', 20), message('m3', 30)] });
  await loading;
  assert.equal(bia(chat).unread, 0);
  assert.equal(reads()[0].payload.upTo, 30);
});

test('a read followed by a message, both during a load, leaves one unread', async () => {
  const { chat, asked, push } = byHand();
  const loading = chat.load();
  push('conversation:read', { type: 'dm', id: 'bia', unread: 0, mentioned: false });
  push('message:receive', message('m2', 20));
  asked[0].resolve(listed(message('m2', 20), 1));
  await loading;
  assert.equal(bia(chat).unread, 1);
});

test('an edit of a message too old to be here does not bring it to the end', async () => {
  const { chat, push } = await opened([message('m8', 80), message('m9', 90)]);
  push('message:edited', message('m1', 10, { text: 'novo', editedAt: 100 }));
  assert.deepEqual(bia(chat).messages.map((m) => m.id), ['m8', 'm9']);
  assert.equal(bia(chat).lastMessage.id, 'm9');
});
