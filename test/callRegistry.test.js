const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createCallRegistry } = require('../server/calls');

const ana = { userId: 'ana', device: 'ana-pc' };
const bia = { userId: 'bia', device: 'bia-pc' };
let calls;
let expired;

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] });
  expired = [];
  calls = createCallRegistry({ onExpired: (call) => expired.push(call) });
});
afterEach(() => mock.timers.reset());

test('a call that nobody answers is forgotten after 60 seconds', () => {
  calls.invite(ana, 'bia');
  mock.timers.tick(59999);
  assert.ok(calls.busy('ana') && calls.busy('bia'));
  mock.timers.tick(1);
  assert.ok(!calls.busy('ana') && !calls.busy('bia'));
  assert.deepEqual(expired.map((c) => [c.from.userId, c.to.userId, c.answered]), [['ana', 'bia', false]]);
});

test('an answered call has no time limit', () => {
  calls.invite(ana, 'bia');
  calls.answer('bia', 'bia-pc', 'ana');
  mock.timers.tick(3600000);
  assert.ok(calls.busy('ana'));
  assert.deepEqual(expired, []);
});

test('a device back within 35 seconds keeps its call, a missing one frees both people', () => {
  calls.invite(ana, 'bia');
  calls.answer('bia', 'bia-pc', 'ana');
  calls.deviceGone('bia-pc');
  mock.timers.tick(34999);
  calls.deviceBack('bia-pc');
  mock.timers.tick(60000);
  assert.deepEqual(calls.route('ana', 'ana-pc', 'bia'), { device: 'bia-pc' });

  calls.deviceGone('ana-pc');
  mock.timers.tick(35000);
  assert.ok(!calls.busy('ana') && !calls.busy('bia'));
  assert.equal(expired.length, 1);
});

test('a missing device does not take down a call it is not in', () => {
  calls.invite(ana, 'bia');
  calls.answer('bia', 'bia-pc', 'ana');
  calls.deviceGone('bia-phone');
  mock.timers.tick(60000);
  assert.ok(calls.busy('bia'));
});

test('starting another call on the same device replaces the old one', () => {
  const call = calls.invite(ana, 'bia');
  assert.equal(calls.clear('ana', 'ana-phone'), null);
  assert.ok(calls.busy('ana'));
  assert.deepEqual(calls.clear('ana', 'ana-pc'), { call });
  assert.ok(!calls.busy('ana') && !calls.busy('bia'));

  calls.join('g', 'ana', 'ana-pc', 's1');
  assert.deepEqual(calls.clear('ana', 'ana-pc'), { groupId: 'g' });
  assert.ok(!calls.busy('ana'));
});

test('signals go to the device in the call, and only from the one that is in it', () => {
  assert.deepEqual(calls.route('ana', 'ana-pc', 'bia'), { userId: 'bia' }); // not known here
  calls.invite(ana, 'bia');
  assert.equal(calls.route('ana', 'ana-pc', 'bia'), null); // not answered yet
  calls.answer('bia', 'bia-pc', 'ana');
  assert.deepEqual(calls.route('ana', 'ana-pc', 'bia'), { device: 'bia-pc' });
  assert.deepEqual(calls.route('bia', 'bia-pc', 'ana'), { device: 'ana-pc' });
  assert.equal(calls.route('bia', 'bia-phone', 'ana'), null);
  assert.equal(calls.route('ana', 'ana-pc', 'caio'), null);
  assert.equal(calls.route('caio', 'caio-pc', 'ana'), null);
  assert.equal(calls.finish('bia', 'bia-phone', 'ana'), null);
  assert.ok(calls.finish(bia.userId, bia.device, 'ana'));
  assert.ok(!calls.busy('ana'));
});

test('leaving the group call follows the socket that joined, not an older one', () => {
  calls.join('g', 'ana', 'ana-pc', 'old');
  calls.join('g', 'ana', 'ana-pc', 'new');
  assert.deepEqual(calls.dropSocket('old'), []);
  assert.deepEqual(calls.participants('g'), [{ userId: 'ana', device: 'ana-pc' }]);
  assert.equal(calls.leave('g', 'ana', 'ana-phone'), false);
  assert.deepEqual(calls.dropSocket('new'), [{ groupId: 'g', userId: 'ana' }]);
  assert.deepEqual(calls.participants('g'), []);
});

test('a group rings each person until they join, decline, get into another call or 45 seconds pass', () => {
  const over = [];
  calls = createCallRegistry({ onExpired() {}, onRingOver: (ring) => over.push(ring) });
  const start = () => { calls.join('g', 'ana', 'ana-pc', 's1'); calls.ringGroup('g', 'ana', ['bia', 'caio']); };
  start();
  assert.deepEqual(calls.ringingFor('bia'), { kind: 'group', id: 'g', fromId: 'ana' });
  assert.equal(calls.ringingFor('ana'), null);
  calls.join('g', 'bia', 'bia-pc', 's2');
  assert.equal(calls.ringingFor('bia'), null);
  calls.stopGroupRing('g', 'caio');
  assert.deepEqual(over, [
    { userId: 'bia', kind: 'group', id: 'g', device: 'bia-pc' },
    { userId: 'caio', kind: 'group', id: 'g', device: undefined },
  ]);
  calls.closeGroup('g');

  start();
  mock.timers.tick(44999);
  assert.ok(calls.ringingFor('bia'));
  over.length = 0;
  mock.timers.tick(1);
  assert.equal(calls.ringingFor('bia'), null);
  assert.deepEqual(over, []); // phones stop by themselves by then
});

test('a 1:1 call says when it stops ringing, once', () => {
  const over = [];
  calls = createCallRegistry({ onExpired() {}, onRingOver: (ring) => over.push(ring) });
  calls.invite(ana, 'bia');
  assert.deepEqual(calls.ringingFor('bia'), { kind: 'direct', id: 'ana', fromId: 'ana' });
  calls.answer('bia', 'bia-pc', 'ana');
  calls.finish('ana', 'ana-pc', 'bia');
  assert.deepEqual(over, [{ userId: 'bia', kind: 'direct', id: 'ana', device: 'bia-pc' }]);
  calls.invite(ana, 'bia');
  mock.timers.tick(60000);
  assert.deepEqual(over.at(-1), { userId: 'bia', kind: 'direct', id: 'ana', device: undefined });
  assert.equal(over.length, 2);
});
