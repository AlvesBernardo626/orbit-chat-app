// Updates the app on a real phone from inside it. Same needs as phone.js, plus
// the test version again with a larger number:
//
//   ORBIT_SERVER=local ORBIT_TEST_VERSION=1.9.1 ./gradlew assembleDebug    in mobile/android; keep a copy
//   npm run test:phone:update -- <the copy>                                after building the usual one again
//
// Whoever owns the phone allows the installation and confirms it, on the phone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const { APP, PORT, adb, closePhone, findPhone, onPhone, openPhone, shell, startApp, tap } = require('./phoneControls');

process.env.ORBIT_SERVER_URL = `http://localhost:${PORT}`;

require('../helpers/fakeMongo');
const { startServer } = require('../../server/index');
const { releaseInfo } = require('../../mobile/scripts/release-info');
const { createAccounts } = require('./people');
const { sleep } = require('./windows');

const DEADLINE_MS = 780000; // someone has to answer on the phone
const RELEASES_PORT = 4733; // mobile/src/server/local.js
const VERSION = process.env.ORBIT_TEST_VERSION || '1.9.1';

/** The releases page, with a file that can be given back changed. */
function serveRelease(apk) {
  const damaged = Buffer.from(apk);
  damaged[damaged.length >> 1] ^= 1;
  const page = { damaged: true };
  const files = {
    '/latest/download/orbit-android.json': () => JSON.stringify(releaseInfo(VERSION, apk)),
    [`/download/v${VERSION}/Orbit-${VERSION}.apk`]: () => (page.damaged ? damaged : apk),
  };
  http.createServer((req, res) => {
    const file = files[req.url.split('?')[0]]; // React Native adds the time, against caches
    res.writeHead(file ? 200 : 404).end(file?.());
  }).listen(RELEASES_PORT, '127.0.0.1');
  return page;
}

const installed = async () => (await shell(`dumpsys package ${APP}`)).match(/versionName=(\S+)/)[1];

async function until(done, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(1000)) if (await done().catch(() => false)) return true;
  return false;
}

async function main() {
  const apk = fs.readFileSync(process.argv[2]);
  await findPhone();
  await startServer('fake://phone-update', { port: PORT });
  await createAccounts(PORT);
  await openPhone();
  const before = await installed();
  assert.notEqual(before, VERSION, 'a cópia precisa ter outra versão');

  const page = serveRelease(apk);
  await adb('reverse', `tcp:${RELEASES_PORT}`, `tcp:${RELEASES_PORT}`);
  await shell('input keyevent 3');
  await sleep(1500);
  await startApp(); // looks for updates as it comes back
  await onPhone(`Orbit ${VERSION}`, 'oferece a versão nova');
  // Goes on by itself if it was accepted in another run that ended in the settings.
  const next = await onPhone(/^(Baixar e instalar|Tentar de novo)/);
  if (next.label !== 'Tentar de novo') await tap(/^Baixar e instalar/);
  console.log('>> No celular: permita que o Orbit teste instale apps, se ele pedir, e volte.');
  assert.ok(await until(() => onPhone('Tentar de novo').then(() => true), 120000), 'o arquivo alterado deveria ser recusado');
  assert.equal(await installed(), before);
  console.log('ok: recusa o arquivo alterado');

  page.damaged = false;
  await tap('Tentar de novo');
  console.log('>> No celular: confirme a atualização.');
  assert.ok(await until(async () => await installed() === VERSION, 600000), 'a versão nova não foi instalada');
  await startApp();
  await onPhone('Conversas', 'atualiza e continua na conta');
}

async function finish(err) {
  await closePhone();
  console.log(err ? `PHONE FAIL ${err.stack}` : 'PHONE PASS');
  process.exit(err ? 1 : 0);
}

setTimeout(() => finish(new Error('demorou demais')), DEADLINE_MS);
main().then(() => finish(), finish);
