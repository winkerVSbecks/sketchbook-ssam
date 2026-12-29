import { useEffect, useState } from 'react';

export type Fresh<T> = { data: T | null; failed: boolean; retry: () => void };

/**
 * Loads now and whenever the tab is shown again: it often stays open overnight. A failed reload
 * keeps what was there. `load` must not change between renders.
 */
export function useFresh<T>(load: () => Promise<T>): Fresh<T> {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    const run = () => {
      if (document.visibilityState !== 'visible') return;
      load().then(
        (next) => {
          if (!live) return;
          setData(next);
          setFailed(false);
        },
        () => live && setFailed(true),
      );
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', run);
    };
  }, [load, turn]);
  return { data, failed, retry: () => setTurn((n) => n + 1) };
}
