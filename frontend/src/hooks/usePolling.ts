import { useCallback, useEffect, useRef, useState } from "react";

export function usePolling<T>(fetcher: () => Promise<T>, intervalMs: number, enabled = true) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const failuresRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    let timer: number | undefined;

    const load = async (showLoading: boolean) => {
      if (showLoading) setLoading(true);
      try {
        const next = await fetcherRef.current();
        if (cancelled) return;
        setData(next);
        setError(null);
        failuresRef.current = 0;
      } catch (err) {
        if (cancelled) return;
        failuresRef.current += 1;
        setError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const schedule = () => {
      const base = document.hidden ? 30000 : intervalMs;
      const delay = Math.min(base * 2 ** Math.min(failuresRef.current, 4), 120000);
      timer = window.setTimeout(async () => {
        if (cancelled) return;
        if (!document.hidden) await load(false);
        schedule();
      }, delay);
    };

    void load(true).then(() => {
      if (!cancelled) schedule();
    });

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [enabled, intervalMs, nonce]);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);
  return { data, loading, error, refresh };
}
