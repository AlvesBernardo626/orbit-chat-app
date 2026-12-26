// Drives three real Orbit windows through calls, dropped connections and
// screen shares, against a local server with a fake database. Needs a desktop
// session, so it runs by hand (npm run test:calls) rather than in CI.
//
//   npm run test:calls -- devices      only the account open in two places
//   npm run test:calls -- together     only the screens shared at once
//   ORBIT_OLD_APP=<exe or folder>      another version in some windows
const assert = require('node:assert/strict');

const PORT = 4732; // the only local port the app's content policy allows
process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { startServer } = require('../../server/index');
const { createAccounts, exposeCalls } = require('./people');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 150000;
const NAMES = ['ana', 'bia', 'caio'];
const OLD_APP = process.env.ORBIT_OLD_APP;
const { openWindow, closeAll } = createWindows('call', [...NAMES, 'ana (2)']);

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

/** Both start at once, over and over: their offers cross on the way. */
async function sharingTogether(a, b, biaUser) {
  await a.run(`one.startCall(${JSON.stringify(biaUser)})`);
  await b.until(`one.state === 'ringing'`, 'toca para transmitir juntos');
  await b.run('one.acceptIncoming()');
  await a.until(`one.pc && one.pc.connectionState === 'connected'`, 'conecta para transmitir juntos');
  for (const [window, withSound] of [[a, true], [b, false]]) {
    await window.run(`one.platform.captureScreen = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
      const paint = canvas.getContext('2d');
      const timer = setInterval(() => { paint.fillStyle = \`hsl(\${Math.random() * 360} 90% 50%)\`; paint.fillRect(0, 0, 320, 180); }, 50);
      const stream = canvas.captureStream(20);
      if (${withSound}) {
        const audio = new AudioContext();
        const [tone, out] = [audio.createOscillator(), audio.createMediaStreamDestination()];
        tone.connect(out);
        tone.start();
        stream.addTrack(out.stream.getAudioTracks()[0]);
      }
      stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(timer));
      return stream;
    };
    // As slow as between two homes, so the offers do cross.
    window.crossed = 0;
    const { emit } = one.platform;
    one.platform.emit = async (event, data) => {
      if (event === 'call:offer' || event === 'call:answer') await new Promise((resolve) => setTimeout(resolve, 200));
      return emit(event, data);
    };
    one.platform.socket.on('call:offer', () => { if (one.pc.signalingState !== 'stable') window.crossed += 1; });
    1`);
  }
  for (let i = 1; i <= 5; i++) {
    await Promise.all([a, b].map((window) => window.run('one.toggleScreenShare()')));
    for (const [window, name] of [[a, 'ana'], [b, 'bia']]) {
      await window.until(`one.remoteSharing && one.pc.signalingState === 'stable' && one.remoteScreenStream?.getVideoTracks().length === 1 && flows(one.pc, 'video')`, `${name} vê a tela do outro (${i})`);
    }
    await b.until(`(async () => {
      const [sound] = one.remoteScreenStream.getAudioTracks();
      const receiver = sound && one.pc.getReceivers().find((r) => r.track === sound);
      if (!receiver) return false;
      const bytes = async () => [...(await receiver.getStats()).values()].find((x) => x.type === 'inbound-rtp')?.bytesReceived || 0;
      const before = await bytes();
      await new Promise((resolve) => setTimeout(resolve, 500));
      return (await bytes()) > before;
    })()`, `bia ouve o som da tela (${i})`);
    await Promise.all([a, b].map((window) => window.run('one.toggleScreenShare()')));
    for (const window of [a, b]) await window.until(`!one.remoteSharing && one.pc.signalingState === 'stable'`, `param juntos (${i})`);
  }
  await b.until(`flows(one.pc, 'audio')`, 'a voz continua');
  const crossed = await a.run('window.crossed') + await b.run('window.crossed');
  assert.ok(crossed >= 5, `as ofertas precisam se cruzar para o teste valer: ${crossed}`);
  await a.run('one.endCall()');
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
  const { users, group, anaAgain } = await createAccounts(PORT);
  const tokens = [...users.map((u) => u.token), anaAgain];
  const start = (index, app) => openWindow(index, tokens[index], exposeCalls, app);
  const only = process.argv[2];
  if (!only || only === 'together') {
    const [a, b] = await Promise.all([start(0), start(1, OLD_APP)]);
    await sharingTogether(a, b, users[1].user);
    await closeAll();
  }
  if (!only || only === 'calls') {
    const [a, b, c] = await Promise.all([start(0), start(1), start(2)]);
    await oneToOne(a, b, users[1].user);
    await groupOfThree(a, await start(1), c, group);
    await closeAll();
  }
  if (!only || only === 'devices') {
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
