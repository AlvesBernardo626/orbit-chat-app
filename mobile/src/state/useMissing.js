import { useEffect, useState } from 'react';
import { useApp } from './AppContext';
import { useAppInFront } from './usePresence';

/** What this phone still lacks to be told of calls: names from
 * specs/NativeOrbitAlerts.js, or null until it is known. Looked up again each
 * time the person comes back, maybe from the settings. */
export function useMissing() {
  const { alerts } = useApp();
  const [missing, setMissing] = useState(null);
  const inFront = useAppInFront();
  useEffect(() => {
    if (!inFront) return undefined;
    let wanted = true;
    alerts.getMissing().then((names) => { if (wanted) setMissing(names); }, () => {});
    return () => { wanted = false; };
  }, [alerts, inFront]);
  return missing;
}
