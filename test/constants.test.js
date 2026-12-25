const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const FILE = path.join(__dirname, '..', 'shared', 'constants.js');

function load(extra) {
  const env = { ...process.env, ...extra };
  if (!('ORBIT_SERVER_URL' in extra)) delete env.ORBIT_SERVER_URL;
  const script = `console.log(JSON.stringify(require(${JSON.stringify(FILE)})))`;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { env, encoding: 'utf8' }));
}

test('ORBIT_SERVER_URL points the app at another server', () => {
  const constants = load({ ORBIT_SERVER_URL: 'http://localhost:4732' });
  assert.equal(constants.SERVER_URL, 'http://localhost:4732');
  assert.equal(constants.IS_REMOTE_SERVER, false);
});

test('without it the app uses the hosted server', () => {
  assert.equal(load({}).SERVER_URL, 'https://orbit-signaling.onrender.com');
});
