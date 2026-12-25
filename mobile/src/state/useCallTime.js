import { useEffect, useState } from 'react';
import { formatDuration } from '@shared/labels';

/** How long the call has been going, or '' before someone answers. */
export function useCallTime(connectedAt) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!connectedAt) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [connectedAt]);
  return connectedAt ? formatDuration(Math.max(0, (now - connectedAt) / 1000)) : '';
}
