// Who is logged in on this phone: opening with the saved session, the forms
// of the login screens and leaving.
const SESSION_ENDED = 'Sua sessão terminou. Entre novamente com sua senha.';

export function createSession({ connection, emit, socket, store, retryMs = 3000 }) {
  let state = { phase: 'starting', notice: null, recoveryCode: null };
  let token = null;
  const listeners = new Set();
  const signedIn = [];
  const leaving = [];
  const signedOut = [];

  function set(patch) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  const ask = (event, payload) => emit(event, payload, { failOnDrop: true });

  function hold(value) {
    token = value;
    connection.setToken(value);
  }

  function enter(response) {
    signedIn.forEach((handler) => handler(response));
    set({ phase: 'signedIn', notice: null, recoveryCode: response.recoveryCode || null });
  }

  async function leave(notice = null) {
    leaving.forEach((handler) => handler());
    hold(null);
    signedOut.forEach((handler) => handler());
    set({ phase: 'signedOut', notice, recoveryCode: null });
    // Failing to erase must not keep the person in; the server refuses it later.
    await store.clear().catch(() => {});
  }

  async function start() {
    const saved = await store.load().catch(() => null);
    if (!saved) {
      signedOut.forEach((handler) => handler());
      set({ phase: 'signedOut' });
      return;
    }
    // Only a refused session means asking for the password again; a server
    // that is failing for some other reason is worth waiting for.
    for (;;) {
      try {
        const response = await ask('auth:session', { token: saved });
        hold(saved);
        enter(response);
        return;
      } catch (err) {
        if (err.message === 'not_found') { await leave(SESSION_ENDED); return; }
        await new Promise((resolve) => { setTimeout(resolve, retryMs); });
      }
    }
  }

  const enterWith = (event) => async (form) => {
    const response = await ask(event, form);
    hold(response.token);
    enter(response);
    // Without it, the person only has to type the password again next time.
    await store.save(response.token).catch(() => {});
  };

  async function logout() {
    const old = token;
    leaving.forEach((handler) => handler());
    hold(null);
    if (old) emit('auth:logout', { token: old }).catch(() => {});
    socket.disconnect();
    socket.connect();
    await leave();
  }

  connection.onRestored((response) => signedIn.forEach((handler) => handler(response)));
  connection.onExpired(() => leave(SESSION_ENDED));

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onSignedIn(handler) { signedIn.push(handler); },
    /** While the server still knows who this is; may be called twice. */
    onLeaving(handler) { leaving.push(handler); },
    onSignedOut(handler) { signedOut.push(handler); },
    getToken: () => token,
    start,
    login: enterWith('auth:login'),
    register: enterWith('auth:register'),
    reset: enterWith('auth:reset-password'),
    createRecoveryCode: async (password) => {
      set({ recoveryCode: (await ask('recovery:create', { password })).recoveryCode });
    },
    dismissRecoveryCode: () => set({ recoveryCode: null }),
    logout,
  };
}
