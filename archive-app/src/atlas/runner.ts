/**
 * The play button's client half: opens a sketch on the shared runner (:6173) in a new tab, and
 * stops that server when it is one we started. Server half: ../runner/plugin.ts.
 */
import { useCallback, useEffect, useState } from 'react';

type RunnerStatus = {
  port: number;
  running: boolean;
  /** the sketch it was started for */
  sketch: string | null;
  /** true when we started it, so we may stop it */
  owned: boolean;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json' } });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export type Runner = {
  /** the server we could stop; null when there is none */
  server: { sketch: string | null } | null;
  busy: 'starting' | 'stopping' | null;
  /** the last failure, and the sketch it was for (null for a failed stop) */
  error: { id: string | null; message: string } | null;
  run: (id: string, restart: boolean) => Promise<void>;
  stop: () => Promise<void>;
};

export function useRunner(): Runner {
  const [server, setServer] = useState<Runner['server']>(null);
  const [busy, setBusy] = useState<Runner['busy']>(null);
  const [error, setError] = useState<Runner['error']>(null);

  const reflect = useCallback(
    (s: RunnerStatus) => setServer(s.running && s.owned ? { sketch: s.sketch } : null),
    [],
  );

  // The server also changes from other tabs and the shell, so look again on every return.
  useEffect(() => {
    const refresh = () => {
      request<RunnerStatus>('/api/runner').then(reflect, () => {});
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [reflect]);

  const run = useCallback(
    async (id: string, restart: boolean) => {
      // Opened inside the click, or the popup blocker eats it: a cold start takes seconds.
      const tab = window.open('', '_blank');
      setBusy('starting');
      setError(null);
      try {
        const started = await request<RunnerStatus & { url: string }>('/api/runner', {
          method: 'POST',
          body: JSON.stringify({ id, restart }),
        });
        reflect(started);
        if (tab) tab.location.href = started.url;
        else window.location.href = started.url;
      } catch (err) {
        tab?.close();
        setError({ id, message: err instanceof Error ? err.message : String(err) });
      } finally {
        setBusy(null);
      }
    },
    [reflect],
  );

  const stop = useCallback(async () => {
    setBusy('stopping');
    setError(null);
    try {
      await request('/api/runner/stop', { method: 'POST' });
      setServer(null);
    } catch (err) {
      setError({ id: null, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }, []);

  return { server, busy, error, run, stop };
}
