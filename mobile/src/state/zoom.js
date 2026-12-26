// How an image is looked at up close. A view is { scale, x, y }: how many
// times larger, and how far its middle is from the middle of the screen.
const MAX = 4;
const CLOSER = 2; // what two taps go to

export const WHOLE = { scale: 1, x: 0, y: 0 };

const within = (value, limit) => Math.min(limit, Math.max(-limit, value)) || 0; // never -0

function keepInside({ scale, x, y }, { width, height }) {
  return { scale, x: within(x, ((scale - 1) * width) / 2), y: within(y, ((scale - 1) * height) / 2) };
}

function zoomTo(view, wanted, center, size) {
  const scale = Math.min(MAX, Math.max(1, wanted));
  const grown = scale / view.scale;
  const fromMiddle = { x: center.x - size.width / 2, y: center.y - size.height / 2 };
  return keepInside({
    scale,
    x: fromMiddle.x - (fromMiddle.x - view.x) * grown,
    y: fromMiddle.y - (fromMiddle.y - view.y) * grown,
  }, size);
}

/** Two fingers moved apart or together; what is between them stays there. */
export const pinch = (view, { fromDistance, toDistance, center, size }) => (
  zoomTo(view, (view.scale * toDistance) / fromDistance, center, size));

export const pan = (view, { dx, dy, size }) => keepInside({ ...view, x: view.x + dx, y: view.y + dy }, size);

export const toggle = (view, { center, size }) => (view.scale > 1 ? WHOLE : zoomTo(view, CLOSER, center, size));
