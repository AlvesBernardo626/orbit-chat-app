// A real phone within adb's reach (USB or Wi-Fi), with the test version of the
// app: what the checks do on it and what they look at. Never touches or looks
// at anything but Orbit, except where a function says so.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { sleep } = require('./windows');

const PORT = 4732; // the only local port the app's content policy allows
const APP = 'com.orbit.chat.mobile.dev'; // never the real Orbit, which may be there too
const CODE = 'com.orbit.chat.mobile'; // where its classes are
const APK = path.join(__dirname, '..', '..', 'mobile', 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const ADB = path.join(process.env.ANDROID_HOME || 'C:/Android/Sdk', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');

const run = promisify(execFile);
let serial;
const adb = async (...args) => (await run(ADB, ['-s', serial, ...args], { maxBuffer: 1 << 26 })).stdout;
const shell = (command) => adb('shell', command);

async function connectedPhone() {
  const { stdout } = await run(ADB, ['devices']).catch(() => ({ stdout: '' }));
  const [found] = stdout.split('\n').map((line) => line.trim().split('\t')).filter(([, state]) => state === 'device');
  return found?.[0];
}

async function findPhone() {
  const found = await connectedPhone();
  if (!found) throw new Error('nenhum celular em depuração: ligue a depuração por USB ou Wi-Fi e confira "adb devices"');
  if (!fs.existsSync(APK)) throw new Error('falta a versão de teste: ORBIT_SERVER=local ./gradlew assembleDebug, em mobile/android');
  serial = found;
}

/** False while the phone goes from one window to another. */
async function orbitInFront() {
  await shell('input keyevent 0'); // no key at all, but the screen stays on
  // One line for each display: a capture is a display too, where nothing has the focus.
  const [focus] = (await shell('dumpsys window | grep mCurrentFocus')).split('\n').filter((line) => line.trim() && !line.includes('=null'));
  // The lock screen, or the shade, keeps the focus for a moment under what opens over it.
  if (!focus || focus.includes(' NotificationShade}')) return false;
  if (!focus.includes(APP)) throw new Error(`o Orbit não está à frente no celular: ${focus.trim()}`);
  return true;
}

/** Where a color (0xrrggbb) is on the phone's screen, or in its lower part:
 * { count, x, y, top, width, height }, x and y being the middle of it. `near`: how
 * far each of red, green and blue may be, as video never keeps them exact. */
async function findColor(color, { lower = false, near = 0 } = {}) {
  if (!await orbitInFront()) return { count: 0 };
  const { stdout } = await run(ADB, ['-s', serial, 'exec-out', 'screencap'], { maxBuffer: 1 << 26, encoding: 'buffer' });
  const width = stdout.readUInt32LE(0);
  const height = stdout.readUInt32LE(4);
  const wanted = [color >> 16, (color >> 8) & 255, color & 255];
  let [count, x, y, top] = [0, 0, 0, null];
  const from = lower ? Math.floor(height * 0.7) * width * 4 : 0;
  for (let at = 16 + from; at + 3 < stdout.length; at += 4) {
    if (Math.abs(stdout[at] - wanted[0]) > near || Math.abs(stdout[at + 1] - wanted[1]) > near || Math.abs(stdout[at + 2] - wanted[2]) > near) continue;
    const pixel = (at - 16) / 4;
    count += 1;
    top ??= Math.floor(pixel / width);
    x += pixel % width;
    y += Math.floor(pixel / width);
  }
  return { count, x: Math.round(x / count), y: Math.round(y / count), top, width, height };
}

/** Taps 'mute', 'share' or 'hangUp' in the call screen: the first, the middle
 * and the last button of its row. Android only tells what is on a screen that stands still, and
 * the clock of a call moves every second. */
async function tapInCall(button) {
  for (let i = 0; i < 20; i++) {
    const end = await findColor(0xd13438, { lower: true }); // colors.danger, in mobile/src/theme.js
    const x = { mute: end.width - end.x, share: end.width >> 1, hangUp: end.x }[button];
    if (end.count > 5000) return shell(`input tap ${x} ${end.y}`);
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

/** Some phones restart adb as they lock: the way to the server goes too, and
 * by Wi-Fi they may come back with another name. */
async function reopenTunnel() {
  for (let i = 0; i < 20; i++) {
    serial = await connectedPhone() || serial;
    if ((await adb('reverse', '--list').catch(() => '')).includes(String(PORT))) return;
    await openTunnel().catch(() => sleep(1000));
  }
  throw new Error('o celular perdeu o caminho até este computador');
}

const startApp = () => shell(`am start -n ${APP}/${CODE}.MainActivity`);

async function openPhone() {
  await openTunnel();
  await adb('install', '-r', '-d', APK); // -d: over the later one phoneUpdate.js leaves
  // Only this app, only for these checks: what a person would answer to it.
  for (const permission of ['RECORD_AUDIO', 'POST_NOTIFICATIONS']) {
    await shell(`pm grant ${APP} android.permission.${permission}`).catch(() => {}); // older versions have no such permission
  }
  await shell('input keyevent 224'); // the screen may have gone off by now
  await sleep(500);
  if ((await shell('dumpsys window')).includes('isKeyguardShowing=true')) throw new Error('desbloqueie o celular');
  await shell(`am force-stop ${APP}`);
  await startApp();
  await sleep(3000);
  // The login left by another run is refused by this new server.
  await type('Nome de usuário', 'ana');
  await type('Senha', 'senha-teste');
  await shell('input keyevent 111'); // the keyboard may cover the button
  await sleep(600);
  await tap('Entrar');
  await onPhone('Conversas', 'o celular entrou na conta');
}

/** How much the letters of a button stand out from it, from 1 to 21. Looks at
 * nothing but the inside of the button. */
async function contrast([x1, y1, x2, y2]) {
  const { stdout } = await run(ADB, ['-s', serial, 'exec-out', 'screencap'], { maxBuffer: 1 << 26, encoding: 'buffer' });
  const width = stdout.readUInt32LE(0);
  const [marginX, marginY] = [(x2 - x1) >> 2, (y2 - y1) >> 2]; // the corners are round
  const colors = new Map();
  for (let y = y1 + marginY; y < y2 - marginY; y++) {
    for (let x = x1 + marginX; x < x2 - marginX; x++) {
      const color = stdout.readUIntBE(16 + (y * width + x) * 4, 3);
      colors.set(color, (colors.get(color) || 0) + 1);
    }
  }
  const light = (color) => {
    const [r, g, b] = [color >> 16, (color >> 8) & 255, color & 255].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [[fill]] = [...colors].sort((a, b) => b[1] - a[1]);
  const against = (color) => (Math.max(light(color), light(fill)) + 0.05) / (Math.min(light(color), light(fill)) + 0.05);
  return Math.max(...[...colors].filter(([, count]) => count > 30).map(([color]) => against(color)));
}

/** Finds buttons of the notification that says `text`, one of Orbit's, and
 * presses the first, unless told not to. Reads the shade, where other apps may
 * have theirs, but tells nothing about them. The buttons have to be readable;
 * `least`: how much their letters stand out, less where the phone picks the colors. */
async function pressNotification(text, button, { others = [], press = true, least = 4 } = {}) {
  const find = (xml, label) => {
    const [, bounds] = xml.match(new RegExp(`(?:text|content-desc)="${label}"[^>]*bounds="([^"]*)"`)) || [];
    if (!bounds) return null;
    return bounds.match(/\d+/g).map(Number);
  };
  await shell('cmd statusbar expand-notifications');
  try {
    for (let i = 0; i < 8; i++) {
      await sleep(500);
      const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty').catch(() => '');
      const at = find(xml, button);
      if (at) {
        for (const label of [button, ...others]) {
          const place = find(xml, label);
          if (!place) throw new Error(`"${label}" não está na notificação do Orbit`);
          const readable = await contrast(place);
          if (readable < least) throw new Error(`mal se lê "${label}" na notificação: contraste ${readable.toFixed(1)}`);
        }
        if (press) await shell(`input tap ${(at[0] + at[2]) >> 1} ${(at[1] + at[3]) >> 1}`);
        return;
      }
      const row = find(xml, text); // still folded: pull it open
      if (row) {
        const [x, y] = [(row[0] + row[2]) >> 1, (row[1] + row[3]) >> 1];
        await shell(`input swipe ${x} ${y} ${x} ${y + 400} 400`);
      }
    }
    throw new Error(`"${button}" não está na notificação do Orbit`);
  } finally {
    await shell('cmd statusbar collapse');
    await sleep(600);
  }
}

/** Orbit's own notifications at this moment: [{ title, text }], without the
 * one Android adds to gather them. */
async function notifications() {
  const all = await shell('dumpsys notification --noredact');
  const [list] = all.slice(all.indexOf('Notification List:')).split(/\n {0,2}\S/);
  return list.split('NotificationRecord(').slice(1).filter((one) => one.includes(`pkg=${APP} `) && !one.includes('AUTOGROUP_SUMMARY')).map((one) => {
    const read = (name) => (one.match(new RegExp(`android\\.${name}=\\w+ \\((.*)\\)`)) || [])[1];
    return { title: read('title'), text: read('text') };
  });
}

/** Delivers an alert as Google would: see TestAlertReceiver.kt. */
async function sendAlert(data) {
  const extras = Object.entries(data).map(([name, value]) => `--es ${name} '${value}'`).join(' ');
  await shell(`am broadcast -n ${APP}/${CODE}.push.TestAlertReceiver ${extras}`);
}

/** Leaves the app and has Android close it, as it does by itself when it
 * needs the memory. Alerts still arrive, unlike after a forced stop. */
async function killApp() {
  await shell('input keyevent 3');
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    await shell(`am kill ${APP}`);
    if (!(await shell(`pidof ${APP} || true`)).trim()) return;
  }
  throw new Error('o Android não fechou o Orbit');
}

const lockPhone = () => shell('cmd accessibility call-system-action 8');

// Between one screen and the next there is none in front, and grep finds nothing.
const asking = async () => (await shell('dumpsys activity activities | grep topResumedActivity || true')).includes('.MediaProjectionPermissionActivity ');

/** Android's question before a capture, answered with yes. Nothing else of
 * the system is ever touched. withAnswer: what to do at the same moment. */
async function allowCapture(withAnswer) {
  for (let i = 0; i < 30; i++) {
    if (await asking()) {
      const xml = await adb('exec-out', 'uiautomator', 'dump', '/dev/tty').catch(() => '');
      const [, bounds] = xml.match(/resource-id="android:id\/button1"[^>]*bounds="([^"]*)"/) || [];
      if (bounds) {
        const [x1, y1, x2, y2] = bounds.match(/\d+/g).map(Number);
        await Promise.all([shell(`input tap ${(x1 + x2) >> 1} ${(y1 + y2) >> 1}`), withAnswer?.()]);
        return;
      }
    }
    await sleep(300);
  }
  throw new Error('o Android não perguntou sobre a captura');
}

const QUALITIES = ['smooth', 'sharp', 'light'];
const [LAST_ROW_DP, ROW_DP] = [53, 52]; // where the choices are from the bottom up, in mobile/src/components/Sheet.js

/** Shares the phone's screen from the call screen, with a quality. */
async function shareFromPhone(quality, { withAnswer } = {}) {
  await tapInCall('share');
  await sleep(900);
  const marked = await findColor(0xa78bfa, { lower: true }); // the check beside the usual one
  if (!marked.count) throw new Error('a escolha da qualidade não abriu no celular');
  const density = Number((await shell('wm density')).match(/(\d+)\s*$/)[1]) / 160;
  const usual = QUALITIES.length - 1 - Math.round(((marked.height - marked.y) / density - LAST_ROW_DP) / ROW_DP);
  const rows = QUALITIES.indexOf(quality) - usual;
  await shell(`input tap ${marked.width >> 1} ${Math.round(marked.y + rows * ROW_DP * density)}`);
  await allowCapture(withAnswer);
}

/** Whether Android has the app using the microphone at this moment. */
const recording = async () => (await shell('dumpsys audio')).split(/^riid /m)
  .some((entry) => /^\d+; active\? true/.test(entry) && entry.includes(`pack:${APP} `));

/** Leaves the phone as it was, with the app closed. */
async function closePhone() {
  if (!serial) return;
  if (await asking().catch(() => false)) await shell('input keyevent 4').catch(() => {}); // the same as "cancel"
  await shell(`am force-stop ${APP}`).catch(() => {});
}

module.exports = {
  APP, PORT, adb, shell, findPhone, openPhone, startApp, closePhone, reopenTunnel, orbitInFront, findColor, tapInCall, screen, onPhone, tap, recording,
  pressNotification, shareFromPhone, killApp, lockPhone, notifications, sendAlert,
};
