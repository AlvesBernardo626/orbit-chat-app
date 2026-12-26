// Calls between real Orbit windows and a real phone, against a local server
// with a fake database. Needs a desktop session and an unlocked phone within
// adb's reach (USB or Wi-Fi) with the test version of the app:
//
//   ORBIT_SERVER=local ./gradlew assembleDebug     in mobile/android
//   npm run test:phone
//
// The phone is ana. Its room is really heard, so it is best done in a quiet one.
const assert = require('node:assert/strict');
const {
  PORT, closePhone, findColor, findPhone, onPhone, openPhone, recording, reopenTunnel, shell, tap, tapInCall,
} = require('./phoneControls');

process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { startServer } = require('../../server/index');
const { createAccounts, exposeCalls } = require('./people');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 240000;
const SCREEN_OFF_MS = 60000;
const { openWindow, closeAll } = createWindows('phone', ['ana (PC)', 'bia', 'caio']);

/** Whether the phone hears someone, by the ring that lights around whoever is
 * talking. Everybody else has to be muted, the phone too. */
async function phoneHears(name) {
  for (let i = 0; i < 15; i++) {
    const ring = await findColor(0xa78bfa); // colors.lilac, in mobile/src/theme.js
    if (ring.count > 1000) { console.log(`ok: o celular ouve ${name}`); return; }
  }
  throw new Error(`o celular não ouve ${name}`);
}

/** Mutes or unmutes a window, whose pretend microphone beeps once a second. */
const speak = (window, manager, on) => window.run(`${manager}.micMuted === ${on} && ${manager}.toggleMic()`);

const TALKING = `one.pc && one.pc.connectionState === 'connected' && flows(one.pc, 'audio')`;

async function oneToOne(bia, ana) {
  await bia.run(`one.startCall(${JSON.stringify(ana)})`);
  await tap('Atender');
  await bia.until(TALKING, 'o PC ouve o celular');
  await tapInCall('mute');
  await bia.until('one.remoteMicMuted', 'silenciar no celular aparece no PC');
  await phoneHears('o PC');
  await tapInCall('mute');
  await bia.until('!one.remoteMicMuted', 'e voltar a falar também');
  assert.ok(await recording(), 'o celular deveria estar gravando durante a chamada');
  await tapInCall('hangUp');
  await bia.until(`one.state === 'idle'`, 'desligar no celular encerra no PC');
  await sleep(500);
  assert.equal(await recording(), false, 'o microfone do celular continuou ligado');

  await tap(/^bia(,|$)/);
  await tap('Ligar');
  await bia.until(`one.state === 'ringing'`, 'o celular liga para o PC');
  await bia.run('one.acceptIncoming()');
  await bia.until(TALKING, 'o PC ouve o celular');
  await bia.run('one.endCall()');
  await onPhone('Ligar', 'desligar no PC fecha a tela da chamada');
  await tap('Voltar');
}

async function everyone(bia, caio, group) {
  await caio.run(`many.startGroupCall(${JSON.stringify(group)})`);
  await bia.until(`many.state === 'ringing'`, 'o grupo toca no PC');
  await tap('Atender');
  await bia.run('many.acceptIncoming()');
  await bia.until('hearsEveryone(2)', 'bia ouve o celular e caio');
  await caio.until('hearsEveryone(2)', 'caio ouve o celular e bia');
  await Promise.all([bia, caio].map((window) => speak(window, 'many', false)));
  await tapInCall('mute');
  for (const [name, window] of [['bia', bia], ['caio', caio]]) {
    await speak(window, 'many', true);
    await phoneHears(name);
    await speak(window, 'many', false);
  }
  await tapInCall('hangUp');
  await bia.until('hearsEveryone(1)', 'a chamada segue sem o celular');
  await bia.run('many.leaveCall()');
  await caio.run('many.leaveCall()');
}

async function twoDevices(anaPc, bia, ana) {
  await bia.run(`one.startCall(${JSON.stringify(ana)})`);
  await anaPc.until(`one.state === 'ringing'`, 'a mesma conta toca no PC');
  await tap('Atender');
  await anaPc.until(`one.state === 'idle'`, 'atender no celular cala o PC');
  await bia.until(TALKING, 'a conversa é com o celular');
  await bia.run('one.endCall()');
  await onPhone('Conversas');
  await bia.run(`one.startCall(${JSON.stringify(ana)})`);
  await onPhone('Atender', 'toca no celular');
  await anaPc.run('one.acceptIncoming()');
  await onPhone('Conversas', 'atender no PC cala o celular');
  await bia.until(TALKING, 'a conversa é com o PC');
  await bia.run('one.endCall()');
}

async function screenOff(bia, ana) {
  await bia.run(`one.startCall(${JSON.stringify(ana)})`);
  await tap('Atender');
  await bia.until(TALKING, 'conectada de novo');
  await shell('cmd accessibility call-system-action 8'); // locks it, as in a pocket
  await sleep(5000);
  await reopenTunnel();
  assert.ok((await shell('dumpsys power')).includes("'orbit:call'"), 'o celular deveria ficar acordado durante a chamada');
  for (let passed = 0; passed < SCREEN_OFF_MS; passed += 5000) {
    await sleep(4300);
    await reopenTunnel();
    assert.ok(await bia.run(TALKING), `o áudio parou com a tela apagada há ${passed / 1000} s`);
  }
  console.log(`ok: ${SCREEN_OFF_MS / 1000} s com a tela apagada sem perder o áudio`);
  await bia.run('one.endCall()');
  await sleep(1000);
  assert.equal(await recording(), false, 'o microfone do celular continuou ligado');
  console.log('ok: desligar no PC solta o microfone do celular trancado');
  assert.ok(!(await shell('dumpsys power')).includes("'orbit:call'"), 'o celular continuou acordado depois da chamada');
}

async function main() {
  await findPhone();
  await startServer('fake://phone', { port: PORT });
  const { users: [ana, bia, caio], group, anaAgain } = await createAccounts(PORT);
  const [biaWindow, caioWindow] = await Promise.all([
    openWindow(1, bia.token, exposeCalls), openWindow(2, caio.token, exposeCalls), openPhone(),
  ]);
  await oneToOne(biaWindow, ana.user);
  await everyone(biaWindow, caioWindow, group);
  await twoDevices(await openWindow(0, anaAgain, exposeCalls), biaWindow, ana.user);
  await screenOff(biaWindow, ana.user); // last, because the phone may lock itself
}

async function finish(err) {
  await closePhone();
  await closeAll();
  console.log(err ? `PHONE FAIL ${err.stack}` : 'PHONE PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
