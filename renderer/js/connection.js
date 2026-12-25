// Wraps the socket so that a dropped connection logs itself back in. The
// server forgets who a socket belongs to when it disconnects, and socket.io
// flushes queued requests before anyone can react to 'connect' — so requests
// made after a drop are held here until the session has been restored.
function createConnection(socket) {
  let token = null;
  let gate = null; // { promise, open } while waiting to be logged back in
  let handleRestored = () => {};
  let handleExpired = () => {};

  function send(event, payload) {
    return new Promise((resolve, reject) => {
      socket.emit(event, payload, (response) => {
        if (response && response.error) reject(new Error(response.error));
        else resolve(response);
      });
    });
  }

  function openGate() {
    if (gate) gate.open();
    gate = null;
  }

  socket.on('disconnect', () => {
    if (!token || gate) return;
    gate = {};
    gate.promise = new Promise((resolve) => { gate.open = resolve; });
  });

  socket.on('connect', async () => {
    if (!token || !gate) return;
    const attempt = token;
    let restored;
    try {
      restored = await send('auth:session', { token: attempt });
    } catch {
      if (token !== attempt) return;
      setToken(null);
      handleExpired();
      return;
    }
    if (token !== attempt) return;
    openGate();
    handleRestored(restored);
  });

  function setToken(value) {
    token = value || null;
    if (!token) openGate();
  }

  return {
    emit(event, payload = {}) {
      return gate ? gate.promise.then(() => send(event, payload)) : send(event, payload);
    },
    setToken,
    onRestored(handler) { handleRestored = handler; },
    onExpired(handler) { handleExpired = handler; },
  };
}

export { createConnection };
