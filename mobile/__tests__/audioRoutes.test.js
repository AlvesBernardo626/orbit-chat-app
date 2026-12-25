import { nextRoute } from '../src/platform/audioRoutes';

const speaker = { id: '1', kind: 'speaker' };
const earpiece = { id: '2', kind: 'earpiece' };
const wired = { id: '3', kind: 'wired' };
const buds = { id: '4', kind: 'bluetooth' };
const phone = [earpiece, speaker];

test('starts on the headset when there is one, else on the speaker', () => {
  expect(nextRoute(null, phone, '')).toBe('1');
  expect(nextRoute(null, [...phone, buds], '')).toBe('4');
  expect(nextRoute(null, [...phone, buds, wired], '')).toBe('3');
});

test('a headset connected during the call takes the sound', () => {
  expect(nextRoute(phone, [...phone, buds], '1')).toBe('4');
  expect(nextRoute([...phone, wired], [...phone, wired, buds], '3')).toBe('4');
});

test('losing the headset in use goes back to the speaker', () => {
  expect(nextRoute([...phone, buds], phone, '4')).toBe('1');
  expect(nextRoute([...phone, wired, buds], [...phone, wired], '4')).toBe('3');
});

test('losing a headset that was not in use changes nothing', () => {
  expect(nextRoute([...phone, buds], phone, '2')).toBe('2');
});

test('what the person picked stays until the devices change', () => {
  expect(nextRoute([...phone, buds], [...phone, buds], '2')).toBe('2');
});

test('a device without a speaker still gets some way to hear', () => {
  expect(nextRoute(null, [earpiece], '')).toBe('2');
  expect(nextRoute(null, [], '')).toBe('');
});
