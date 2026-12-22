/**
 * What was already posted, and when the next renders go out.
 *
 * Nothing here talks to Typefully. Claude reads and schedules through the Typefully MCP and hands
 * the results to these functions as files, so repeats and dates are decided by tested code.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as lockfile from 'proper-lockfile';
import { nextNoons, stemOf, torontoDay } from '../../archive-app/src/review/posts.ts';

/** The only Typefully account posts may be read from or sent to: winkerVSbecks. */
export const SOCIAL_SET = 101486;

/** A post in Typefully that is published or on its way. */
export type Draft = {
  id: number;
  status: string;
  preview: string;
  title: string | null;
  updatedAt: string;
  /** when it goes out, or went out */
  date: string | null;
};

type ApiDraft = {
  id: number;
  social_set_id: number;
  status: string;
  preview: string;
  draft_title: string | null;
  updated_at: string;
  scheduled_date: string | null;
  published_at: string | null;
};
type ApiPage = { results: ApiDraft[]; count: number };

/** Posts from saved `list_drafts` results. Only past posts may be an incomplete list. */
export function readDrafts(texts: string[]): Draft[] {
  const drafts = new Map<number, Draft>();
  const totals = new Map<string, number>();
  for (const { results, count } of texts.map((t) => JSON.parse(t) as ApiPage)) {
    for (const d of results) {
      if (d.social_set_id !== SOCIAL_SET) {
        throw new Error(`Post ${d.id} is from account ${d.social_set_id}, not ${SOCIAL_SET}`);
      }
      if (d.status === 'draft') continue;
      totals.set(d.status, count);
      drafts.set(d.id, {
        id: d.id,
        status: d.status,
        preview: d.preview,
        title: d.draft_title,
        updatedAt: d.updated_at,
        date: d.published_at ?? d.scheduled_date,
      });
    }
  }
  const all = [...drafts.values()];
  for (const [status, total] of totals) {
    const got = all.filter((d) => d.status === status).length;
    if (status !== 'published' && got < total) {
      throw new Error(`Only ${got} of ${total} ${status} posts were given; list the rest too`);
    }
  }
  return all;
}

const HOUR = 3_600_000;
const NEAR_MS = 7 * 24 * HOUR;

/**
 * When a render was made, from the date anywhere in its name, or null without one. Names are in
 * Toronto time, 4 or 5 hours behind UTC; this uses 4, so the result is never too late.
 */
export function madeAt(name: string): number | null {
  const [, y, mo, d, h, mi, s] =
    /(\d{4})[.-](\d\d)[.-](\d\d)(?:-| at )(\d\d)\.(\d\d)\.(\d\d)/.exec(name) ?? [];
  return y ? Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`) + 4 * HOUR : null;
}

/**
 * Ids of posts that might contain one of `names`, so their files need looking up:
 * - past posts last edited within 7 days of the render, not a video when the render is a still (or
 *   the reverse), and not looked up before. Renders are mostly posted within days of being made, so
 *   this stands in for reading every post.
 * - every waiting post this tool did not make, each time, because those can still be edited.
 */
export function postsToCheck(
  drafts: Draft[],
  names: string[],
  known: Set<string>,
  sent: Sent[],
): number[] {
  const ours = new Set(sent.map((s) => s.draftId));
  const renders = names.flatMap((name) => {
    const made = madeAt(name);
    if (made === null) return [];
    return [{ made, otherKind: /\.(mp4|mov)$/i.test(name) ? '🌄' : '🎥' }];
  });
  return drafts
    .filter(({ id, status, preview, updatedAt }) => {
      if (ours.has(id)) return false;
      if (status !== 'published') return true;
      const at = Date.parse(updatedAt);
      return (
        !known.has(String(id)) &&
        renders.some(
          (r) => at >= r.made && at <= r.made + NEAR_MS + HOUR && preview !== r.otherKind,
        )
      );
    })
    .map((d) => d.id);
}

/** Toronto days that already have a post on the way. */
export const takenDays = (drafts: Draft[]): Set<string> =>
  new Set(
    drafts
      .filter((d) => d.date && d.status !== 'published' && d.status !== 'error')
      .map((d) => torontoDay(new Date(d.date as string))),
  );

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

/**
 * Posts this tool made but never recorded, because a run stopped halfway. Each carries the render's
 * filename as its title. A failed one counts too: it may have reached some of the platforms.
 */
export function unrecorded(drafts: Draft[], approved: string[], sent: Sent[]): Sent[] {
  const names = new Set(approved);
  for (const { name } of sent) names.delete(name);
  return drafts.flatMap(({ id, title, date, updatedAt }) =>
    title && names.delete(title)
      ? [{ name: title, draftId: id, publishAt: date ?? updatedAt }]
      : [],
  );
}

export const readSent = (path: string): Sent[] =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Sent[]) : [];

/** Records a scheduled render. Locked, so commands running together never drop each other's. */
export async function addSent(path: string, entry: Sent): Promise<void> {
  const release = await lockfile.lock(dirname(path), {
    lockfilePath: `${path}.lock`,
    retries: { retries: 50, minTimeout: 20, maxTimeout: 200 },
  });
  try {
    const sent = readSent(path);
    if (sent.some((s) => s.name === entry.name)) {
      throw new Error(`${entry.name} was already recorded`);
    }
    writeFileSync(`${path}.tmp`, JSON.stringify([...sent, entry], null, 2));
    renameSync(`${path}.tmp`, path);
  } finally {
    await release();
  }
}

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
