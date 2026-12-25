import { useEffect, useRef, useState } from 'react';

/** Runs a form's action once at a time and turns refusals into sentences.
 * messages: { code: sentence, other: sentence for anything else } */
export function useSubmit(action, messages) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  async function submit(...args) {
    setBusy(true);
    setError(null);
    try {
      await action(...args);
      return true;
    } catch (err) {
      if (mounted.current) setError(messages[err.message] || messages.other);
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return { busy, error, setError, submit };
}
