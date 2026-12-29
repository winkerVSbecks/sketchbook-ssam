import type { Status } from '../data/status.ts';

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return (await res.json()) as T;
}

/** What is new and stale, counted from the last visit. `record` also marks this one. */
export async function fetchStatus({ record }: { record: boolean }): Promise<Status> {
  const { since } = await json<{ since: string | null }>('/api/visit', {
    method: record ? 'POST' : 'GET',
  });
  return json<Status>(`/api/status${since ? `?since=${encodeURIComponent(since)}` : ''}`);
}

export type DeskData = { status: Status; names: string[]; keepers: string[] };

export async function fetchDesk(): Promise<DeskData> {
  const [status, { files }, keepers] = await Promise.all([
    fetchStatus({ record: true }),
    json<{ files: string[] }>('/api/index'),
    json<string[]>('/api/keepers'),
  ]);
  return { status, names: files, keepers };
}
