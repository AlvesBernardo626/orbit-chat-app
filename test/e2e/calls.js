// Drives three real Orbit windows through calls, dropped connections and
// screen shares, against a local server with a fake database. Needs a desktop
// session, so it runs by hand (npm run test:calls) rather than in CI.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PORT = 4732; // the only local port the app's content policy allows
process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { connect, call, register } = require('../helpers/server');
const { startServer } = require('../../server/index');

const DEADLINE_MS = 150000;
const NAMES = ['ana', 'bia', 'caio'];
const processes = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const profileName = (index) => `claude-call-${index}`;
const profileDir = (index) => path.join(process.env.APPDATA, 'Orbit', `profile-${profileName(index)}`);

async function findPage(port) {
  for (let i = 0; i < 50; i++) {
    await sleep(300);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const page = targets.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch { /* still starting */ }
  }
  throw new Error('a janela não abriu');
}

async function openWindow(index, token) {
  fs.mkdirSync(profileDir(index), { recursive: true });
  fs.writeFileSync(path.join(profileDir(index), 'session.json'), JSON.stringify({ token }));
  const port = 9380 + index;
  const proc = spawn(require('electron'), [
    ROOT, `--profile=${profileName(index)}`, `--remote-debugging-port=${port}`,
    '--use-fake-device-for-media-stream', '--mute-audio',
  ], { stdio: 'ignore' });
  processes.push(proc);

  const page = await findPage(port);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => { ws.onopen = resolve; });
  const pending = new Map();
  let lastId = 0;
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)(message);
    else if (message.method === 'Runtime.exceptionThrown') {
      const { exception, text } = message.params.exceptionDetails;
      console.log(`erro na janela de ${NAMES[index]}:`, (exception && exception.description) || text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    pending.set(++lastId, resolve);
    ws.send(JSON.stringify({ id: lastId, method, params }));
  });
  await send('Runtime.enable');

  // Values that can't be serialized (sockets, streams) come back undefined.
  async function run(expression) {
    const { result } = await send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (!result) return undefined;
    if (result.exceptionDetails) {
      const { exception, text } = result.exceptionDetails;
      throw new Error(`${(exception && exception.description) || text} <- ${expression.slice(0, 120)}`);
    }
    return result.result.value;
  }

  async function until(expression, label, tries = 60) {
    for (let i = 0; i < tries; i++) {
      if (await run(expression)) {
        console.log('ok:', label);
        return;
      }
      await sleep(250);
    }
    throw new Error(`não aconteceu: ${label}`);
  }

  await until(`document.readyState === 'complete' && typeof io !== 'undefined'`, `${NAMES[index]}: página carregada`);
  const modules = JSON.stringify(page.url.replace(/index\.html.*/, 'js/'));
  await run(`(async () => {
    const base = ${modules};
    window.one = (await import(base + 'call.js')).callManager;
    window.many = (await import(base + 'groupCall.js')).groupCallManager;
    window.net = (await import(base + 'services.js')).socket;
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
  await until(`!document.getElementById('main-app').hidden`, `${NAMES[index]}: entrou`);
  return { run, until, kill: () => proc.kill() };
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
  users.forEach((u) => u.socket.disconnect());
  return { users, group };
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

async function main() {
  await startServer('fake://calls', { port: PORT });
  const { users, group } = await createAccounts();
  const [a, b, c] = await Promise.all(users.map((u, i) => openWindow(i, u.token)));
  await oneToOne(a, b, users[1].user);
  const bia = await openWindow(1, users[1].token);
  await groupOfThree(a, bia, c, group);
}

async function finish(err) {
  processes.forEach((p) => p.kill());
  await sleep(1200); // Windows keeps the profile files locked for a moment
  NAMES.forEach((_, i) => {
    try { fs.rmSync(profileDir(i), { recursive: true, force: true }); } catch (e) { console.log(e.message); }
  });
  console.log(err ? `CALLS FAIL ${err.stack}` : 'CALLS PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
