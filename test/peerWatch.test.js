const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let watchPeer;
before(async () => { ({ watchPeer } = await import('../shared/client/peerWatch.js')); });

// RTCPeerConnection only exists in a browser; this has the one property and
// event the watcher reads.
class FakePeer extends EventTarget {
  connectionState = 'new';
  become(state) { this.connectionState = state; this.dispatchEvent(new Event('connectionstatechange')); }
}

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const pc = new FakePeer();
  const seen = [];
  const stop = watchPeer(pc, {
    onTrouble: () => seen.push('trouble'),
    onRestart: () => seen.push('restart'),
    onRecovered: () => seen.push('recovered'),
    onLost: () => seen.push('lost'),
  });
  // One big jump would give timers created along the way the wrong start time.
  const tick = (ms) => { for (let i = 0; i < ms; i += 500) t.mock.timers.tick(500); };
  return { pc, seen, stop, tick };
}

test('a blip that heals by itself is not reported', (t) => {
  const { pc, seen, tick } = setup(t);
  pc.become('connected');
  pc.become('disconnected');
  tick(2000);
  pc.become('connected');
  tick(60000);
  assert.deepEqual(seen, []);
});

test('a lasting interruption restarts the connection until it recovers', (t) => {
  const { pc, seen, tick } = setup(t);
  pc.become('connected');
  pc.become('disconnected');
  tick(4000);
  pc.become('failed');
  tick(8000);
  pc.become('connecting');
  pc.become('connected');
  tick(60000);
  assert.deepEqual(seen, ['trouble', 'restart', 'restart', 'recovered']);
});

test('a connection that never comes back is reported lost once', (t) => {
  const { pc, seen, tick } = setup(t);
  pc.become('connected');
  pc.become('disconnected');
  tick(120000);
  assert.equal(seen.filter((s) => s === 'lost').length, 1);
  assert.equal(seen.at(-1), 'lost');
});

test('a connection that never gets established is reported lost', (t) => {
  const { pc, seen, tick } = setup(t);
  pc.become('connecting');
  pc.become('failed');
  tick(120000);
  assert.equal(seen.at(-1), 'lost');
});

test('nothing is reported after the watch is stopped', (t) => {
  const { pc, seen, stop, tick } = setup(t);
  pc.become('connected');
  pc.become('disconnected');
  stop();
  tick(120000);
  pc.become('failed');
  tick(120000);
  assert.deepEqual(seen, []);
});

test('a connection that never happens is reported lost', (t) => {
  const { seen, tick } = setup(t);
  tick(29500);
  assert.deepEqual(seen, []);
  tick(60000);
  assert.deepEqual(seen, ['lost']);
});

test('one that takes a while to happen is not', (t) => {
  const { pc, seen, tick } = setup(t);
  tick(20000);
  pc.become('connecting');
  pc.become('connected');
  tick(60000);
  assert.deepEqual(seen, []);
});

test('one that is interrupted before it happens is not lost once it does', (t) => {
  const { pc, seen, tick } = setup(t);
  tick(10000);
  pc.become('disconnected');
  tick(8000);
  pc.become('connected');
  tick(60000);
  assert.deepEqual(seen, ['trouble', 'restart', 'recovered']);
});
