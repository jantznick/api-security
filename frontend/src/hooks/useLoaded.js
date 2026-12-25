import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Load something, and again every few seconds. What was loaded stays on the page when a later try fails.
 * @param {() => Promise<any>} ask must not change between renders (useCallback)
 */
export function useLoaded(ask, everyMs = 0) {
  const [state, setState] = useState({ data: null, error: null });
  const latest = useRef(ask);

  const load = useCallback(async () => {
    latest.current = ask;
    try {
      const data = await ask();
      if (latest.current === ask) setState({ data, error: null });
    } catch (error) {
      if (latest.current === ask) setState((before) => ({ ...before, error }));
    }
  }, [ask]);

  useEffect(() => {
    setState({ data: null, error: null });
    load();
    if (!everyMs) return undefined;
    const id = setInterval(() => document.hidden || load(), everyMs);
    return () => clearInterval(id);
  }, [load, everyMs]);

  const setData = useCallback((data) => setState({ data, error: null }), []);
  return { ...state, load, setData };
}
