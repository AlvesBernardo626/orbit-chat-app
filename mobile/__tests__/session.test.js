import { createSession } from '../src/state/session';
import { createFakeApi } from './helpers/fakeApi';

const LOGIN = { user: { id: '1', username: 'ana' }, friends: [], incoming: [], outgoing: [], iceServers: [] };
const refused = (code) => new Error(code);

function setup({ saved = null, replies = {} } = {}) {
  const api = createFakeApi({ 'auth:session': LOGIN, 'auth:login': { ...LOGIN, token: 'novo' }, ...replies });
  const store = { load: jest.fn(async () => saved), save: jest.fn(async () => {}), clear: jest.fn(async () => {}) };
  const session = createSession({ ...api, store, retryMs: 1 });
  const signedIn = jest.fn();
  const signedOut = jest.fn();
  session.onSignedIn(signedIn);
  session.onSignedOut(signedOut);
  return { api, store, session, signedIn, signedOut };
}

test('opens signed in when the saved session is accepted', async () => {
  const { api, session, signedIn } = setup({ saved: 'guardado' });
  expect(session.get().phase).toBe('starting');
  await session.start();
  expect(session.get().phase).toBe('signedIn');
  expect(api.asked('auth:session')).toEqual([{ token: 'guardado' }]);
  expect(api.connection.setToken).toHaveBeenLastCalledWith('guardado');
  expect(session.getToken()).toBe('guardado');
  expect(signedIn).toHaveBeenCalledWith(LOGIN);
});

test('without a saved session it goes to the login screen, with no notice', async () => {
  const { session, signedOut } = setup();
  await session.start();
  expect(session.get()).toEqual({ phase: 'signedOut', notice: null, recoveryCode: null });
  expect(signedOut).toHaveBeenCalled(); // whoever waits for a sign-in is not to wait
});

test('a server error at start keeps trying and never asks for the password', async () => {
  const answers = [refused('server_error'), refused('disconnected'), LOGIN];
  const { api, store, session } = setup({ saved: 'guardado', replies: { 'auth:session': () => answers.shift() } });
  const phases = [];
  session.subscribe(() => phases.push(session.get().phase));
  await session.start();
  expect(api.asked('auth:session')).toHaveLength(3);
  expect(phases).toEqual(['signedIn']);
  expect(store.clear).not.toHaveBeenCalled();
});

test('only a refused session goes to the login screen, with the notice', async () => {
  const { store, session } = setup({ saved: 'velho', replies: { 'auth:session': refused('not_found') } });
  await session.start();
  expect(session.get().phase).toBe('signedOut');
  expect(session.get().notice).toBe('Sua sessão terminou. Entre novamente com sua senha.');
  expect(store.clear).toHaveBeenCalled();
});

test('a session refused later signs out too', async () => {
  const { api, store, session, signedOut } = setup({ saved: 'guardado' });
  await session.start();
  await api.connection.expired();
  expect(session.get().phase).toBe('signedOut');
  expect(session.get().notice).toContain('Sua sessão terminou');
  expect(store.clear).toHaveBeenCalled();
  expect(signedOut).toHaveBeenCalled();
});

test('coming back after a drop delivers what the server sends', async () => {
  const { api, session, signedIn } = setup({ saved: 'guardado' });
  await session.start();
  api.connection.restored({ ...LOGIN, friends: [{ id: '2' }] });
  expect(signedIn).toHaveBeenLastCalledWith({ ...LOGIN, friends: [{ id: '2' }] });
});

test('signing in saves the session', async () => {
  const { api, store, session, signedIn } = setup();
  await session.start();
  await session.login({ username: 'ana', password: 'segredo' });
  expect(store.save).toHaveBeenCalledWith('novo');
  expect(api.connection.setToken).toHaveBeenLastCalledWith('novo');
  expect(session.get().phase).toBe('signedIn');
  expect(signedIn).toHaveBeenCalledTimes(1);
});

test('signing out erases the saved session even without internet', async () => {
  const { api, store, session, signedOut } = setup({
    saved: 'guardado', replies: { 'auth:logout': () => new Promise(() => {}) },
  });
  await session.start();
  await session.logout();
  expect(store.clear).toHaveBeenCalled();
  expect(api.asked('auth:logout')).toEqual([{ token: 'guardado' }]);
  expect(session.get()).toEqual({ phase: 'signedOut', notice: null, recoveryCode: null });
  expect(session.getToken()).toBe(null);
  expect(signedOut).toHaveBeenCalled();
});

test('a token that cannot be saved does not block the login', async () => {
  const { store, session } = setup();
  store.save.mockRejectedValue(new Error('keystore'));
  store.load.mockRejectedValue(new Error('keystore'));
  await session.start();
  expect(session.get().phase).toBe('signedOut');
  await session.login({ username: 'ana', password: 'segredo' });
  expect(session.get().phase).toBe('signedIn');
});

test('a new account keeps its recovery code until the person is done with it', async () => {
  const { session } = setup({ replies: { 'auth:register': { ...LOGIN, token: 'novo', recoveryCode: 'AAAA-BBBB' } } });
  await session.start();
  await session.register({ username: 'ana', password: 'segredo', confirmPassword: 'segredo' });
  expect(session.get().recoveryCode).toBe('AAAA-BBBB');
  session.dismissRecoveryCode();
  expect(session.get()).toEqual({ phase: 'signedIn', notice: null, recoveryCode: null });
});
