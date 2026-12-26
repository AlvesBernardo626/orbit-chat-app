// Shares screens between real Orbit windows and a real phone, both ways. Same
// needs as phone.js:
//
//   npm run test:phone:share                    everything
//   node test/e2e/phoneShare.js watch group     only some parts: watch,
//                                               qualities, together, group, crowd, lock
//
// Everything on the phone's screen goes to windows on this computer meanwhile.
// Android asks before each capture, and here the script answers for whoever
// owns the phone: get their word before running it.
const assert = require('node:assert/strict');
const {
  PORT, closePhone, findColor, findPhone, onPhone, openPhone, orbitInFront, pressNotification, reopenTunnel, shareFromPhone,
  shell, tap, tapInCall,
} = require('./phoneControls');

process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { startServer } = require('../../server/index');
const { MOBILE_PRESETS } = require('../../shared/client/shareQuality.js'); // an ES module; Node loads it all the same
const { createAccounts } = require('./people');
const { exposeScreens } = require('./screens');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 300000;
const NAMES = ['ana', 'bia', 'caio', 'davi', 'zeca'];
const GUEST = 'gil';
// Between the green of the pretend screen, #00c853, and how some decoders show it, #13e858: a canvas is sent in other color rules.
const GREEN = 0x08d755;
const { openWindow, closeAll } = createWindows('share', ['ana (PC)', ...NAMES.slice(1)]);

const TALKING = `one.pc && one.pc.connectionState === 'connected' && flows(one.pc, 'audio')`;

/** Waits for the phone to show the green screen; `large`: filling it. */
async function phoneShowsGreen(what, { large = false, gone = false } = {}) {
  let seen;
  for (let i = 0; i < 25; i++) {
    seen = await findColor(GREEN, { near: 24 });
    const enough = seen.count > (large ? 1_000_000 : 100_000);
    if (seen.width && enough !== gone) { console.log('ok:', what); return seen; }
    await sleep(300);
  }
  throw new Error(`não aconteceu no celular: ${what} (${JSON.stringify(seen)})`);
}

async function arrives(window, read, check, what, tries = 20) {
  let seen;
  for (let i = 0; i < tries; i++) {
    seen = await window.run(`${read}()`);
    if (seen && check(seen)) { console.log(`ok: ${what} (${seen.width}x${seen.height}, ${seen.fps} quadros, ${seen.kbps} kbps, ${seen.codec})`); return seen; }
    if (!seen) await sleep(500);
  }
  throw new Error(`não aconteceu: ${what} (${JSON.stringify(seen)})`);
}

async function watchThePc(bia) {
  await bia.run('one.toggleScreenShare()');
  const small = await phoneShowsGreen('a tela do PC aparece na chamada do celular');
  await bia.until(`(async () => [...(await one._screenAudioSender.getStats()).values()].some((s) => s.type === 'remote-inbound-rtp' && s.packetsLost >= 0 && s.roundTripTimeMeasurements > 0))()`, 'o som dela chega ao celular');
  await shell(`input tap ${small.x} ${small.y}`);
  const full = await phoneShowsGreen('tocar mostra em tela cheia', { large: true });
  assert.ok(full.width > full.height, 'a tela cheia deveria estar deitada');
  console.log('ok: e deita o celular');
  await shell('input keyevent 4');
  await sleep(1500);
  const back = await phoneShowsGreen('voltar mostra a chamada de novo');
  assert.ok(back.width < back.height, 'a chamada deveria estar em pé');
  await shell(`input tap ${back.x} ${back.y}`);
  await phoneShowsGreen('de novo em tela cheia', { large: true });
  await bia.run('one.toggleScreenShare()');
  const over = await phoneShowsGreen('parar no PC tira a tela do celular', { gone: true });
  assert.ok(over.width < over.height, 'deveria ter voltado para a chamada, em pé');
}

/** The PC shares too, so there is something moving on the phone to capture. */
async function shareEachQuality(bia) {
  await bia.run('one.toggleScreenShare()');
  await phoneShowsGreen('o PC transmite');
  for (const [quality, name] of [['smooth', 'Jogos e vídeos'], ['sharp', 'Texto nítido'], ['light', 'Internet lenta']]) {
    const { height, frameRate, bitrate } = MOBILE_PRESETS.presets[quality];
    await shareFromPhone(quality);
    await arrives(bia, 'fromPhone', (v) => (
      Math.min(v.width, v.height) <= height * 1.1 && v.height > v.width
      && v.fps <= frameRate * 1.1 && v.fps >= frameRate * 0.9 && v.kbps <= bitrate / 1000 * 1.1
    ), `a tela do celular chega em "${name}"`);
    if (quality !== 'light') {
      await tapInCall('share');
      await bia.until('!one.remoteSharing', 'parar no celular some do PC');
    }
  }
  const { x, y } = await phoneShowsGreen('ainda se vê o PC enquanto transmite');
  await shell(`input tap ${x} ${y}`);
  // The image only turns when the phone is really tilted, which nothing here can do.
  await arrives(bia, 'fromPhone', (v) => v.fps > 0, 'a imagem segue chegando com a tela do celular deitada');
  await shell('input keyevent 4');
  await sleep(1500);
  await pressNotification('Transmitindo a tela', 'Parar');
  await bia.until('!one.remoteSharing', '"Parar" na notificação para a transmissão');
  await bia.until(TALKING, 'e a conversa continua');
  await bia.run('one.toggleScreenShare()');
  await phoneShowsGreen('o PC para também', { gone: true });
}

async function shareTogether(bia) {
  for (let i = 1; i <= 3; i++) {
    await shareFromPhone('smooth', { withAnswer: () => bia.run('one.toggleScreenShare()') });
    await phoneShowsGreen(`juntos (${i}): o celular vê o PC`);
    await arrives(bia, 'fromPhone', () => true, `juntos (${i}): o PC vê o celular`);
    await Promise.all([tapInCall('share'), bia.run('one.toggleScreenShare()')]);
    await bia.until('!one.remoteSharing', `juntos (${i}): o celular para`);
    await phoneShowsGreen(`juntos (${i}): o PC para`, { gone: true });
  }
}

async function shareWithGroup(windows, group) {
  const [bia, caio, ...rest] = windows;
  await bia.run(`many.startGroupCall(${JSON.stringify(group)})`);
  await tap('Atender');
  for (const window of [caio, ...rest]) {
    await window.until(`many.state === 'ringing'`, 'o grupo toca');
    await window.run('many.acceptIncoming()');
  }
  await Promise.all(windows.map((window, i) => window.until('hearsEveryone(4)', `${NAMES[i + 1]} ouve os outros quatro`)));
  await shareFromPhone('smooth');
  await Promise.all(windows.map((window, i) => arrives(window, 'fromPhoneInGroup', () => true, `${NAMES[i + 1]} vê a tela do celular`)));
  await caio.run('many.leaveCall()');
  await bia.until('many.peers.size === 3', 'caio sai');
  await caio.run(`many.joinActiveCall(${JSON.stringify(group)})`);
  await arrives(caio, 'fromPhoneInGroup', () => true, 'quem entra depois também vê');
}

/** Last, because it leaves the phone locked. */
/** Past four people watching, each one gets a smaller image. */
async function shareWithCrowd(windows, group, guest) {
  await Promise.all(windows.map((window, i) => arrives(window, 'fromPhoneInGroup', ({ width }) => width > 700, `${NAMES[i + 1]} recebe a imagem inteira`, 40)));
  await windows[0].run(`guestJoins(${JSON.stringify(guest.token)}, ${JSON.stringify(group)})`);
  await windows[0].until('hearsEveryone(5)', 'chega a quinta pessoa');
  await sleep(25000); // the image starts small for everyone and grows
  await Promise.all(windows.map((window, i) => arrives(window, 'fromPhoneInGroup', ({ width }) => width <= 360, `com cinco assistindo, ${NAMES[i + 1]} recebe a imagem menor`)));
  await windows[0].run('guest.leaveCall()');
  await windows[0].until('hearsEveryone(4)', 'a quinta pessoa sai');
}

async function lockWhileSharing(windows) {
  await shell('cmd accessibility call-system-action 8');
  await sleep(2000);
  await reopenTunnel();
  await windows[0].until(`![...many.peers.values()].some((e) => e.remoteSharing)`, 'bloquear o celular encerra a transmissão');
  await sleep(3000);
  await windows[0].until('hearsEveryone(4)', 'e a chamada segue');
  for (const window of windows) await window.run('many.leaveCall()');
}

async function main() {
  await findPhone();
  await startServer('fake://share', { port: PORT });
  const { users, group } = await createAccounts(PORT, [...NAMES, GUEST]);
  const [ana, ...others] = users;
  const guest = others.pop();
  const [, ...windows] = await Promise.all([openPhone(), ...others.map(({ token }, i) => openWindow(i + 1, token, exposeScreens))]);
  const [bia] = windows;
  const alone = { watch: watchThePc, qualities: shareEachQuality, together: shareTogether };
  const wanted = process.argv.slice(2);
  const asked = (part) => !wanted.length || wanted.includes(part);
  await bia.run(`one.startCall(${JSON.stringify(ana.user)})`);
  await tap('Atender');
  await bia.until(TALKING, 'o PC e o celular conversam');
  for (const part of Object.keys(alone).filter(asked)) await alone[part](bia);
  await bia.run('one.endCall()');
  await onPhone('Conversas', 'a chamada acaba e a tela fecha');
  if (!['group', 'crowd', 'lock'].some(asked)) return;
  await shareWithGroup(windows, group);
  if (asked('crowd')) await shareWithCrowd(windows, group, guest);
  if (!asked('lock')) return;
  await lockWhileSharing(windows);
  assert.equal(await orbitInFront().catch(() => false), false);
}

async function finish(err) {
  await closePhone();
  await closeAll();
  console.log(err ? `PHONE FAIL ${err.stack}` : 'PHONE PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
