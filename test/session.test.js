const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, connect, call, register } = require('./helpers/server');

let server;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

test('knowing a user id is not enough to log in as them', async () => {
  const { user } = await register(open(), 'vitima');
  const res = await call(open(), 'auth:session', { id: user.id });
  assert.equal(res.error, 'not_found');
});

test('a query object is not accepted in place of credentials', async () => {
  await register(open(), 'alvo');
  for (const payload of [{ id: { $ne: null } }, { token: { $ne: null } }]) {
    const res = await call(open(), 'auth:session', payload);
    assert.ok(res.error);
    assert.equal(res.user, undefined);
  }
});

test('the token from registering restores that session', async () => {
  const { user, token } = await register(open(), 'ana');
  const res = await call(open(), 'auth:session', { token });
  assert.equal(res.user?.id, user.id);
});

test('the token from logging in restores that session', async () => {
  const { user } = await register(open(), 'bia');
  const { token } = await call(open(), 'auth:login', { username: 'bia', password: 'senha-teste' });
  const res = await call(open(), 'auth:session', { token });
  assert.equal(res.user?.id, user.id);
});

test('logging out revokes only that token', async () => {
  const socket = open();
  const first = await register(socket, 'caio');
  const second = await call(open(), 'auth:login', { username: 'caio', password: 'senha-teste' });
  await call(socket, 'auth:logout', { token: first.token });
  assert.equal((await call(open(), 'auth:session', { token: first.token })).error, 'not_found');
  assert.equal((await call(open(), 'auth:session', { token: second.token })).user?.id, first.user.id);
});

test('a session unused for more than 90 days is refused', async () => {
  const { token } = await register(open(), 'davi');
  const session = server.collection('sessions').docs.at(-1);
  session.lastUsedAt = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
  assert.equal((await call(open(), 'auth:session', { token })).error, 'not_found');
});

test('the database never holds the usable token', async () => {
  const { token } = await register(open(), 'eva');
  assert.ok(token);
  assert.ok(!JSON.stringify(server.collection('sessions').docs).includes(token));
});
