/** A server that answers what the test says. `replies[event]` is a value, a
 * function of the payload, or an Error to refuse with. */
export function createFakeApi(replies = {}) {
  const handlers = {};
  const sent = [];
  const connection = {
    setToken: jest.fn(),
    onRestored(handler) { connection.restored = handler; },
    onExpired(handler) { connection.expired = handler; },
  };
  return {
    replies,
    sent,
    connection,
    socket: { connected: true, on: jest.fn(), off: jest.fn(), connect: jest.fn(), disconnect: jest.fn() },
    async emit(event, payload) {
      sent.push({ event, payload });
      const reply = typeof replies[event] === 'function' ? replies[event](payload) : replies[event];
      const answer = await reply;
      if (answer instanceof Error) throw answer;
      return answer ?? { ok: true };
    },
    on(event, handler) {
      (handlers[event] = handlers[event] || []).push(handler);
      return () => { handlers[event] = handlers[event].filter((h) => h !== handler); };
    },
    push(event, payload) { (handlers[event] || []).forEach((handler) => handler(payload)); },
    asked: (event) => sent.filter((s) => s.event === event).map((s) => s.payload),
  };
}
