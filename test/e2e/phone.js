// Calls between real Orbit windows and a real phone, against a local server
// with a fake database. Needs a desktop session and an unlocked phone within
// adb's reach (USB or Wi-Fi) with the test version of the app:
//
//   ORBIT_SERVER=local ./gradlew assembleDebug     in mobile/android
//   npm run test:phone
//
// The phone is ana. Its room is really heard, so it is best done in a quiet one.
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');

const PORT = 4732; // the only local port the app's content policy allows
process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { startServer } = require('../../server/index');
const { createAccounts, exposeCalls } = require('./people');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 240000;
const SCREEN_OFF_MS = 60000;
const APP = 'com.orbit.chat.mobile';
const APK = path.join(__dirname, '..', '..', 'mobile', 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const ADB = path.join(process.env.ANDROID_HOME || 'C:/Android/Sdk', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const { openWindow, closeAll } = createWindows('phone', ['ana (PC)', 'bia', 'caio']);

const run = promisify(execFile);
let serial;
const adb = async (...args) => (await run(ADB, ['-s', serial, ...args], { maxBuffer: 1 << 26 })).stdout;
const shell = (command) => adb('shell', command);

async function findPhone() {
  const { stdout } = await run(ADB, ['devices']).catch(() => ({ stdout: '' }));
  const [found] = stdout.split('\n').map((line) => line.trim().split(/\s+/)).filter(([, state]) => state === 'device');
  if (!found) throw new Error('nenhum celular em depuração: ligue a depuração por USB ou Wi-Fi e confira "adb devices"');
  if (!fs.existsSync(APK)) throw new Error('falta a versão de teste: ORBIT_SERVER=local ./gradlew assembleDebug, em mobile/android');
  [serial] = found;
}

/** False while the phone goes from one window to another. */
async function orbitInFront() {
  await shell('input keyevent 0'); // no key at all, but the screen stays on
  const focus = await shell('dumpsys window | grep mCurrentFocus');
  if (focus.includes('mCurrentFocus=null')) return false;
  if (!focus.includes(APP)) throw new Error(`o Orbit não está à frente no celular: ${focus.trim()}`);
  return true;
}

/** Where a color (0xrrggbb) is on the phone's screen, or in its lower part:
 * { count, x, y, width }, x and y being the middle of it. */
async function findColor(color, { lower = false } = {}) {
  if (!await orbitInFront()) return { count: 0 };
  const { stdout } = await run(ADB, ['-s', serial, 'exec-out', 'screencap'], { maxBuffer: 1 << 26, encoding: 'buffer' });
  const width = stdout.readUInt32LE(0);
  let [count, x, y] = [0, 0, 0];
  const from = lower ? Math.floor(stdout.readUInt32LE(4) * 0.7) * width * 4 : 0;
  for (let at = 16 + from; at + 3 < stdout.length; at += 4) {
    if (stdout.readUIntBE(at, 3) !== color) continue;
    const pixel = (at - 16) / 4;
    count += 1;
    x += pixel % width;
    y += Math.floor(pixel / width);
  }
  return { count, x: Math.round(x / count), y: Math.round(y / count), width };
}

/** Taps 'mute' or 'hangUp' in the call screen: the first and the last button
 * of its row. Android only tells what is on a screen that stands still, and
 * the clock of a call moves every second. */
async function tapInCall(button) {
  for (let i = 0; i < 20; i++) {
    const end = await findColor(0xd13438, { lower: true }); // colors.danger, in mobile/src/theme.js
    if (end.count > 5000) return shell(`input tap ${button === 'hangUp' ? end.x : end.width - end.x} ${end.y}`);
    await sleep(300);
  }
  throw new Error('a tela da chamada não apareceu no celular');
}

/** What is on the phone's screen: [{ label, x, y }], or nothing while it
 * keeps changing. Never looks at, or touches, anything but Orbit. */
async function screen() {
  if (!await orbitInFront()) return [];
  const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty').catch(() => '');
  return [...xml.matchAll(/<node [^>]*>/g)].flatMap(([node]) => {
    const read = (name) => (node.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];
    const [x1, y1, x2, y2] = read('bounds').match(/\d+/g).map(Number);
    return [read('content-desc'), read('text')].filter(Boolean)
      .map((label) => ({ label, field: read('class').endsWith('EditText'), x: (x1 + x2) >> 1, y: (y1 + y2) >> 1 }));
  });
}

async function onPhone(wanted, what, { field = false } = {}) {
  const matches = (label) => (wanted instanceof RegExp ? wanted.test(label) : label === wanted);
  for (const end = Date.now() + 25000; Date.now() < end;) {
    const found = (await screen()).find((item) => matches(item.label) && (item.field || !field));
    if (found) {
      if (what) console.log('ok:', what);
      return found;
    }
    await sleep(300);
  }
  const seen = (await screen()).map((item) => item.label).join(' | ');
  throw new Error(`não apareceu no celular: ${what || wanted}; havia: ${seen}`);
}

async function tap(label) {
  const { x, y } = await onPhone(label);
  await shell(`input tap ${x} ${y}`);
}

async function type(label, text) {
  const { x, y } = await onPhone(label, undefined, { field: true });
  await shell(`input tap ${x} ${y}`);
  await sleep(400);
  await shell(`input text '${text}'`);
}

/** Lets the phone reach this computer's server as its own localhost. */
const openTunnel = () => adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);

/** Some phones restart adb as they lock, and the way to the server goes too. */
async function reopenTunnel() {
  for (let i = 0; i < 10; i++) {
    if ((await adb('reverse', '--list').catch(() => '')).includes(String(PORT))) return;
    await openTunnel().catch(() => sleep(1000));
  }
  throw new Error('o celular perdeu o caminho até este computador');
}

async function openPhone() {
  await openTunnel();
  await adb('install', '-r', APK);
  // Only this app, only for these checks: what a person would answer to it.
  for (const permission of ['RECORD_AUDIO', 'POST_NOTIFICATIONS']) {
    await shell(`pm grant ${APP} android.permission.${permission}`).catch(() => {}); // older versions have no such permission
  }
  await shell('input keyevent 224'); // the screen may have gone off by now
  await sleep(500);
  if ((await shell('dumpsys window')).includes('isKeyguardShowing=true')) throw new Error('desbloqueie o celular');
  await shell(`am force-stop ${APP}; am start -n ${APP}/.MainActivity`);
  await sleep(3000);
  // The login left by another run is refused by this new server.
  await type('Nome de usuário', 'ana');
  await type('Senha', 'senha-teste');
  await shell('input keyevent 111'); // the keyboard may cover the button
  await sleep(600);
  await tap('Entrar');
  await onPhone('Conversas', 'o celular entrou na conta');
}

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

/** Whether Android has the app using the microphone at this moment. */
const recording = async () => (await shell('dumpsys audio')).split(/^riid /m)
  .some((entry) => /^\d+; active\? true/.test(entry) && entry.includes(`pack:${APP} `));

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
  if (serial) await shell(`am force-stop ${APP}`).catch(() => {});
  await closeAll();
  console.log(err ? `PHONE FAIL ${err.stack}` : 'PHONE PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
