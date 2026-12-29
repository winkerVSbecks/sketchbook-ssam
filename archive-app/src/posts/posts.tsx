/**
 * `/posts`: the batch to mark, the queue and the history. The view is in the address
 * (`/posts#queue`, `/posts#history`). Only marking writes anything, and nothing here posts.
 */
import { useEffect, useState } from 'react';
import { EmptyState, ToggleGroup } from '../system/index.ts';
import { Batch } from './batch.tsx';
import { History } from './history.tsx';
import type { PostLog } from './log.ts';
import { Queue } from './queue.tsx';
import './posts.css';

type View = 'batch' | 'queue' | 'history';

const VIEWS: { value: View; label: string }[] = [
  { value: 'batch', label: 'Batch' },
  { value: 'queue', label: 'Queue' },
  { value: 'history', label: 'History' },
];

const viewOf = (hash: string): View =>
  VIEWS.find(({ value }) => `#${value}` === hash)?.value ?? 'batch';

/** Read afresh each time it is opened: marking a batch changes what is approved. */
function LogView({ view }: { view: 'queue' | 'history' }) {
  const [log, setLog] = useState<PostLog | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/post-log')
      .then(async (res) => {
        if (!res.ok) throw new Error(`${res.status}`);
        const next = (await res.json()) as PostLog;
        if (live) setLog(next);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="po-page">
      {failed ? (
        <EmptyState title="Couldn’t read the posts">Is the companion still running?</EmptyState>
      ) : !log ? (
        'Loading…'
      ) : view === 'queue' ? (
        <Queue log={log} />
      ) : (
        <History log={log} />
      )}
    </div>
  );
}

export function Posts() {
  const [view, setView] = useState(() => viewOf(window.location.hash));

  useEffect(() => {
    const onHash = () => setView(viewOf(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return (
    <main className="sys po">
      <div className="po-views">
        <ToggleGroup
          label="View"
          options={VIEWS}
          value={view}
          onChange={(next) => {
            window.location.hash = next;
          }}
        />
      </div>
      {view === 'batch' ? <Batch /> : <LogView key={view} view={view} />}
    </main>
  );
}
