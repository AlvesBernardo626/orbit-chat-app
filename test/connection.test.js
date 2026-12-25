const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { startTestServer, connect, call, register } = require('./helpers/server');

let server;
let createConnection;
const sockets = [];

before(async () => {
  server = await startTestServer();
  ({ createConnection } = await import('../renderer/js/connection.js'));
});
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

async function loggedIn(username) {
  const socket = connect(server.url);
  sockets.push(socket);
  const { token, user } = await register(socket, username);
  const connection = createConnection(socket);
  connection.setToken(token);
  return { socket, connection, token, user };
}

async function drop(socket) {
  const dropped = once(socket, 'disconnect');
  socket.io.engine.close();
  await dropped;
}

test('requests made while offline succeed after the connection returns', { timeout: 5000 }, async () => {
  const { socket, connection } = await loggedIn('ana');
  await drop(socket);
  const res = await connection.emit('friends:list');
  assert.deepEqual(res.friends, []);
});

test('the app is told when its session is restored', { timeout: 5000 }, async () => {
  const { socket, connection, user } = await loggedIn('bia');
  const restored = new Promise((resolve) => { connection.onRestored(resolve); });
  await drop(socket);
  assert.equal((await restored).user.id, user.id);
});

test('the app is told when its session was revoked while offline', { timeout: 5000 }, async () => {
  const { socket, connection, token } = await loggedIn('caio');
  const other = connect(server.url);
  sockets.push(other);
  const expired = new Promise((resolve) => { connection.onExpired(resolve); });
  await drop(socket);
  await call(other, 'auth:logout', { token });
  await expired;
  await assert.rejects(connection.emit('friends:list'), /unauthorized/);
});

test('after logging out, a dropped connection does not log back in', { timeout: 5000 }, async () => {
  const { socket, connection } = await loggedIn('davi');
  connection.setToken(null);
  await drop(socket);
  await assert.rejects(connection.emit('friends:list'), /unauthorized/);
});
