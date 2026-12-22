/** The steps behind `npm run social`, with the API and storage passed in so tests can fake them. */
import { nextNoons, stemOf, torontoDay } from '../../archive-app/src/review/posts.ts';
import type { Prepared } from './media.ts';
import type { DraftSummary, Typefully } from './typefully.ts';

/** Filenames by draft id. Published posts never change, so they are read once. */
export type History = {
  drafts: Record<string, string[]>;
  /** scheduled and planned posts, re-read on every sync */
  pending: Record<string, string[]>;
};

export const emptyHistory = (): History => ({ drafts: {}, pending: {} });

/** Every render that is already posted or waiting to post, as `stemOf` stems. */
export const postedStems = (h: History): Set<string> =>
  new Set([...Object.values(h.drafts), ...Object.values(h.pending)].flat().map(stemOf));

const CONCURRENCY = 4;

/** Runs `work` over `items` a few at a time. After a failure, work under way finishes, then it throws. */
async function eachLimited<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const errors: unknown[] = [];
  const worker = async () => {
    while (queue.length && errors.length === 0) {
      await work(queue.shift() as T).catch((err) => errors.push(err));
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (errors.length) throw errors[0];
}

/** Reads the filenames of posts not seen before, saving as it goes so a rerun can resume. */
export async function syncHistory(
  api: Typefully,
  stored: History,
  save: (h: History) => void,
): Promise<History> {
  const history: History = { drafts: { ...stored.drafts }, pending: {} };
  const read = async (id: number) => {
    const media = await api.draftMedia(id);
    return Promise.all(media.map(async (m) => (await api.mediaInfo(m)).fileName));
  };

  const waiting = [...(await api.listDrafts('scheduled')), ...(await api.listDrafts('planned'))];
  await eachLimited(waiting, async ({ id }) => {
    history.pending[id] = await read(id);
  });
  const published = await api.listDrafts('published');
  await eachLimited(
    published.filter(({ id }) => !(id in history.drafts)),
    async ({ id }) => {
      history.drafts[id] = await read(id);
      save(history);
    },
  );
  save(history);
  return history;
}

/**
 * One render on its way out. It is saved as `scheduling` just before the post is created, so a run
 * that dies there can look the post up by title instead of creating it again.
 */
export type QueueEntry = {
  name: string;
  state: 'uploaded' | 'scheduling' | 'scheduled';
  mediaId: string;
  publishAt?: string;
  draftId?: number;
};

export type QueueDeps = {
  api: Typefully;
  /** Rejects when a render cannot be posted; that render is skipped. */
  prepare(name: string): Promise<Prepared>;
  exists(name: string): boolean;
  save(queue: QueueEntry[]): void;
  now: Date;
  log(line: string): void;
};

/** Toronto days that already have a post waiting. */
export const daysTaken = (waiting: DraftSummary[]): Set<string> =>
  new Set(waiting.flatMap((d) => (d.scheduledDate ? [torontoDay(new Date(d.scheduledDate))] : [])));

function stillToSend(approved: string[], posted: Set<string>, queue: QueueEntry[]): string[] {
  const done = new Set(queue.filter((q) => q.state === 'scheduled').map((q) => q.name));
  return approved.filter((name) => !posted.has(stemOf(name)) && !done.has(name));
}

/** What `sendQueue` would schedule, and when. */
export function planQueue(
  approved: string[],
  posted: Set<string>,
  queue: QueueEntry[],
  taken: Set<string>,
  now: Date,
): { name: string; publishAt: string }[] {
  const names = stillToSend(approved, posted, queue);
  const noons = nextNoons(now, taken, names.length);
  return names.map((name, i) => ({ name, publishAt: noons[i] }));
}

/** Uploads and schedules approved renders, one a day. Safe to rerun after any failure. */
export async function sendQueue(
  deps: QueueDeps,
  approved: string[],
  posted: Set<string>,
  stored: QueueEntry[],
  alts: Record<string, string>,
  limit = Infinity,
): Promise<QueueEntry[]> {
  const { api, log } = deps;
  await api.assertAccount();

  const entries = new Map(stored.map((q) => [q.name, q]));
  const record = (entry: QueueEntry) => {
    entries.set(entry.name, entry);
    deps.save([...entries.values()]);
  };

  const waiting = [...(await api.listDrafts('scheduled')), ...(await api.listDrafts('planned'))];
  const unsure = stored.filter((q) => q.state === 'scheduling');
  if (unsure.length) {
    const drafts = [...waiting, ...(await api.listDrafts('published'))];
    for (const entry of unsure) {
      const draft = drafts.find((d) => d.title === entry.name);
      record(
        draft
          ? { ...entry, state: 'scheduled', draftId: draft.id }
          : { name: entry.name, state: 'uploaded', mediaId: entry.mediaId },
      );
    }
  }

  const taken = daysTaken(waiting);
  let sent = 0;
  for (const name of stillToSend(approved, posted, [...entries.values()])) {
    if (sent >= limit) break;
    let mediaId = entries.get(name)?.mediaId;
    if (!mediaId) {
      if (!deps.exists(name)) {
        log(`Skipped ${name}: the file is missing`);
        continue;
      }
      let file: Prepared;
      try {
        file = await deps.prepare(name);
      } catch (err) {
        log(`Skipped ${name}: ${err instanceof Error ? err.message : err}`);
        continue;
      }
      mediaId = await api.upload(file.path, file.fileName, alts[name] ?? '');
      record({ name, state: 'uploaded', mediaId });
    }
    const [publishAt] = nextNoons(deps.now, taken, 1);
    record({ name, state: 'scheduling', mediaId, publishAt });
    const draftId = await api.schedule(mediaId, name, publishAt);
    record({ name, state: 'scheduled', mediaId, publishAt, draftId });
    taken.add(torontoDay(new Date(publishAt)));
    sent += 1;
    log(`Scheduled ${name} for ${torontoDay(new Date(publishAt))} at 12:00`);
  }
  return [...entries.values()];
}
