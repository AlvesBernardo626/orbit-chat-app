// The people the call checks use, and what those checks look at in a window.
// Load test/helpers/fakeMongo first.
const { connect, call, register } = require('../helpers/server');

const NAMES = ['ana', 'bia', 'caio'];

/** Friends of ana, all in one group; ana is also logged in a second time. */
async function createAccounts(port, names = NAMES) {
  const url = `http://127.0.0.1:${port}`;
  const users = [];
  for (const name of names) {
    const socket = connect(url);
    users.push({ socket, ...await register(socket, name) });
  }
  const [ana, ...others] = users;
  for (const other of others) {
    const { target } = await call(ana.socket, 'friend:request', { username: other.user.username, tag: other.user.tag });
    await call(other.socket, 'friend:respond', { friendshipId: target.friendshipId, accept: true });
  }
  const { group } = await call(ana.socket, 'group:create', { name: 'turma', memberIds: others.map((u) => u.user.id) });
  const elsewhere = connect(url);
  const again = await call(elsewhere, 'auth:login', { username: 'ana', password: 'senha-teste' });
  [elsewhere, ...users.map((u) => u.socket)].forEach((socket) => socket.disconnect());
  return { users, group, anaAgain: again.token };
}

/** Puts the calls of a window within reach: `one`, `many`, `flows`... */
async function exposeCalls({ run, base }) {
  await run(`(async () => {
    const base = ${JSON.stringify(base)};
    const services = await import(base + 'services.js');
    window.one = services.callManager;
    window.many = services.groupCallManager;
    window.calls = services.calls;
    window.net = services.socket;
    window.says = (text) => document.body.innerText.includes(text);
    const received = async (pc, kind) => {
      let bytes = 0;
      (await pc.getStats()).forEach((s) => { if (s.type === 'inbound-rtp' && s.kind === kind) bytes += s.bytesReceived; });
      return bytes;
    };
    window.flows = async (pc, kind) => {
      const before = await received(pc, kind);
      await new Promise((resolve) => setTimeout(resolve, 700));
      return (await received(pc, kind)) > before;
    };
    window.hearsEveryone = async (count) => {
      const peers = [...many.peers.values()];
      if (peers.length !== count) return false;
      for (const { pc } of peers) {
        if (pc.connectionState !== 'connected' || !(await flows(pc, 'audio'))) return false;
      }
      return true;
    };
  })()`);
}

module.exports = { createAccounts, exposeCalls };
