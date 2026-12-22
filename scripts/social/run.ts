/** The steps behind `npm run social`, with the API and storage passed in so tests can fake them. */
import { stemOf } from '../../archive-app/src/review/posts.ts';
import type { Typefully } from './typefully.ts';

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
