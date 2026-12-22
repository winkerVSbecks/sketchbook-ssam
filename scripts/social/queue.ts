/**
 * What was already posted, and when the next renders go out.
 *
 * Nothing here talks to Typefully. Claude reads and schedules through the Typefully MCP and hands
 * the results to these functions as files, so repeats and dates are decided by tested code.
 */
import { nextNoons, stemOf, torontoDay } from '../../archive-app/src/review/posts.ts';

/** The only Typefully account posts may be read from or sent to: winkerVSbecks. */
export const SOCIAL_SET = 101486;

export type PastPost = { id: number; preview: string; updatedAt: string };

type ApiDraft = {
  id: number;
  social_set_id: number;
  status: string;
  preview: string;
  updated_at: string;
};

/** Published posts from saved `list_drafts` results. */
export function readPages(texts: string[]): PastPost[] {
  const posts = new Map<number, PastPost>();
  for (const draft of texts.flatMap((t) => (JSON.parse(t) as { results: ApiDraft[] }).results)) {
    if (draft.social_set_id !== SOCIAL_SET) {
      throw new Error(`Post ${draft.id} is from account ${draft.social_set_id}, not ${SOCIAL_SET}`);
    }
    if (draft.status !== 'published') continue;
    posts.set(draft.id, { id: draft.id, preview: draft.preview, updatedAt: draft.updated_at });
  }
  return [...posts.values()];
}

const HOUR = 3_600_000;
const NEAR_MS = 7 * 24 * HOUR;

/**
 * Posts that might contain one of `names`: last edited within 7 days of the render, not a video
 * when the render is a still (or the reverse), and not looked up before. Renders are mostly
 * posted within days of being made, so this stands in for reading every post.
 */
export function postsNear(posts: PastPost[], names: string[], known: Set<string>): number[] {
  const renders = names.flatMap((name) => {
    const [, day, h, m, s] =
      /^(\d{4}\.\d\d\.\d\d)-(\d\d)\.(\d\d)\.(\d\d)/.exec(name) ?? ([] as string[]);
    if (!day) return [];
    // The name is in Toronto time, 4 or 5 hours behind UTC; 4 is the one that misses nothing.
    const made = Date.parse(`${day.replaceAll('.', '-')}T${h}:${m}:${s}Z`) + 4 * HOUR;
    return [{ made, otherKind: /\.(mp4|mov)$/i.test(name) ? '🌄' : '🎥' }];
  });
  return posts
    .filter(({ id, preview, updatedAt }) => {
      const at = Date.parse(updatedAt);
      return (
        !known.has(String(id)) &&
        renders.some(
          (r) => at >= r.made && at <= r.made + NEAR_MS + HOUR && preview !== r.otherKind,
        )
      );
    })
    .map((post) => post.id);
}

/** Filenames by post id. */
export type History = Record<string, string[]>;

/** Reads `<post id> <filename>` lines, or `<post id> NONE` for a post without media. */
export function parseLookups(text: string): History {
  const history: History = {};
  for (const line of text.split('\n').filter((l) => l.trim())) {
    const [, id, name] = /^(\d+) (.+?)\s*$/.exec(line) ?? [];
    if (!id || !name || name === 'ERROR') throw new Error(`Cannot use this line: ${line}`);
    history[id] ??= [];
    if (name !== 'NONE') history[id].push(name);
  }
  return history;
}

export const postedStems = (history: History): Set<string> =>
  new Set(Object.values(history).flat().map(stemOf));

/** A render that was scheduled in Typefully. */
export type Sent = { name: string; draftId: number; publishAt: string };

/** Approved renders still to send, one a day, on days with nothing scheduled. */
export function planQueue(
  approved: string[],
  posted: Set<string>,
  sent: Sent[],
  taken: Set<string>,
  now: Date,
): { name: string; publishAt: string }[] {
  const done = new Set(sent.map((s) => s.name));
  const names = approved.filter((name) => !posted.has(stemOf(name)) && !done.has(name));
  const busy = new Set([...taken, ...sent.map((s) => torontoDay(new Date(s.publishAt)))]);
  const noons = nextNoons(now, busy, names.length);
  return names.map((name, i) => ({ name, publishAt: noons[i] }));
}
