const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, connect, call, register, befriend, record } = require('./helpers/server');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const GIF = Buffer.from('R0lGODlhAQABAAAAACwAAAAAAQABAAA=', 'base64');
const image = (data, type = 'png') => ({ type: 'image', dataUrl: `data:image/${type};base64,${data.toString('base64')}` });

let server;
const sockets = [];
const track = (s) => { sockets.push(s); return s; };
const open = () => track(connect(server.url));
const phone = () => track(connect(server.url, { auth: { media: 'url' } }));

before(async () => { server = await startTestServer(); });
after(() => { sockets.forEach((s) => s.disconnect()); setImmediate(() => process.exit()); });

let round = 0;
/** ana on a desktop; her friend bia on a desktop and on a phone. */
async function people() {
  round += 1;
  const [ana, bia, biaPhone] = [open(), open(), phone()];
  const { user: anaUser } = await register(ana, `ana${round}`);
  const { user: biaUser, token } = await register(bia, `bia${round}`);
  const login = () => call(biaPhone, 'auth:session', { token });
  await login();
  await befriend(ana, bia, biaUser);
  return { ana, bia, biaPhone, login, anaId: anaUser.id, biaId: biaUser.id };
}

test('a phone gets addresses and a desktop still gets the embedded image', async () => {
  const { ana, bia, biaPhone, login } = await people();
  const [desktop, mobile] = [record(bia), record(biaPhone)];
  await call(ana, 'profile:update', { avatar: image(PNG), banner: image(GIF, 'gif') });

  const [full, ...fullExtra] = await desktop.of('friend:profile');
  const [light, ...lightExtra] = await mobile.of('friend:profile');
  assert.deepEqual([fullExtra, lightExtra], [[], []]);
  assert.deepEqual(full.avatar, image(PNG));
  assert.deepEqual(Object.keys(light.avatar).sort(), ['type', 'url']);
  assert.match(light.avatar.url, /^\/media\/users\/[^/]+\/avatar\/[0-9a-f]{32}$/);
  assert.match(light.banner.url, /\/banner\//);
  assert.ok(!JSON.stringify(await login()).includes('base64'));
});

test('the address answers with the exact image', async () => {
  const { ana, login } = await people();
  await call(ana, 'profile:update', { avatar: image(PNG) });
  const res = await fetch(server.url + (await login()).friends[0].avatar.url);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.match(res.headers.get('cache-control'), /immutable/);
  assert.ok(PNG.equals(Buffer.from(await res.arrayBuffer())));
});

test('changing the photo changes the address and the old one stops working', async () => {
  const { ana, login } = await people();
  await call(ana, 'profile:update', { avatar: image(PNG) });
  const before1 = (await login()).friends[0].avatar.url;
  await call(ana, 'profile:update', { avatar: image(GIF, 'gif') });
  const after1 = (await login()).friends[0].avatar.url;
  assert.notEqual(after1, before1);
  assert.equal((await fetch(server.url + before1)).status, 404);
  assert.equal((await fetch(server.url + after1)).status, 200);
});

test('an address for something that is not a photo is not found', async () => {
  const { anaId } = await people();
  for (const path of [`users/${anaId}/avatar`, `users/${anaId}/passwordHash`, `groups/${anaId}/icon`, `sessions/${anaId}/avatar`]) {
    assert.equal((await fetch(`${server.url}/media/${path}/${'0'.repeat(32)}`)).status, 404, path);
  }
});

test('group icons get addresses in lists and updates', async () => {
  const { ana, biaPhone, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  const mobile = record(biaPhone);
  await call(ana, 'group:update', { groupId: group.id, icon: image(PNG) });
  const [updated] = await mobile.of('group:updated');
  assert.match(updated.icon.url, /^\/media\/groups\/.+\/icon\/[0-9a-f]{32}$/);
  const { groups } = await call(biaPhone, 'groups:list');
  assert.equal(groups[0].icon.url, updated.icon.url);
  assert.equal((await fetch(server.url + updated.icon.url)).status, 200);
});

const BAD = [
  { type: 'image', dataUrl: 'x\'"><img src=x onerror=1>' },
  { type: 'image', dataUrl: 'https://exemplo.com/a.png' },
  { type: 'image', dataUrl: `data:image/svg+xml;base64,${PNG.toString('base64')}` },
  { type: 'image', dataUrl: `data:image/png;base64,${PNG.toString('base64')}');"><img src=x>` },
  { type: 'image', url: '/media/users/x/avatar/y' },
  { type: 'initials', color: ['red;"><b>', '#000000'] },
  'texto', null, 7,
];

test('a photo that is not an image is refused', async () => {
  const { ana, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  for (const bad of BAD) {
    const label = JSON.stringify(bad);
    assert.equal((await call(ana, 'profile:update', { avatar: bad })).error, 'invalid_image', label);
    assert.equal((await call(ana, 'profile:update', { banner: bad })).error, 'invalid_image', label);
    assert.equal((await call(ana, 'group:update', { groupId: group.id, icon: bad })).error, 'invalid_image', label);
  }
});

test('a stored photo that is not an image is not sent to anyone', async () => {
  const { ana, bia, anaId, biaId } = await people();
  const { group } = await call(ana, 'group:create', { name: 'g', memberIds: [biaId] });
  const stored = server.collection('users').docs.find((u) => u.id === anaId);
  Object.assign(stored, { avatar: BAD[0], banner: BAD[0] });
  server.collection('groups').docs.find((g) => g.id === group.id).icon = BAD[0];
  const { friends } = await call(bia, 'friends:list');
  assert.equal(friends[0].avatar.type, 'initials');
  assert.equal(friends[0].avatar.color.length, 2);
  assert.deepEqual(friends[0].banner, { type: 'gradient' });
  const { groups } = await call(bia, 'groups:list');
  assert.equal(groups[0].icon.type, 'initials');
});
