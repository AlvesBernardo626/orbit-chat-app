const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers/server');

after(() => setImmediate(() => process.exit()));

test('health reports which commit is live, so a release can wait for its server', async () => {
  process.env.RENDER_GIT_COMMIT = 'abc123';
  const { url } = await startTestServer();
  assert.deepEqual(await (await fetch(`${url}/health`)).json(), { ok: true, commit: 'abc123' });
});
