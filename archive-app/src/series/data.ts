/** The page's reads and its one write: starring a keeper. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SeriesSummary } from '../data/work.ts';

export type Loaded =
  | { state: 'loading' | 'unknown' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; series: SeriesSummary };

export function useSeries(id: string): { loaded: Loaded; retry: () => void } {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setLoaded({ state: 'loading' });
    (async () => {
      const res = await fetch(`/api/series/${encodeURIComponent(id)}`, { signal: abort.signal });
      if (res.status === 404) return setLoaded({ state: 'unknown' });
      if (!res.ok) throw new Error(`The server answered ${res.status}.`);
      setLoaded({ state: 'ready', series: (await res.json()) as SeriesSummary });
    })().catch((err: unknown) => {
      if (abort.signal.aborted) return;
      setLoaded({ state: 'failed', message: err instanceof Error ? err.message : String(err) });
    });
    return () => abort.abort();
  }, [id, attempt]);
  return { loaded, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

export type Keepers = {
  kept: ReadonlySet<string>;
  /** the last star that was not saved */
  error: string | null;
  toggle: (name: string) => void;
};

export function useKeepers(series: SeriesSummary): Keepers {
  const [kept, setKept] = useState<ReadonlySet<string>>(
    () => new Set(series.renders.filter((r) => r.kept).map((r) => r.name)),
  );
  const [error, setError] = useState<string | null>(null);
  // The server rewrites the whole file per star, so two at once could drop one.
  const queue = useRef(Promise.resolve());

  const toggle = useCallback(
    (name: string) => {
      const keep = !kept.has(name);
      const mark = (on: boolean) =>
        setKept((before) => {
          const next = new Set(before);
          if (on) next.add(name);
          else next.delete(name);
          return next;
        });
      mark(keep);
      setError(null);
      queue.current = queue.current.then(async () => {
        try {
          const res = await fetch('/api/keepers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, kept: keep }),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
        } catch {
          mark(!keep);
          setError(name);
        }
      });
    },
    [kept],
  );
  return { kept, error, toggle };
}
