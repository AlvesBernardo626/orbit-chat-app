const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { releaseInfo, versionCodeOf } = require('../mobile/scripts/release-info');

test('each version has a larger number than the one before', () => {
  assert.equal(versionCodeOf('1.10.0'), 11000);
  assert.equal(versionCodeOf('2.0.3'), 20003);
  assert.ok(versionCodeOf('1.9.99') < versionCodeOf('1.10.0'));
});

test('a version that would mix up the numbers is refused', () => {
  for (const version of ['1.100.0', '1.0.100', '1.0', '1.0.0-beta', 'v1.0.0', '']) {
    assert.throws(() => versionCodeOf(version), /versão/, version);
  }
});

test('says what the phones need to check the file', () => {
  const apk = Buffer.from('um apk');
  assert.deepEqual(releaseInfo('1.10.0', apk), {
    version: '1.10.0', versionCode: 11000, size: 6, sha256: crypto.createHash('sha256').update('um apk').digest('hex'),
  });
});
