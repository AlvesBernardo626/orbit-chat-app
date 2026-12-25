// Wraps the socket so that a dropped connection logs itself back in. The
// server forgets who a socket belongs to when it disconnects, and socket.io
// flushes queued requests before anyone can react to 'connect' — so requests
// made after a drop are held here until the session has been restored.
const RETRY_MS = 3000;

function createConnection(socket) {
  let token = null;
  let gate = null; // { promise, open } while waiting to be logged back in
  let handleRestored = () => {};
  let handleExpired = () => {};
  const waiting = new Set(); // rejections of the requests that asked to fail on a drop

  function send(event, payload, { failOnDrop = false } = {}) {
    return new Promise((resolve, reject) => {
      if (failOnDrop) waiting.add(reject);
      socket.emit(event, payload, (response) => {
        waiting.delete(reject);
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
    if (token && !gate) {
      gate = {};
      gate.promise = new Promise((resolve) => { gate.open = resolve; });
    }
    // Their answers are not coming; whoever asked may repeat once back online.
    const lost = [...waiting];
    waiting.clear();
    lost.forEach((reject) => reject(new Error('disconnected')));
  });

  socket.on('connect', restore);

  async function restore() {
    if (!token || !gate || !socket.connected) return;
    const attempt = token;
    let restored;
    try {
      restored = await send('auth:session', { token: attempt });
    } catch (err) {
      if (token !== attempt) return;
      if (err.message !== 'not_found') {
        setTimeout(restore, RETRY_MS);
        return;
      }
      setToken(null);
      handleExpired();
      return;
    }
    if (token !== attempt) return;
    openGate();
    handleRestored(restored);
  }

  function setToken(value) {
    token = value || null;
    if (!token) openGate();
  }

  return {
    /** options.failOnDrop: reject with 'disconnected' if the answer is lost. */
    emit(event, payload = {}, options) {
      return gate ? gate.promise.then(() => send(event, payload, options)) : send(event, payload, options);
    },
    setToken,
    onRestored(handler) { handleRestored = handler; },
    onExpired(handler) { handleExpired = handler; },
  };
}

export { createConnection };
