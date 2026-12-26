// Checks a signed app and prepares what goes to its release:
//
//   node mobile/scripts/release-info.js <the .apk> <folder>
//
// leaves Orbit-<version>.apk and orbit-android.json in the folder. The phones
// read the second to find out about the first: see mobile/src/state/updateStore.js.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const APP = 'com.orbit.chat.mobile';
const BUILD_TOOLS = '37.0.0';

/** Android only compares this number. mobile/android/app/build.gradle does the same. */
function versionCodeOf(version) {
  const [, major, minor, patch] = /^(\d+)\.(\d{1,2})\.(\d{1,2})$/.exec(version) || [];
  if (!major) throw new Error(`versão "${version}": use três números, os dois últimos até 99`);
  return Number(major) * 10000 + Number(minor) * 100 + Number(patch);
}

function releaseInfo(version, apk) {
  return {
    version, versionCode: versionCodeOf(version), size: apk.length, sha256: crypto.createHash('sha256').update(apk).digest('hex'),
  };
}

/** Whether this is the app that was meant to be published. */
function check(file, version) {
  const tools = path.join(process.env.ANDROID_HOME, 'build-tools', BUILD_TOOLS);
  const run = (program, ...args) => execFileSync(program, args, { encoding: 'utf8' });
  const about = run(path.join(tools, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2'), 'dump', 'badging', file).replace(/\r/g, '');
  const expected = `package: name='${APP}' versionCode='${versionCodeOf(version)}' versionName='${version}'`;
  if (!about.startsWith(expected)) throw new Error(`o app não é o esperado: ${about.split('\n')[0]}`);
  if (!about.includes(`native-code: 'arm64-v8a' 'armeabi-v7a'\n`)) throw new Error('o app não é só para celulares');
  if (about.includes('application-debuggable')) throw new Error('o app é uma versão de testes');
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  const signed = run(java, '-jar', path.join(tools, 'lib', 'apksigner.jar'), 'verify', '--print-certs', file);
  if (/CN=Android Debug/.test(signed)) throw new Error('o app foi assinado com a chave de testes');
  return signed.match(/certificate SHA-256 digest: ([0-9a-f]+)/)[1];
}

function main([file, folder]) {
  const { version } = require('../../package.json');
  const key = check(file, version);
  const apk = fs.readFileSync(file);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `Orbit-${version}.apk`), apk);
  fs.writeFileSync(path.join(folder, 'orbit-android.json'), `${JSON.stringify(releaseInfo(version, apk), null, 2)}\n`);
  console.log(`Orbit ${version} para Android, assinado com a chave ${key}`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { releaseInfo, versionCodeOf };
