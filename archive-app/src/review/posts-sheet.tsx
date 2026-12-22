/**
 * `/posts`: decide which picked renders get posted. One render at a time, keyboard first:
 * `P` post, `N` no, `X` reject the whole sketch (or undo), arrows move. After the last render
 * comes an overview of the batch. Answers save as they are made.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { parseName } from './model.ts';
import { groupId, type PostMarks, type PostPick } from './posts.ts';

type Batch = { picks: PostPick[]; marks: PostMarks; groupSizes: Record<string, number> };
type Verdict = 'post' | 'no';

const fileUrl = (name: string) => `/output/${encodeURIComponent(name)}`;
const thumbUrl = (name: string) => `/thumbs/${encodeURIComponent(name)}`;

const groupName = ({ group }: PostPick) =>
  group.kind === 'series' ? group.key.replace(/^sketches\//, '') : 'this session';

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

async function post(url: string, body: unknown): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
}

export function PostsSheet() {
  const [batch, setBatch] = useState<Batch | 'missing' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [note, setNote] = useState('');
  const saving = useRef(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/posts');
    if (res.status === 404) return setBatch('missing');
    if (!res.ok) throw new Error('Could not read the batch or its answers.');
    const next = (await res.json()) as Batch;
    setBatch(next);
    return next;
  }, []);

  const moveTo = useCallback((index: number, from: Batch) => {
    const next = Math.max(0, Math.min(from.picks.length, index));
    setAt(next);
    const name = from.picks[next]?.name;
    setNote((name && from.marks.marks[name]?.note) || '');
  }, []);

  useEffect(() => {
    load()
      .then((loaded) => {
        if (!loaded) return;
        const first = loaded.picks.findIndex((p) => !(p.name in loaded.marks.marks));
        moveTo(first === -1 ? loaded.picks.length : first, loaded);
      })
      .catch((err: Error) => setError(err.message));
  }, [load, moveTo]);

  const ready = batch !== null && batch !== 'missing' ? batch : null;
  const pick = ready?.picks[at];
  const isRejected = (p: PostPick) =>
    ready?.marks.rejected.some((g) => groupId(g) === groupId(p.group)) ?? false;

  /** Save, re-read the answers, then move `step` renders on. One save at a time. */
  const save = async (send: () => Promise<void>, step: number) => {
    if (saving.current) return;
    saving.current = true;
    try {
      await send();
      const next = await load();
      if (next && step) moveTo(at + step, next);
      setError(null);
    } catch {
      setError('That was not saved. Is the Light Table still running?');
    } finally {
      saving.current = false;
    }
  };

  const mark = (p: PostPick, verdict: Verdict) =>
    save(() => post('/api/post-marks', { name: p.name, verdict, note }), 1);

  const toggleReject = (p: PostPick) =>
    isRejected(p)
      ? save(() => post('/api/post-rejects', { group: p.group, rejected: false }), 0)
      : save(async () => {
          // Keep an earlier answer, so undoing the rejection brings it back.
          if (!ready?.marks.marks[p.name]) {
            await post('/api/post-marks', { name: p.name, verdict: 'no', note });
          }
          await post('/api/post-rejects', { group: p.group, rejected: true });
        }, 0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!ready || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.target instanceof HTMLInputElement) {
        if (e.key === 'Enter' || e.key === 'Escape') e.target.blur();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'arrowleft') moveTo(at - 1, ready);
      else if (key === 'arrowright') moveTo(at + 1, ready);
      else if (pick && key === 'p') void mark(pick, 'post');
      else if (pick && key === 'n') void mark(pick, 'no');
      else if (pick && key === 'x') void toggleReject(pick);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (batch === 'missing') {
    return (
      <div className="posts empty">No batch yet. Ask Claude to pick some renders to post.</div>
    );
  }
  if (!ready) return <div className="posts empty">{error ?? 'Loading…'}</div>;

  const { picks, marks, groupSizes } = ready;
  const count = (v: Verdict) => picks.filter((p) => marks.marks[p.name]?.verdict === v).length;
  const left = picks.filter((p) => !(p.name in marks.marks) && !isRejected(p)).length;

  const header = (title: string) => (
    <header className="posts-bar">
      <span className="posts-title">{title}</span>
      <span>
        {count('post')} post · {count('no')} no · {left} left
      </span>
      {error ? (
        <span className="posts-error" role="alert">
          {error}
        </span>
      ) : null}
    </header>
  );

  if (!pick) {
    return (
      <div className="posts">
        {header(left ? `${plural(left, 'render')} still to mark` : 'All marked')}
        <div className="posts-grid">
          {picks.map((p, i) => (
            <button key={p.name} type="button" onClick={() => moveTo(i, ready)}>
              <img src={thumbUrl(p.name)} alt={p.alt} loading="lazy" />
              <span>
                {isRejected(p) ? 'sketch rejected' : (marks.marks[p.name]?.verdict ?? 'unmarked')}
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const verdict = marks.marks[pick.name]?.verdict;
  const rejected = isRejected(pick);
  const size = groupSizes[groupId(pick.group)] ?? 0;
  return (
    <div className="posts">
      {header(`${at + 1} / ${picks.length}`)}
      <figure className="posts-figure">
        {parseName(pick.name).kind === 'video' ? (
          <video
            key={pick.name}
            src={fileUrl(pick.name)}
            aria-label={pick.alt}
            autoPlay
            loop
            muted
            playsInline
          />
        ) : (
          <img key={pick.name} src={fileUrl(pick.name)} alt={pick.alt} />
        )}
        <figcaption>
          <span className="fname">{pick.name}</span> {pick.alt}
        </figcaption>
      </figure>
      <div className="posts-actions">
        <button type="button" onClick={() => moveTo(at - 1, ready)} disabled={at === 0}>
          ← Back
        </button>
        <button type="button" aria-pressed={verdict === 'no'} onClick={() => mark(pick, 'no')}>
          No (N)
        </button>
        <button type="button" aria-pressed={verdict === 'post'} onClick={() => mark(pick, 'post')}>
          Post (P)
        </button>
        <button type="button" onClick={() => moveTo(at + 1, ready)}>
          Skip →
        </button>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="Why? (optional)"
          aria-label="Reason (optional)"
        />
        <button type="button" aria-pressed={rejected} onClick={() => toggleReject(pick)}>
          {rejected
            ? `Undo: ${groupName(pick)} is rejected (X)`
            : `Reject all of ${groupName(pick)} (${plural(size, 'render')}) (X)`}
        </button>
      </div>
    </div>
  );
}
