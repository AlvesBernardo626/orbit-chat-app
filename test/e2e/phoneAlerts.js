// What a real phone shows of calls and messages while the app is closed. Needs
// an unlocked phone within adb's reach (USB or Wi-Fi) with the test version of
// the app, as test:phone does:
//
//   npm run test:phone:alerts            everything
//   npm run test:phone:alerts native     only these parts, in this order
//
// `missing` needs the app built with a google-services.json (BUILD.md), even a
// made-up one: without it the app only says that Google is missing.
//
// Google is left out: alerts are delivered by adb. To have it deliver them,
// give the path of the server's credential in ORBIT_FIREBASE_CREDENTIAL, with
// the app built with the google-services.json of the same project. Nothing of
// that file is ever shown. Not for `native`, which depends on the order.
//
// It rings out loud. The
// phone is ana, who ends up with it locked.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  APP, PORT, closePhone, findPhone, killApp, lockPhone, notifications, onPhone, openPhone, pressNotification, recording,
  reopenTunnel, sendAlert, shell, startApp, tap, tapInCall,
} = require('./phoneControls');

process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

const { collection } = require('../helpers/fakeMongo');
const { call: ask, connect } = require('../helpers/server');
const { startServer } = require('../../server/index');
const { createPush } = require('../../server/push');
const { createAccounts, exposeCalls } = require('./people');
const { createWindows, sleep } = require('./windows');

const DEADLINE_MS = 360000;
const DATABASE = 'fake://phone-alerts';
const BACKGROUND_MS = 3000; // instead of the usual 30 s
// Samsung paints the buttons of every app's calls its own way: white on a light green.
const CALL_BUTTONS = { least: 2 };
const NOTIFY = 'android.permission.POST_NOTIFICATIONS';
const TALKING = `one.pc && one.pc.connectionState === 'connected' && flows(one.pc, 'audio')`;
const { openWindow, closeAll } = createWindows('phoneAlerts', ['ana (PC)', 'bia', 'caio']);
const CREDENTIAL = process.env.ORBIT_FIREBASE_CREDENTIAL;
const google = CREDENTIAL && createPush({ serviceAccount: fs.readFileSync(CREDENTIAL, 'utf8') });
const push = google ? {
  enabled: google.enabled,
  async send(ids, data, options) {
    const since = Date.now();
    const result = await google.send(ids, data, options);
    console.log(`   Google aceitou ${result.delivered.length} de ${ids.length} (${data.type}) em ${Date.now() - since} ms`);
    return result;
  },
} : {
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
  for (const end = Date.now() + (google ? 20000 : 5000); Date.now() < end;) {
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

    const left = call();
    await sendAlert(left);
    await shows([left], 'toca de novo');
    await killApp(); // as Android does whenever it needs the memory
    await sendAlert(over(left));
    await shows([], 'some mesmo que o Android tenha fechado o app enquanto tocava');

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

  /** The same person on the PC, a group, someone who gives up, and who asked
   * not to be disturbed. */
  async others() {
    await openBia();
    const ana = people.users[0];
    const anaPc = await openWindow(0, people.anaAgain, exposeCalls);
    await killApp();
    await callAna('também no celular');
    await anaPc.until(`one.state === 'ringing'`, 'e no PC');
    await anaPc.run('one.acceptIncoming()');
    await shows([], 'atender no PC cala o celular fechado');
    await bia.until(TALKING, 'a conversa é com o PC');
    await bia.run('one.endCall()');

    await callAna('de novo');
    const since = Date.now();
    await bia.run('one.cancelOutgoing()');
    await shows([], 'quem ligou desistiu');
    const took = Date.now() - since;
    assert.ok(took < 3000, `demorou ${took} ms para parar de tocar`);
    console.log(`ok: para de tocar em ${took} ms`);

    await bia.run(`many.startGroupCall(${JSON.stringify(people.group)})`);
    await shows([{ title: 'turma', text: 'bia iniciou uma chamada em grupo' }], 'o grupo toca com o app fechado');
    await pressNotification('bia iniciou uma chamada em grupo', 'Atender', CALL_BUTTONS);
    await bia.until('hearsEveryone(1)', 'bia ouve o celular no grupo');
    await tapInCall('hangUp');
    await bia.run('many.leaveCall()');
    await anaPc.run('net.disconnect()'); // or messages would only go there
    await killApp();

    const socket = connect(`http://localhost:${PORT}`);
    await ask(socket, 'auth:session', { token: ana.token });
    await ask(socket, 'status:update', { status: 'dnd' });
    socket.disconnect();
    const caio = connect(`http://localhost:${PORT}`);
    await ask(caio, 'auth:session', { token: people.users[2].token });
    await ask(caio, 'message:send', { to: ana.user.id, text: 'psiu' });
    caio.disconnect();
    await sleep(google ? 6000 : 2000);
    await shows([], 'em "Não perturbe", a mensagem não avisa');
    await callAna('em "Não perturbe"');
    await bia.run('one.cancelOutgoing()');
    await shows([], 'e para');
  },

  /** As after hours forgotten on a table: Android asleep for good, and the
   * app among those it hardly lets run, without the exception it asks for. */
  async asleep() {
    assert.ok(google, 'só faz sentido com o Google: defina ORBIT_FIREBASE_CREDENTIAL');
    // Whatever restarts the debugging ends the script: pretending the phone is
    // unplugged does, and so does locking it, which is why it comes first.
    assert.doesNotMatch(await shell('dumpsys battery'), /powered: true/, 'tire o celular do carregador');
    await openBia();
    await killApp();
    await lockPhone();
    await sleep(4000);
    await reopenTunnel();
    const script = Buffer.from(ASLEEP).toString('base64');
    await shell(`echo ${script} | base64 -d > ${ON_PHONE}.sh; rm -f ${ON_PHONE}.log; setsid nohup sh ${ON_PHONE}.sh > /dev/null 2>&1 < /dev/null &`);
    await sleep(15000);
    await bia.run(`one.startCall(${JSON.stringify(people.users[0].user)})`);
    await sleep(12000);
    await bia.run('one.cancelOutgoing()');
    let log = '';
    for (let i = 0; i < 60 && !log.includes('restored'); i++) {
      await sleep(2000);
      log = await shell(`cat ${ON_PHONE}.log`).catch(() => ''); // not reachable while asleep
    }
    const seen = log.trim().split(/\r?\n/);
    console.log(`   no celular: ${seen.filter((line, n) => line.slice(11) !== seen[n - 1]?.slice(11)).join(' | ')}`);
    assert.ok(log.includes('restored'), 'o celular não voltou ao normal');
    const rang = seen.findIndex((line) => line.endsWith('ringing'));
    assert.ok(rang > 0 && / IDLE quiet$/.test(seen[rang - 1]), 'deveria tocar em sono profundo');
    assert.ok(seen.slice(rang).some((line) => line.endsWith('quiet')), 'deveria parar de tocar');
    console.log('ok: toca em sono profundo, e para');
    await shell(`rm -f ${ON_PHONE}.sh ${ON_PHONE}.log`);
  },

  /** Closed in the list of recent apps, which is what people do. */
  async recents() {
    await openBia();
    await startApp();
    await onPhone('Conversas');
    const [, task] = (await shell('dumpsys activity recents')).match(new RegExp(`Recent #\\d+: Task\\{\\w+ #(\\d+) .*:${APP.replaceAll('.', '\\.')}[ }]`)) || [];
    assert.ok(task, 'o Orbit deveria estar entre os recentes');
    await shell('input keyevent 3');
    await sleep(1000);
    await shell(`am stack remove ${task}`);
    for (let i = 0; i < 20 && (await shell(`pidof ${APP} || true`)).trim(); i++) await sleep(500);
    assert.equal((await shell(`pidof ${APP} || true`)).trim(), '', 'o Android deveria ter encerrado o Orbit');
    await callAna('fechado pelos recentes');
    await answerAndTalk();
  },

  /** With the sound off, which only the owner of the phone can choose. */
  async silent() {
    const setting = async (name) => (await shell(`settings get global ${name}`)).trim();
    const mode = { 0: 'silencioso', 1: 'vibrar' }[await setting('mode_ringer')];
    assert.ok(mode, 'ponha o celular no silencioso ou para vibrar');
    assert.equal(await setting('zen_mode'), '0', 'desligue o "Não perturbe" do celular');
    await openBia();
    await killApp();
    const rings = async () => (await shell('dumpsys vibrator_manager')).split('\n').filter((line) => line.includes('usage: RINGTONE') && line.includes(APP)).map((line) => line.trim()).sort(); // by time
    const before = (await rings()).at(-1);
    await callAna(`com o celular em "${mode}"`);
    await sleep(6000);
    await bia.run('one.cancelOutgoing()');
    await shows([], 'e para');
    await sleep(1000);
    const last = (await rings()).at(-1);
    console.log(`   vibração: ${last && last !== before ? last.match(/duration: *(\d+ms)/)[1] : 'nenhuma'}`);
    assert.equal(!!last && last !== before, mode === 'vibrar', 'deveria vibrar só em "vibrar"');
  },

  /** Leaving the account: whatever still comes for it is ignored. */
  async leave() {
    const { pushId } = phoneSession();
    await startApp();
    await tap('Você');
    await onPhone('Status');
    await shell('input swipe 500 1500 500 500 300');
    await sleep(800);
    await tap('Sair da conta');
    await tap(/^sair$/i); // Android writes it in capitals
    await onPhone('Entrar', 'o celular saiu da conta');
    assert.ok(!phoneSession()?.pushId || phoneSession().pushId !== pushId, 'o servidor ainda avisaria este celular');
    await killApp();
    if (google) await push.send([pushId], call(), { ttlSeconds: 45 });
    else await sendAlert(call());
    await sleep(google ? 8000 : 2000);
    await shows([], 'nada mais chega');
  },

  /** The page of what is missing: each thing taken away shows up there, its
   * button opens the right page of Android's, and giving it back removes it. */
  async missing() {
    const resumed = async () => ((await shell('dumpsys activity activities | grep topResumedActivity || true')).match(/ ([\w.]+\/[\w.$]+) /) || [])[1] || '';
    const battery = (sign) => shell(`dumpsys deviceidle whitelist ${sign}${APP}`);
    const fullScreen = (mode) => shell(`cmd appops set ${APP} USE_FULL_SCREEN_INTENT ${mode}`);
    const taken = {
      battery: { take: () => battery('-'), give: () => battery('+'), action: 'Permitir em segundo plano', page: /RequestIgnoreBatteryOptimizations/ },
      fullScreen: { take: () => fullScreen('deny'), give: () => fullScreen('allow'), action: 'Permitir tela cheia', page: /FullScreenIntent/ },
      // As if refused for good, so that the app does not ask again. Android closes it then.
      notifications: {
        take: async () => { await shell(`pm revoke ${APP} ${NOTIFY}`); await shell(`pm set-permission-flags ${APP} ${NOTIFY} user-set user-fixed`); },
        give: async () => { await shell(`pm clear-permission-flags ${APP} ${NOTIFY} user-set user-fixed`); await shell(`pm grant ${APP} ${NOTIFY}`); },
        action: 'Permitir notificações', page: /AppNotificationSettings/, closes: true,
      },
    };
    await battery('+');
    await fullScreen('allow');
    const openPage = async () => {
      await tap('Você');
      await onPhone('Status');
      await shell('input swipe 500 1500 500 500 300'); // the row is further down
      await sleep(800);
      await tap(/^Receber chamadas/);
    };
    await openPage();
    await onPhone('Tudo certo para receber chamadas', 'nada falta');
    try {
      for (const [name, { take, give, action, page, closes }] of Object.entries(taken)) {
        await shell('input keyevent 3');
        await take();
        await startApp();
        if (closes) await openPage();
        await tap(action);
        let seen = '';
        for (let i = 0; i < 15 && !page.test(seen); i++) { await sleep(400); seen = await resumed(); }
        assert.match(seen, page, `a página de ${name}, e não ${seen}`);
        console.log(`ok: ${name} aparece como falta e abre ${seen}`);
        await shell('input keyevent 3');
        await give();
        await startApp();
        await onPhone('Tudo certo para receber chamadas', `${name} de volta, sai da lista`);
      }
    } finally {
      for (const { give } of Object.values(taken)) await give();
    }
  },

  /** Leaves the phone locked. */
  async locked() {
    await openBia();
    await killApp();
    await lockPhone();
    await sleep(4000);
    await reopenTunnel();
    const ringing = call({ title: 'turma', text: 'bia iniciou uma chamada em grupo', kind: 'group', id: 'g1' });
    await deliver(ringing);
    const onTop = async () => (await shell('dumpsys activity activities | grep topResumedActivity || true')).includes('.push.IncomingCallActivity');
    for (let i = 0; i < 15 && !await onTop(); i++) await sleep(400);
    assert.ok(await onTop(), 'a chamada deveria aparecer sobre o bloqueio');
    assert.match(await shell('dumpsys power | grep mWakefulness='), /Awake/, 'a tela deveria acender');
    console.log('ok: a tela acende e mostra a chamada sobre o bloqueio');
    await deliver(over(ringing));
    for (let i = 0; i < 25 && await onTop(); i++) await sleep(400);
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

// Run by the phone itself: asleep, it can't be reached from here. It writes
// down, each second, how deep Android sleeps and whether Orbit is ringing, and
// leaves everything as it was.
const ON_PHONE = '/data/local/tmp/orbit-asleep';
const ASLEEP = `
restore() {
  dumpsys deviceidle unforce
  am set-standby-bucket ${APP} active
  echo "$(date +%s) restored" >> ${ON_PHONE}.log
}
trap restore EXIT
dumpsys deviceidle whitelist -${APP}
am set-standby-bucket ${APP} rare
dumpsys deviceidle force-idle
n=0
while [ $n -lt 45 ]; do
  n=$((n + 1))
  state=quiet
  dumpsys notification --noredact | grep 'NotificationRecord(' | grep 'pkg=${APP} ' | grep -q 'id=72 ' && state=ringing
  echo "$(date +%s) $(dumpsys deviceidle get deep) $state" >> ${ON_PHONE}.log
  sleep 1
done
`;

const phoneSession = () => collection(DATABASE, 'sessions').docs.filter((s) => s.userId === people.users[0].user.id).at(-1);

const deliver = (data) => (google ? push.send([phoneSession().pushId], data, { ttlSeconds: 45 }) : sendAlert(data));

/** The phone tells the server where to alert it, or would if Google were there. */
async function alertable() {
  if (!google) { Object.assign(phoneSession(), { pushId: 'celular' }); return; }
  for (let i = 0; i < 50 && !phoneSession().pushId; i++) await sleep(500);
  assert.ok(phoneSession().pushId, 'o Google não identificou o celular');
  console.log('ok: o Google identificou o celular, e o servidor já sabe');
}

async function main() {
  const wanted = process.argv.slice(2);
  await findPhone();
  await startServer(DATABASE, { port: PORT, push, backgroundMs: BACKGROUND_MS });
  people = await createAccounts(PORT);
  await openPhone();
  await alertable();
  for (const name of wanted.length ? wanted : Object.keys(parts).filter((name) => !['asleep', 'silent'].includes(name))) {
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
