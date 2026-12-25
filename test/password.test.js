const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { startTestServer, connect, call, register } = require('./helpers/server');

let server;
const sockets = [];
const open = () => { const s = connect(server.url); sockets.push(s); return s; };
const login = (username, password) => call(open(), 'auth:login', { username, password });
const reset = (username, code, password, confirmPassword = password) => (
  call(open(), 'auth:reset-password', { username, code, password, confirmPassword }));

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

test('a new account comes with a recovery code that resets the password', async () => {
  const { recoveryCode, user } = await register(open(), 'ana');
  const res = await reset('ana', recoveryCode, 'nova-senha');
  assert.equal(res.user?.id, user.id);
  assert.equal((await login('ana', 'nova-senha')).user?.id, user.id);
  assert.equal((await login('ana', 'senha-teste')).error, 'invalid_credentials');
});

test('the code is accepted however the user types it', async () => {
  const { recoveryCode } = await register(open(), 'bia');
  const res = await reset(' BIA ', ` ${recoveryCode.toLowerCase().replaceAll('-', ' ')} `, 'nova-senha');
  assert.equal(res.error, undefined);
});

test('a code works once, and the reset hands out a new one', async () => {
  const { recoveryCode } = await register(open(), 'caio');
  const first = await reset('caio', recoveryCode, 'nova-senha');
  assert.equal((await reset('caio', recoveryCode, 'outra-senha')).error, 'invalid_code');
  assert.equal((await reset('caio', first.recoveryCode, 'outra-senha')).error, undefined);
});

test('wrong, missing or malformed codes are refused alike', async () => {
  await register(open(), 'davi');
  for (const code of ['AAAA-AAAA-AAAA-AAAA', '', undefined, { $ne: null }]) {
    assert.equal((await reset('davi', code, 'nova-senha')).error, 'invalid_code');
  }
  assert.equal((await reset('ninguem', 'AAAA-AAAA-AAAA-AAAA', 'nova-senha')).error, 'invalid_code');
});

test('a rejected new password does not use up the code', async () => {
  const { recoveryCode } = await register(open(), 'eva');
  assert.equal((await reset('eva', recoveryCode, '123')).error, 'invalid_password');
  assert.equal((await reset('eva', recoveryCode, 'nova-senha', 'diferente')).error, 'password_mismatch');
  assert.equal((await reset('eva', recoveryCode, 'nova-senha')).error, undefined);
});

test('resetting the password ends every existing session', async () => {
  const { recoveryCode, token } = await register(open(), 'fabio');
  const res = await reset('fabio', recoveryCode, 'nova-senha');
  assert.equal((await call(open(), 'auth:session', { token })).error, 'not_found');
  assert.ok((await call(open(), 'auth:session', { token: res.token })).user);
});

test('resetting the password disconnects whoever was still connected', async () => {
  const intruder = open();
  const { recoveryCode } = await register(intruder, 'gabi');
  const dropped = once(intruder, 'disconnect');
  await reset('gabi', recoveryCode, 'nova-senha');
  await dropped;
  assert.equal((await call(intruder, 'friends:list')).error, 'unauthorized');
});

test('a logged-in user gets a new code by confirming the password', async () => {
  const socket = open();
  const { recoveryCode: old } = await register(socket, 'hugo');
  assert.equal((await call(socket, 'recovery:create', { password: 'errada' })).error, 'invalid_credentials');
  const { recoveryCode } = await call(socket, 'recovery:create', { password: 'senha-teste' });
  assert.equal((await reset('hugo', old, 'nova-senha')).error, 'invalid_code');
  assert.equal((await reset('hugo', recoveryCode, 'nova-senha')).error, undefined);
});

test('a code issued by the server owner expires after 24 hours', async () => {
  await register(open(), 'iris');
  const { createDb } = require('../server/db');
  const db = await createDb(server.uri);
  const issued = await db.issueRecoveryCode('iris');
  const doc = server.collection('users').docs.find((u) => u.usernameLower === 'iris');
  const validUntil = doc.recovery.expiresAt;
  doc.recovery.expiresAt = Date.now() - 1;
  assert.equal((await reset('iris', issued.code, 'nova-senha')).error, 'invalid_code');
  doc.recovery.expiresAt = validUntil;
  assert.ok(validUntil > Date.now() && validUntil <= Date.now() + 24 * 60 * 60 * 1000);
  assert.equal((await reset('iris', issued.code, 'nova-senha')).error, undefined);
  assert.equal((await db.issueRecoveryCode('ninguem')).error, 'not_found');
});
