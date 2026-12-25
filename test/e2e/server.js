// A server with made-up people, for trying the phone or desktop app by hand
// (npm run server:test). Everything is in memory and gone when it stops.
require('../helpers/fakeMongo');
const { connect, call, register, befriend, pause } = require('../helpers/server');
const { startServer } = require('../../server/index');

const PORT = 4732; // the only local port the desktop app may talk to
const PASSWORD = 'senha-teste'; // what register() uses for everyone
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function main() {
  await startServer('fake://manual', { port: PORT });
  const people = {};
  for (const name of ['ana', 'bia', 'caio', 'davi', 'Maria Eduarda Nascimento', 'zeca']) {
    const socket = connect(`http://127.0.0.1:${PORT}`);
    people[name] = { socket, ...await register(socket, name) };
  }
  const { ana, bia, caio, davi, zeca, 'Maria Eduarda Nascimento': maria } = people;
  for (const friend of [bia, caio, davi, maria]) await befriend(ana.socket, friend.socket, friend.user);
  await call(zeca.socket, 'friend:request', { username: ana.user.username, tag: ana.user.tag });
  await call(bia.socket, 'profile:update', {
    avatar: { type: 'image', dataUrl: `data:image/png;base64,${PNG}` }, statusMessage: 'jogando', profileColor: '#0e7c86',
  });
  const { group } = await call(ana.socket, 'group:create', { name: 'turma', memberIds: [bia, caio, davi].map((p) => p.user.id) });
  await pause(5);
  for (let i = 1; i <= 220; i++) {
    const from = i % 3 ? bia : ana;
    await call(from.socket, 'group:message:send', { groupId: group.id, text: `mensagem ${i}` });
  }
  await call(bia.socket, 'message:send', { to: ana.user.id, text: 'oi! viu https://exemplo.com ?' });
  await call(maria.socket, 'message:send', { to: ana.user.id, text: 'Uma mensagem bem comprida para ver como ela aparece na lista de conversas' });
  ana.socket.disconnect();
  davi.socket.disconnect();
  console.log(`Servidor de teste em http://localhost:${PORT}. Contas: ${Object.keys(people).join(', ')}. Senha: ${PASSWORD}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
