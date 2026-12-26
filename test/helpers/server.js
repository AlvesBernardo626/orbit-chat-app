const net = require('net');
const fakeMongo = require('./fakeMongo');
const { io } = require('socket.io-client');
const { startServer } = require('../../server/index');

function freePort() {
  return new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

let counter = 0;
async function startTestServer(options = {}) {
  const uri = `fake://${++counter}`;
  const port = await freePort();
  await startServer(uri, { port, ...options });
  return { uri, url: `http://127.0.0.1:${port}`, collection: (name) => fakeMongo.collection(uri, name) };
}

function connect(url, options) {
  return io(url, {
    ...options, transports: ['websocket'], forceNew: true, reconnectionDelay: 20, reconnectionDelayMax: 50 });
}

function call(socket, event, payload = {}) {
  return socket.timeout(2000).emitWithAck(event, payload);
}

function register(socket, username) {
  return call(socket, 'auth:register', { username, password: 'senha-teste', confirmPassword: 'senha-teste' });
}

async function befriend(a, b, bUser) {
  const { target } = await call(a, 'friend:request', { username: bUser.username, tag: bUser.tag });
  await call(b, 'friend:respond', { friendshipId: target.friendshipId, accept: true });
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Keeps what a socket is sent; `of(event)` waits a moment for late ones. */
function record(socket) {
  const received = [];
  socket.onAny((event, payload) => received.push({ event, payload }));
  return {
    of: async (event) => {
      await pause(80);
      return received.filter((r) => r.event === event).map((r) => r.payload);
    },
  };
}

/** Stands in for server/push.js: keeps what would go to Google.
 * `gone`: ids of phones without the app. */
function fakePush() {
  const sent = [];
  const gone = new Set();
  return {
    enabled: true,
    gone,
    failing: false,
    async send(ids, data, options) {
      if (this.failing) return { delivered: [], gone: [] };
      ids.forEach((id) => sent.push({ id, data, ...options }));
      return { delivered: ids.filter((id) => !gone.has(id)), gone: ids.filter((id) => gone.has(id)) };
    },
    /** What was sent since the last time, waiting a moment for late ones. */
    async taken() {
      await pause(80);
      return sent.splice(0);
    },
  };
}

module.exports = { fakePush, startTestServer, connect, call, register, befriend, pause, record };
