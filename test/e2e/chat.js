// Two real Orbit windows of the same account and a friend writing to them,
// against a local server with a fake database (npm run test:chat).
const assert = require('node:assert/strict');

const PORT = 4732; // the only local port the app's content policy allows
process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { connect, call, register, befriend, pause } = require('../helpers/server');
const { startServer } = require('../../server/index');
const { createWindows } = require('./windows');

const DEADLINE_MS = 60000;
const { openWindow, closeAll } = createWindows('chat', ['janela 1', 'janela 2']);

async function setup({ run }) {
  await run(`(() => {
    // Which window Windows puts in front is not up to the test.
    window.focused = true;
    document.hasFocus = () => window.focused;
    window.focusOn = (value) => { window.focused = value; window.dispatchEvent(new Event(value ? 'focus' : 'blur')); };
    window.row = (id) => document.querySelector('[data-peer="' + id + '"]');
    window.preview = (id) => row(id)?.querySelector('.dm-row-preview').textContent.trim();
    window.badge = (id) => row(id)?.querySelector('.dm-row-unread')?.textContent || '';
    window.railBadge = (id) => document.querySelector('[data-rail-group="' + id + '"] .rail-badge')?.textContent || '';
    window.lines = () => [...document.querySelectorAll('#chat-messages .msg-text')].map((n) => n.textContent.trim()).join('|');
    window.typeAndSend = (text) => {
      const input = document.getElementById('chat-input');
      input.value = text;
      input.dispatchEvent(new Event('input'));
      document.getElementById('chat-send-btn').click();
    };
  })()`);
}

async function main() {
  await startServer('fake://chat', { port: PORT });
  const url = `http://127.0.0.1:${PORT}`;
  const [ana, bia] = [connect(url), connect(url)];
  const { user: anaUser, token } = await register(ana, 'ana');
  const { user: biaUser } = await register(bia, 'bia');
  await befriend(ana, bia, biaUser);
  const { group } = await call(ana, 'group:create', { name: 'turma', memberIds: [biaUser.id] });
  await pause(5);
  const say = (text) => call(bia, 'message:send', { to: anaUser.id, text });
  await say('um');
  await pause(5);
  await say('dois');
  await call(bia, 'group:message:send', { groupId: group.id, text: '@todos', mentionAll: true });
  ana.disconnect();

  let [a, b] = await Promise.all([openWindow(0, token, setup), openWindow(1, token, setup)]);
  const [dm, id] = [JSON.stringify(biaUser.id), JSON.stringify(group.id)];
  for (const w of [a, b]) {
    await w.until(`preview(${dm}) === 'dois' && badge(${dm}) === '2'`, 'a lista já abre com a última mensagem e as não lidas');
    await w.until(`railBadge(${id}) === '@'`, 'a menção no grupo aparece');
  }

  await a.run(`row(${dm}).click()`);
  await a.until(`lines() === 'um|dois' && badge(${dm}) === ''`, 'abrir a conversa lê');
  await b.until(`badge(${dm}) === ''`, 'ler na janela 1 limpa a janela 2');

  await b.run(`focusOn(false); row(${dm}).click()`);
  await b.until(`lines() === 'um|dois'`, 'janela 2 com a conversa aberta, sem foco');
  await a.run(`typeAndSend('três')`);
  await a.until(`lines() === 'um|dois|três' && document.getElementById('chat-input').value === ''`, 'janela 1 envia');
  await b.until(`lines() === 'um|dois|três' && preview(${dm}) === 'Você: três'`, 'a mensagem aparece na janela 2');

  await a.run(`focusOn(false)`);
  await say('quatro');
  for (const w of [a, b]) await w.until(`lines().endsWith('quatro') && badge(${dm}) === '1'`, 'sem foco, continua não lida');
  a.kill();
  a = await openWindow(0, token, setup);
  await a.until(`badge(${dm}) === '1'`, 'fechar e abrir mantém a contagem');
  await b.run(`focusOn(true)`);
  await b.until(`badge(${dm}) === ''`, 'voltar para a janela lê');
  await a.until(`badge(${dm}) === ''`, 'e limpa a outra');

  await b.run(`(() => { const rows = document.querySelectorAll('#chat-messages [data-action="edit"]'); rows[rows.length - 1].click(); })()`);
  await b.run(`(() => {
    const input = document.querySelector('.msg-edit-input');
    input.value = 'três! @bia https://a.com/?a=1&b=2';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  })()`);
  await b.until(`lines().includes('três! @bia https://a.com/?a=1&b=2 (editada)|quatro')`, 'editar atualiza a mensagem');
  assert.equal(await b.run(`document.querySelector('#chat-messages .mention').textContent + ' ' + document.querySelector('#chat-messages a').href`), '@bia https://a.com/?a=1&b=2');
  await a.run(`row(${dm}).click()`);
  await a.until(`lines().includes('(editada)|quatro')`, 'a edição aparece na outra janela');

  await call(bia, 'group:delete', { groupId: group.id });
  await call(bia, 'profile:update', { username: 'bianca' });
  await a.until(`row(${dm}).textContent.includes('bianca')`, 'o nome novo da amiga aparece');
  bia.disconnect();
}

async function finish(err) {
  await closeAll();
  console.log(err ? `CHAT FAIL ${err.stack}` : 'CHAT PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
