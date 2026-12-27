// What a real phone shows of calls and messages while the app is closed. Needs
// an unlocked phone within adb's reach (USB or Wi-Fi) with the test version of
// the app, as test:phone does:
//
//   npm run test:phone:alerts            everything
//   npm run test:phone:alerts native     only these parts, in this order
//
// It rings out loud. Google is left out: alerts are delivered by adb. The
// phone is ana, who ends up with it locked.
const assert = require('node:assert/strict');
const {
  APP, PORT, closePhone, findPhone, killApp, lockPhone, notifications, onPhone, openPhone, pressNotification, recording,
  reopenTunnel, sendAlert, shell, startApp, tap, tapInCall,
} = require('./phoneControls');

process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

const { collection } = require('../helpers/fakeMongo');
const { call: ask, connect } = require('../helpers/server');
const { startServer } = require('../../server/index');
const { createAccounts, exposeCalls } = require('./people');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 240000;
const DATABASE = 'fake://phone-alerts';
const BACKGROUND_MS = 3000; // instead of the usual 30 s
// Samsung paints the buttons of every app's calls its own way: white on a light green.
const CALL_BUTTONS = { least: 2 };
const TALKING = `one.pc && one.pc.connectionState === 'connected' && flows(one.pc, 'audio')`;
const { openWindow, closeAll } = createWindows('phoneAlerts', ['ana (PC)', 'bia', 'caio']);
const push = {
  enabled: true,
  async send(ids, data) {
    await sendAlert(data);
    return { delivered: ids, gone: [] };
  },
};
let people;
let bia; // her window, opened when first needed
let calls = 0;

const call = (extra) => ({ type: 'call', kind: 'direct', id: 'bia', title: 'bia', text: 'Chamada de voz', ticket: `t${calls += 1}`, ...extra });
const over = ({ kind, id, ticket }) => ({ type: 'callOver', kind, id, ticket });
const message = (title, text) => ({ type: 'message', kind: 'dm', id: title, title, text });

/** Waits for exactly these notifications of Orbit's, in any order. */
async function shows(wanted, what) {
  const sorted = (list) => list.map(({ title, text }) => `${title}: ${text}`).sort();
  let seen;
  for (let i = 0; i < 12; i++) {
    seen = sorted(await notifications());
    if (seen.join() === sorted(wanted).join()) { console.log('ok:', what); return; }
    await sleep(400);
  }
  assert.deepEqual(seen, sorted(wanted), what);
}

const parts = {
  /** Without JavaScript, with the app closed by Android. */
  async native() {
    await killApp();
    const first = call();
    await sendAlert(first);
    await shows([{ title: 'bia', text: 'Chamada de voz' }], 'a chamada aparece com o app fechado');
    await pressNotification('Chamada de voz', 'Atender', { ...CALL_BUTTONS, others: ['Recusar'], press: false });
    console.log('ok: dá para ler Atender e Recusar');
    await sendAlert(over(call())); // of another call
    await sleep(800);
    await shows([first], 'o fim de outra chamada não a cala');
    await sendAlert(over(first));
    await shows([], 'quem ligou desistiu: some');

    const late = call();
    await sendAlert(over(late));
    await sendAlert(late);
    await sleep(1500);
    await shows([], 'um aviso atrasado de chamada que acabou não toca');

    await sendAlert(call());
    await shows([{ title: 'bia', text: 'Chamada de voz' }], 'a chamada seguinte toca');
    await pressNotification('Chamada de voz', 'Recusar', CALL_BUTTONS);
    await shows([], 'recusar tira a notificação');

    const hello = message('caio', 'Enviou uma mensagem');
    await sendAlert(hello);
    await sendAlert(hello);
    await sendAlert(message('bia', 'Enviou uma mensagem'));
    await shows([hello, { title: 'bia', text: 'Enviou uma mensagem' }], 'uma notificação por conversa');
    assert.equal((await shell(`dumpsys activity activities | grep -c 'topResumedActivity.*${APP}' || true`)).trim(), '0', 'nada abre sozinho');
    await startApp();
    await shows([], 'abrir pelo ícone limpa os avisos');
  },

  /** Calls and messages that come from the server, with the app closed. */
  async answer() {
    await openBia();
    await shell('input keyevent 3');
    await sleep(BACKGROUND_MS + 2500);
    await callAna('com o app dormindo');
    await answerAndTalk();

    await killApp();
    await callAna('com o app fechado');
    await answerAndTalk();

    await killApp();
    await callAna('para recusar');
    await pressNotification('Chamada de voz', 'Recusar', CALL_BUTTONS);
    await bia.until(`one.state === 'idle'`, 'recusar sem abrir o app avisa quem ligou');
    assert.equal((await shell(`dumpsys activity activities | grep -c 'topResumedActivity.*${APP}' || true`)).trim(), '0', 'recusar não abre o app');

    await callAna('para desistir');
    await pressNotification('Chamada de voz', 'Atender', CALL_BUTTONS);
    await bia.run('one.cancelOutgoing()');
    await onPhone('Conversas', 'quem atendeu tarde fica no app');
    await sleep(1500);
    assert.equal(await recording(), false, 'o microfone não deveria ligar');
    await shows([], 'nada continua tocando');
  },

  async message() {
    await killApp();
    const socket = connect(`http://localhost:${PORT}`);
    await ask(socket, 'auth:session', { token: people.users[2].token });
    await ask(socket, 'message:send', { to: people.users[0].user.id, text: 'cheguei' });
    socket.disconnect();
    await shows([{ title: 'caio', text: 'Enviou uma mensagem' }], 'a mensagem avisa, sem dizer o que é');
    await pressNotification('caio', 'Enviou uma mensagem');
    await onPhone('cheguei', 'o toque abre a conversa');
    await shows([], 'abrir o Orbit limpa os avisos');
    await shell('input keyevent 4');
  },

  /** Leaves the phone locked. */
  async locked() {
    await openBia();
    await killApp();
    await lockPhone();
    await sleep(4000);
    await reopenTunnel();
    const ringing = call({ title: 'turma', text: 'bia iniciou uma chamada em grupo', kind: 'group', id: 'g1' });
    await sendAlert(ringing);
    const onTop = async () => (await shell('dumpsys activity activities | grep topResumedActivity || true')).includes('.push.IncomingCallActivity');
    for (let i = 0; i < 15 && !await onTop(); i++) await sleep(400);
    assert.ok(await onTop(), 'a chamada deveria aparecer sobre o bloqueio');
    assert.match(await shell('dumpsys power | grep mWakefulness='), /Awake/, 'a tela deveria acender');
    console.log('ok: a tela acende e mostra a chamada sobre o bloqueio');
    await sendAlert(over(ringing));
    await sleep(1500);
    assert.ok(!await onTop(), 'a tela da chamada deveria fechar');
    console.log('ok: e fecha quando quem ligou desiste');

    await bia.run(`one.startCall(${JSON.stringify(people.users[0].user)})`);
    for (let i = 0; i < 15 && !await onTop(); i++) await sleep(400);
    await tap('Atender');
    await bia.until(TALKING, 'atende e fala sem desbloquear o celular');
    assert.equal(await locked(), true, 'o celular deveria continuar bloqueado');
    await shell('input keyevent 4');
    await sleep(800);
    await tapInCall('hangUp');
    await bia.until(`one.state === 'idle'`, 'desliga sem desbloquear, e voltar não sai da chamada');
    await sleep(1500);
    assert.equal(await locked(), true, 'o celular deveria continuar bloqueado');
    assert.ok(!(await shell('dumpsys window | grep mCurrentFocus')).includes(APP), 'o Orbit não deveria continuar à vista');
    assert.equal(await recording(), false, 'o microfone do celular continuou ligado');
    console.log('ok: depois da chamada volta a tela de bloqueio');
  },
};

const locked = async () => (await shell('dumpsys window')).includes('isKeyguardShowing=true');

async function openBia() {
  bia = bia || await openWindow(1, people.users[1].token, exposeCalls);
}

async function callAna(how) {
  await bia.until(`one.state === 'idle'`);
  await bia.run(`one.startCall(${JSON.stringify(people.users[0].user)})`);
  await shows([{ title: 'bia', text: 'Chamada de voz' }], `toca ${how}`);
}

async function answerAndTalk() {
  await pressNotification('Chamada de voz', 'Atender', CALL_BUTTONS);
  await bia.until(TALKING, 'o PC ouve o celular');
  await tapInCall('hangUp');
  await bia.until(`one.state === 'idle'`, 'e desliga');
}

/** What the phone would tell the server if Google were there. */
async function alertable() {
  const { id } = people.users[0].user;
  const sessions = collection(DATABASE, 'sessions').docs.filter((s) => s.userId === id);
  Object.assign(sessions.at(-1), { pushId: 'celular' });
}

async function main() {
  const wanted = process.argv.slice(2);
  await findPhone();
  await startServer(DATABASE, { port: PORT, push, backgroundMs: BACKGROUND_MS });
  people = await createAccounts(PORT);
  await openPhone();
  await alertable();
  for (const name of wanted.length ? wanted : Object.keys(parts)) {
    console.log(`-- ${name}`);
    await parts[name]();
  }
}

async function finish(err) {
  await closePhone();
  await closeAll();
  console.log(err ? `PHONE ALERTS FAIL ${err.stack}` : 'PHONE ALERTS PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
