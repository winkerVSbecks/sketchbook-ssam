/** Everything known to have gone out, newest first. Read-only. */
import { torontoDay } from '../review/posts.ts';
import { EmptyState, Numeral, Rail } from '../system/index.ts';
import { shortDay, type PostLog } from './log.ts';
import { PostSheet } from './parts.tsx';

export function History({ log }: { log: PostLog }) {
  const { sent, alts, sources } = log;
  const dated = sent.filter((p) => p.publishAt);
  const undated = sent.filter((p) => !p.publishAt);
  const damaged = [
    sources.queue === 'malformed' && 'social-queue.json',
    sources.history === 'malformed' && 'social-history.json',
  ].filter(Boolean);
  return (
    <>
      {/* A render posted twice is listed twice but counted once. */}
      <Numeral value={new Set(sent.map((p) => p.name)).size} label="renders sent" />
      <p className="po-text">
        Only posts that have been looked up so far, so an older render may have gone out without
        being listed.
      </p>
      {damaged.length > 0 && (
        <p className="po-text" role="alert">
          Could not read {damaged.join(' or ')} in output/.review/, so some posts are missing.
        </p>
      )}
      {sent.length === 0 && damaged.length === 0 && (
        <EmptyState title="Nothing sent yet">Posts show here once they go out.</EmptyState>
      )}
      {dated.length > 0 && (
        <section className="po-section">
          <Rail>From the queue</Rail>
          <PostSheet
            label="Sent from the queue"
            posts={dated}
            alts={alts}
            codeOf={(p) => (p.publishAt ? shortDay(torontoDay(new Date(p.publishAt))) : undefined)}
          />
        </section>
      )}
      {undated.length > 0 && (
        <section className="po-section">
          <Rail>Earlier, date not stored</Rail>
          <PostSheet label="Sent earlier" posts={undated} alts={alts} />
        </section>
      )}
    </>
  );
}
