/**
 * The current batch on `/posts`: decide which picked renders get posted. One render at a time, keyboard first:
 * `P` post, `N` no, `X` reject the whole sketch (or undo), arrows move. After the last render
 * comes an overview of the batch. Answers save as they are made.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlaceKeys, type Shortcut } from '../app/keys.ts';
import { parseName } from '../review/model.ts';
import { groupId, type PostMarks, type PostPick } from '../review/posts.ts';
import {
  Button,
  ContactSheet,
  EmptyState,
  Field,
  Mark,
  Specimen,
  TextLink,
  ToggleGroup,
} from '../system/index.ts';
import { fileUrl, seriesUrl, Thumb } from './parts.tsx';

type BatchData = { picks: PostPick[]; marks: PostMarks; groupSizes: Record<string, number> };
type Verdict = 'post' | 'no';

/** Rows for the app's `?` sheet. */
const SHORTCUTS: Shortcut[] = [
  [['←', '→'], 'previous / next render'],
  [['p'], 'post it'],
  [['n'], 'do not post it'],
  [['x'], 'reject the whole sketch, or undo'],
];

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

export function Batch() {
  usePlaceKeys(SHORTCUTS);
  const [batch, setBatch] = useState<BatchData | 'missing' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [note, setNote] = useState('');
  const saving = useRef(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/posts');
    if (res.status === 404) return setBatch('missing');
    if (!res.ok) throw new Error('Could not read the batch or its answers.');
    const next = (await res.json()) as BatchData;
    setBatch(next);
    return next;
  }, []);

  const moveTo = useCallback((index: number, from: BatchData) => {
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
      setError('That was not saved. Is the companion still running?');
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
      // A dialog over the page has the keys: a letter typed there must not mark a render.
      if (document.querySelector('dialog[open]')) return;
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
      <div className="po-page">
        <EmptyState title="No batch yet">Ask Claude to pick some renders to post.</EmptyState>
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="po-page">
        {error ? <EmptyState title="No batch to show">{error}</EmptyState> : 'Loading…'}
      </div>
    );
  }

  const { picks, marks, groupSizes } = ready;
  const count = (v: Verdict) => picks.filter((p) => marks.marks[p.name]?.verdict === v).length;
  const left = picks.filter((p) => !(p.name in marks.marks) && !isRejected(p)).length;

  const header = (title: string) => (
    <header className="po-bar sys-label">
      <span>{title}</span>
      <span>
        {count('post')} post · {count('no')} no · {left} left
      </span>
      {error ? <span role="alert">{error}</span> : null}
    </header>
  );

  if (!pick) {
    return (
      <>
        {header(left ? `${plural(left, 'render')} still to mark` : 'All marked')}
        <div className="po-page">
          <ContactSheet label="Batch">
            {picks.map((p, i) => (
              <Specimen
                key={p.name}
                code={isRejected(p) ? 'sketch rejected' : (marks.marks[p.name]?.verdict ?? '–')}
                title={`${i + 1}/${picks.length}`}
                onClick={() => moveTo(i, ready)}
              >
                <Thumb name={p.name} alt={p.alt} />
              </Specimen>
            ))}
          </ContactSheet>
        </div>
      </>
    );
  }

  const verdict = marks.marks[pick.name]?.verdict;
  const rejected = isRejected(pick);
  const size = groupSizes[groupId(pick.group)] ?? 0;
  return (
    <>
      {header(`${at + 1} / ${picks.length}`)}
      <figure className="po-figure">
        <div className="po-work">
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
        </div>
        <figcaption>
          <span className="sys-label">
            {pick.name}
            {pick.group.kind === 'series' && (
              <>
                {' · '}
                <TextLink href={seriesUrl(pick.group.key)}>{groupName(pick)}</TextLink>
              </>
            )}
          </span>
          <span>{pick.alt}</span>
        </figcaption>
      </figure>
      <div className="po-actions">
        <Button onClick={() => moveTo(at - 1, ready)} disabled={at === 0}>
          ← Back
        </Button>
        <ToggleGroup<Verdict | 'none'>
          label="Answer"
          options={[
            { value: 'no', label: 'No (N)' },
            { value: 'post', label: 'Post (P)' },
          ]}
          value={verdict ?? 'none'}
          onChange={(v) => v !== 'none' && void mark(pick, v)}
        />
        <Button onClick={() => moveTo(at + 1, ready)}>Skip →</Button>
        <Field
          label="Why?"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="optional"
        />
        <Button aria-pressed={rejected} onClick={() => void toggleReject(pick)}>
          <Mark on={rejected} />
          {rejected
            ? `Undo: ${groupName(pick)} is rejected (X)`
            : `Reject all of ${groupName(pick)} (${plural(size, 'render')}) (X)`}
        </Button>
      </div>
    </>
  );
}
