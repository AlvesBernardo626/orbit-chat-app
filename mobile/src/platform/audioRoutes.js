const isHeadset = ({ kind }) => kind === 'wired' || kind === 'bluetooth';
const first = (routes, kind) => routes.find((route) => route.kind === kind);

/** Where the sound of a call goes when the ways to hear it change.
 * @param before the ways there were, or null when the call is starting
 * @param current id of the one in use */
export function nextRoute(before, now, current) {
  const added = before ? now.filter((route) => isHeadset(route) && !before.some((old) => old.id === route.id)) : [];
  if (added.length) return added.at(-1).id;
  if (now.some((route) => route.id === current)) return current;
  const best = first(now, 'wired') || first(now, 'bluetooth') || first(now, 'speaker') || now[0];
  return best ? best.id : '';
}
