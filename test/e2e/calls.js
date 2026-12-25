// Drives three real Orbit windows through calls, dropped connections and
// screen shares, against a local server with a fake database. Needs a desktop
// session, so it runs by hand (npm run test:calls) rather than in CI.
//
//   npm run test:calls -- devices      only the account open in two places
//   ORBIT_OLD_APP=<Orbit.exe>          a published version in some windows
const assert = require('node:assert/strict');

const PORT = 4732; // the only local port the app's content policy allows
process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { connect, call, register } = require('../helpers/server');
const { startServer } = require('../../server/index');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 150000;
const NAMES = ['ana', 'bia', 'caio'];
const OLD_APP = process.env.ORBIT_OLD_APP;
const { openWindow, closeAll } = createWindows('call', [...NAMES, 'ana (2)']);

// What the checks below use inside each window.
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

async function dropServerConnection(window) {
  await window.run('net.io.engine.close(); 1');
  await sleep(2500);
}

async function share(window, manager, quality, withAudio) {
  window.run(`${manager}.toggleScreenShare()`).catch((err) => console.log('erro ao transmitir:', err.message));
  await window.until(`!document.getElementById('screenshare-picker-modal').hidden`, 'a escolha de tela abre');
  await window.run(`(() => {
    document.querySelector('#picker-quality [data-quality="${quality}"]').click();
    const audio = document.getElementById('picker-audio');
    if (audio.checked !== ${withAudio}) audio.click();
    [...document.querySelectorAll('[data-source-id]')].find((n) => n.innerText.includes('Orbit')).click();
  })()`);
}

function shareSettings(window, manager, pc) {
  return window.run(`(() => {
    const stream = ${manager}.localScreenStream;
    const track = stream.getVideoTracks()[0];
    const params = ${pc}.getSenders().find((s) => s.track === track).getParameters();
    return { frameRate: track.getSettings().frameRate, height: track.getSettings().height,
      bitrate: params.encodings[0].maxBitrate, hasAudio: stream.getAudioTracks().length > 0 };
  })()`);
}

async function createAccounts() {
  const url = `http://127.0.0.1:${PORT}`;
  const users = [];
  for (const name of NAMES) {
    const socket = connect(url);
    users.push({ socket, ...await register(socket, name) });
  }
  const [ana, ...others] = users;
  for (const other of others) {
    const { target } = await call(ana.socket, 'friend:request', { username: other.user.username, tag: other.user.tag });
    await call(other.socket, 'friend:respond', { friendshipId: target.friendshipId, accept: true });
  }
  const { group } = await call(ana.socket, 'group:create', { name: 'turma', memberIds: others.map((u) => u.user.id) });
  const again = await call(connect(url), 'auth:login', { username: 'ana', password: 'senha-teste' });
  users.forEach((u) => u.socket.disconnect());
  return { users, group, anaAgain: again.token };
}

async function oneToOne(a, b, biaUser) {
  await a.run(`one.startCall(${JSON.stringify(biaUser)})`);
  await b.until(`one.state === 'ringing'`, '1:1 toca');
  await b.run('one.acceptIncoming()');
  await a.until(`one.pc && one.pc.connectionState === 'connected'`, '1:1 conecta');
  await b.until(`flows(one.pc, 'audio')`, '1:1 o áudio chega');

  const ufrag = String.raw`one.pc.localDescription.sdp.match(/ice-ufrag:(\S+)/)[1]`;
  const before = await a.run(ufrag);
  await a.run('one._restartIce()');
  await a.until(`${ufrag} !== '${before}' && one.pc.signalingState === 'stable' && one.pc.connectionState === 'connected'`, '1:1 o reinício de ICE renegocia');
  await b.until(`flows(one.pc, 'audio')`, '1:1 o áudio volta');

  await dropServerConnection(b);
  await b.until(`net.connected && one.state === 'connected' && flows(one.pc, 'audio')`, '1:1 sobrevive à queda do servidor');

  await share(a, 'one', 'smooth', true);
  await b.until(`one.remoteSharing && flows(one.pc, 'video')`, '1:1 a tela chega (jogos e vídeos)');
  assert.deepEqual(pick(await shareSettings(a, 'one', 'one.pc')), { bitrate: 6_000_000, hasAudio: true });
  await a.run('one.toggleScreenShare()');
  await b.until('!one.remoteSharing', '1:1 a transmissão para');

  await share(a, 'one', 'light', false);
  await b.until(`one.remoteSharing && flows(one.pc, 'video')`, '1:1 a tela chega (internet lenta)');
  const light = await shareSettings(a, 'one', 'one.pc');
  assert.deepEqual(pick(light), { bitrate: 1_500_000, hasAudio: false });
  assert.ok(light.height <= 720 && light.frameRate <= 30, JSON.stringify(light));

  b.kill();
  await a.until(`one.state === 'idle'`, '1:1 encerra quando o outro app fecha', 200);
}

const pick = ({ bitrate, hasAudio }) => ({ bitrate, hasAudio });

async function groupOfThree(a, b, c, group) {
  const target = JSON.stringify(group);
  await a.run(`many.startGroupCall(${target})`);
  await b.until(`many.state === 'ringing'`, 'grupo toca para bia');
  await c.until(`many.state === 'ringing'`, 'grupo toca para caio');
  await b.run('many.acceptIncoming()');
  await b.until('many.peers.size === 1', 'bia entrou no grupo');
  await c.run('many.acceptIncoming()');
  await a.until('hearsEveryone(2)', 'ana ouve todos', 80);
  await b.until('hearsEveryone(2)', 'bia ouve todos', 80);
  await c.until('hearsEveryone(2)', 'caio ouve todos', 80);

  await b.run('many.toggleMic()');
  await share(b, 'many', 'smooth', false);
  await a.until('[...many.peers.values()].some((e) => e.remoteSharing)', 'grupo a tela chega');
  await dropServerConnection(b);
  await b.until('hearsEveryone(2)', 'bia volta depois da queda', 80);
  await a.until(`many.peers.size === 2 && [...many.peers.values()].every((e) => e.pc.connectionState === 'connected')`, 'ana tem todos de volta');
  await a.until(`(async () => {
    const sharer = [...many.peers.values()].find((e) => e.remoteSharing);
    return !!sharer && sharer.micMuted && flows(sharer.pc, 'video');
  })()`, 'a transmissão e o mudo sobrevivem à queda');
  assert.equal(await b.run('many.micMuted && !many.localStream.getAudioTracks()[0].enabled'), true);

  for (const window of [b, a, c]) await window.run('many.leaveCall()');
  await a.run(`many.startGroupCall(${target})`);
  await b.until(`many.state === 'ringing'`, 'grupo toca de novo');
  await a.run('many.leaveCall()');
  await b.until(`many.state === 'idle'`, 'para de tocar quando a chamada esvazia');
}

/** `a` and `a2` are the same person. `a2` and `b` may be an older version. */
async function twoDevices({ a, a2, b, c }, [ana, bia], group) {
  const callAna = `one.startCall(${JSON.stringify(ana.user)})`;
  const talking = `one.pc && one.pc.connectionState === 'connected' && flows(one.pc, 'audio')`;
  await b.run(callAna);
  await a.until(`one.state === 'ringing'`, 'toca no primeiro aparelho');
  await a2.until(`one.state === 'ringing'`, 'toca no segundo aparelho');
  await a.run('one.acceptIncoming()');
  await a2.until(`one.state === 'idle'`, 'o segundo para de tocar');
  await a.until(talking, 'o áudio chega a quem atendeu');
  await b.until(talking, 'o áudio chega a quem ligou');

  await a2.run(`one.startCall(${JSON.stringify(bia.user)})`);
  await a2.until(`one.state === 'idle'`, 'o segundo aparelho não consegue ligar');
  if (!OLD_APP) await a2.until(`says('Você já está em uma chamada em outro aparelho')`, 'e diz por quê');
  await c.run(callAna);
  await c.until(`one.state === 'idle' && says('ana está em outra chamada')`, 'quem liga lê que ela está em outra chamada');
  assert.equal(await a2.run('one.state'), 'idle');
  assert.equal(await a.run('one.state'), 'connected');

  await dropServerConnection(a);
  await a.run(`one.toggleMic()`);
  await b.until('one.remoteMicMuted', 'depois da queda os sinais ainda chegam');
  await a.until(`net.connected && one.state === 'connected'`, 'a chamada segue no mesmo aparelho');
  await a.run('one.toggleMic()');
  await b.until(talking, 'o áudio continua');
  assert.equal(await a2.run('one.state'), 'idle');

  await c.run(`many.startGroupCall(${JSON.stringify(group)})`);
  await c.until(`many.state === 'connected'`, 'caio chama o grupo');
  await sleep(500);
  assert.deepEqual([await a.run('many.state'), await a2.run('many.state'), await b.run('many.state')], ['idle', 'idle', 'idle']);
  await c.run('many.leaveCall()');
  await b.run('one.endCall()');
  await a.until(`one.state === 'idle' && !one.localStream`, 'desligar solta o microfone');

  await c.run(`many.startGroupCall(${JSON.stringify(group)})`);
  await a.until(`many.state === 'ringing'`, 'o grupo toca no primeiro aparelho');
  await a2.until(`many.state === 'ringing'`, 'o grupo toca no segundo aparelho');
  await a.run('many.declineIncoming()');
  await a2.until(`many.state === 'idle'`, 'recusar em um para o outro');
  await c.run('many.leaveCall()');

  await b.run(callAna);
  await a.until(`one.state === 'ringing'`, 'toca de novo');
  await a.run('one.acceptIncoming()');
  await b.until(talking, 'conectada de novo');
  await a.run(`document.getElementById('logout-btn').click()`);
  await b.until(`one.state === 'idle'`, 'sair da conta desliga');
}

async function main() {
  await startServer('fake://calls', { port: PORT });
  const { users, group, anaAgain } = await createAccounts();
  const tokens = [...users.map((u) => u.token), anaAgain];
  const start = (index, app) => openWindow(index, tokens[index], exposeCalls, app);
  const only = process.argv[2];
  if (only !== 'devices') {
    const [a, b, c] = await Promise.all([start(0), start(1), start(2)]);
    await oneToOne(a, b, users[1].user);
    await groupOfThree(a, await start(1), c, group);
    await closeAll();
  }
  if (only !== 'calls') {
    const [a, b, c, a2] = await Promise.all([start(0), start(1, OLD_APP), start(2), start(3, OLD_APP)]);
    await twoDevices({ a, a2, b, c }, users, group);
  }
}

async function finish(err) {
  await closeAll();
  console.log(err ? `CALLS FAIL ${err.stack}` : 'CALLS PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
