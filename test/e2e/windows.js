// Opens real Orbit windows with their own profiles and runs code in them.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** prefix: names the throwaway profiles, so tests never touch a real login. */
function createWindows(prefix, names) {
  const processes = [];
  const profileName = (index) => `claude-${prefix}-${index}`;
  const profileDir = (index) => path.join(process.env.APPDATA, 'Orbit', `profile-${profileName(index)}`);

  async function findPage(port) {
    for (let i = 0; i < 50; i++) {
      await sleep(300);
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        const page = targets.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (page) return page;
      } catch { /* still starting */ }
    }
    throw new Error('a janela não abriu');
  }

  /** app: a packaged Orbit.exe, or the folder of another version's source,
   * to open instead of this source. */
  async function openWindow(index, token, setup, app) {
    fs.mkdirSync(profileDir(index), { recursive: true });
    fs.writeFileSync(path.join(profileDir(index), 'session.json'), JSON.stringify({ token }));
    const port = 9380 + index;
    const packaged = app && app.endsWith('.exe');
    const proc = spawn(packaged ? app : require('electron'), [
      ...(packaged ? [] : [app || ROOT]), `--profile=${profileName(index)}`, `--remote-debugging-port=${port}`,
      '--use-fake-device-for-media-stream', '--mute-audio',
      // The windows cover each other, and Chrome slows down what nobody sees.
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    ], { stdio: 'ignore' });
    processes.push(proc);

    const page = await findPage(port);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve) => { ws.onopen = resolve; });
    const pending = new Map();
    let lastId = 0;
    ws.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) pending.get(message.id)(message);
      else if (message.method === 'Runtime.exceptionThrown') {
        const { exception, text } = message.params.exceptionDetails;
        console.log(`erro na janela de ${names[index]}:`, (exception && exception.description) || text);
      }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      pending.set(++lastId, resolve);
      ws.send(JSON.stringify({ id: lastId, method, params }));
    });
    await send('Runtime.enable');

    // Values that can't be serialized (sockets, streams) come back undefined.
    async function run(expression) {
      const { result } = await send('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, userGesture: true,
      });
      if (!result) return undefined;
      if (result.exceptionDetails) {
        const { exception, text } = result.exceptionDetails;
        throw new Error(`${(exception && exception.description) || text} <- ${expression.slice(0, 120)}`);
      }
      return result.result.value;
    }

    async function until(expression, label, tries = 60) {
      for (let i = 0; i < tries; i++) {
        if (await run(expression)) {
          console.log('ok:', label);
          return;
        }
        await sleep(250);
      }
      throw new Error(`não aconteceu: ${label}`);
    }

    await until(`document.readyState === 'complete' && typeof io !== 'undefined'`, `${names[index]}: página carregada`);
    if (setup) await setup({ run, base: page.url.replace(/index\.html.*/, 'js/') });
    await until(`!document.getElementById('main-app').hidden`, `${names[index]}: entrou`);
    return { run, until, kill: () => proc.kill() };
  }

  async function closeAll() {
    processes.forEach((p) => p.kill());
    await sleep(1200); // Windows keeps the profile files locked for a moment
    names.forEach((_, i) => {
      try { fs.rmSync(profileDir(i), { recursive: true, force: true }); } catch (e) { console.log(e.message); }
    });
  }

  return { openWindow, closeAll };
}

module.exports = { createWindows, sleep };
