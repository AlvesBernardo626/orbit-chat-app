import { createTracker } from '../src/platform/speaking';

const settle = () => new Promise((resolve) => { setImmediate(resolve); });
const level = (audioLevel) => new Map([['a', { type: 'codec' }], ['b', { type: 'inbound-rtp', audioLevel }]]);

function setup(read) {
  let time = 1000;
  const getStats = jest.fn(read);
  const tracker = createTracker(getStats, { now: () => time });
  return {
    getStats, tracker,
    async at(ms) { time = 1000 + ms; tracker.isSpeaking(); await settle(); return tracker.isSpeaking(); },
  };
}

test('asks for the level at most four times a second and never when nobody looks', async () => {
  const { getStats, at } = setup(async () => level(0));
  expect(getStats).not.toHaveBeenCalled();
  for (let ms = 0; ms < 1000; ms += 50) await at(ms);
  expect(getStats).toHaveBeenCalledTimes(4);
});

test('the light stays on through short pauses and goes off after them', async () => {
  let now = 0.3;
  const { at, tracker } = setup(async () => level(now));
  expect(await at(0)).toBe(true);
  now = 0.001;
  expect(await at(300)).toBe(true);
  expect(await at(700)).toBe(false);
  now = 0.3;
  expect(await at(1000)).toBe(true);
  tracker.stop();
  expect(tracker.isSpeaking()).toBe(false);
});

test('a connection with no numbers, or already closed, is silence', async () => {
  expect(await setup(() => undefined).at(0)).toBe(false);
  expect(await setup(async () => { throw new Error('closed'); }).at(0)).toBe(false);
});
