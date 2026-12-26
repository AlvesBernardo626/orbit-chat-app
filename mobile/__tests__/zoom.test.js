import { pan, pinch, toggle, WHOLE } from '../src/state/zoom';

const size = { width: 800, height: 400 };
const middle = { x: 400, y: 200 };
/** Where a point of the image, measured from its middle, is on the screen. */
const place = ({ scale, x, y }, point) => ({ x: size.width / 2 + x + point.x * scale, y: size.height / 2 + y + point.y * scale });

test('pinching goes from the whole image to four times', () => {
  expect(pinch(WHOLE, { fromDistance: 100, toDistance: 200, center: middle, size })).toEqual({ scale: 2, x: 0, y: 0 });
  expect(pinch(WHOLE, { fromDistance: 100, toDistance: 900, center: middle, size }).scale).toBe(4);
  expect(pinch(WHOLE, { fromDistance: 100, toDistance: 50, center: middle, size })).toEqual(WHOLE);
});

test('what is between the fingers stays there', () => {
  const center = { x: 600, y: 120 };
  const under = { x: 200, y: -80 };
  const once = pinch(WHOLE, { fromDistance: 100, toDistance: 200, center, size });
  expect(place(once, under)).toEqual(center);
  const twice = pinch(once, { fromDistance: 100, toDistance: 150, center, size });
  expect(place(twice, under).x).toBeCloseTo(center.x);
  expect(place(twice, under).y).toBeCloseTo(center.y);
});

test('dragging never goes past the edge', () => {
  const near = { scale: 2, x: 0, y: 0 };
  expect(pan(near, { dx: 50, dy: -30, size })).toEqual({ scale: 2, x: 50, y: -30 });
  expect(pan(near, { dx: 5000, dy: -5000, size })).toEqual({ scale: 2, x: 400, y: -200 });
  expect(pan(WHOLE, { dx: 50, dy: 50, size })).toEqual(WHOLE);
});

test('going back to the whole image centers it', () => {
  const moved = { scale: 2, x: 400, y: 200 };
  expect(pinch(moved, { fromDistance: 200, toDistance: 100, center: middle, size })).toEqual(WHOLE);
});

test('two taps go between the whole image and twice its size', () => {
  const near = toggle(WHOLE, { center: { x: 600, y: 200 }, size });
  expect(near).toEqual({ scale: 2, x: -200, y: 0 });
  expect(toggle(near, { center: middle, size })).toEqual(WHOLE);
});
