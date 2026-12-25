const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let createIceServers;
before(async () => { ({ createIceServers } = await import('../shared/client/iceServers.js')); });

const HOURS = 60 * 60 * 1000;
const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, emit) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  return createIceServers(emit);
}

test('there is a usable list before logging in', (t) => {
  const ice = setup(t, async () => ({}));
  assert.ok(ice.get().length > 0);
});

test('the list is refreshed before the relay credentials expire', async (t) => {
  const fresh = [{ urls: 'turn:novo' }];
  const ice = setup(t, async () => ({ iceServers: fresh }));
  ice.start([{ urls: 'turn:antigo' }]);
  t.mock.timers.tick(4 * HOURS);
  await settle();
  ice.stop();
  assert.deepEqual(ice.get(), fresh);
});

test('the last known list is kept when a refresh fails', async (t) => {
  const initial = [{ urls: 'turn:antigo' }];
  let asked = 0;
  const ice = setup(t, async () => { asked += 1; throw new Error('server_error'); });
  ice.start(initial);
  t.mock.timers.tick(4 * HOURS);
  await settle();
  ice.stop();
  assert.equal(asked, 1);
  assert.deepEqual(ice.get(), initial);
});
