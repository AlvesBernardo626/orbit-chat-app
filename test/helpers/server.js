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
async function startTestServer() {
  const uri = `fake://${++counter}`;
  const port = await freePort();
  await startServer(uri, { port });
  return { uri, url: `http://127.0.0.1:${port}`, collection: (name) => fakeMongo.collection(uri, name) };
}

function connect(url) {
  return io(url, { transports: ['websocket'], forceNew: true, reconnectionDelay: 20, reconnectionDelayMax: 50 });
}

function call(socket, event, payload = {}) {
  return socket.timeout(2000).emitWithAck(event, payload);
}

function register(socket, username) {
  return call(socket, 'auth:register', { username, password: 'senha-teste', confirmPassword: 'senha-teste' });
}

module.exports = { startTestServer, connect, call, register };
