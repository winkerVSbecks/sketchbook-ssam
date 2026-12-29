/**
 * What `/posts` shows of the queue and the past, from the joined model. Pure TypeScript (no Node
 * or DOM). Days are Toronto days, `YYYY-MM-DD`, because that is how the queue is filled.
 */
import type { Source, SourceData } from '../data/sources.ts';
import type { Post, Work } from '../data/work.ts';
import { torontoDay } from '../review/posts.ts';

type LogSource = 'queue' | 'history' | 'marks';

/** The body of `GET /api/post-log`. */
export type PostLog = {
  sources: Record<LogSource, Source<unknown>['state']>;
  /** soonest first */
  scheduled: Post[];
  /** waiting to be queued, in the order they were marked */
  approved: Post[];
  /** newest first; posts without a stored date follow the dated ones */
  sent: Post[];
  /** alt text by render name, where some was written */
  alts: Record<string, string>;
};

export type CalendarDay = { day: string; posts: Post[] };

const DAY_MS = 86_400_000;

const byDate = (a: Post, b: Post) => (a.publishAt ?? '').localeCompare(b.publishAt ?? '');

export function postLog({ sources, posts }: Work, alts: Record<string, string>): PostLog {
  const inState = (state: Post['state']) => posts.filter((p) => p.state === state);
  const stateOf = (key: LogSource & keyof SourceData) => sources[key].state;
  return {
    sources: { queue: stateOf('queue'), history: stateOf('history'), marks: stateOf('marks') },
    scheduled: inState('scheduled').sort(byDate),
    approved: inState('approved'),
    // Typefully numbers its posts in order, which dates the ones whose day was never stored.
    sent: inState('sent').sort((a, b) => byDate(b, a) || (b.draftId ?? 0) - (a.draftId ?? 0)),
    alts,
  };
}

/** Midday UTC, where adding whole days never crosses a clock change. */
const middayOf = (day: string): number => Date.parse(`${day}T12:00:00.000Z`);
const dayAt = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Whole weeks, Sunday first, from this week to the week of the last post. */
export function calendarWeeks(posts: Post[], today: string): CalendarDay[][] {
  const byDay = new Map<string, Post[]>();
  for (const post of posts) {
    if (!post.publishAt) continue;
    const day = torontoDay(new Date(post.publishAt));
    byDay.set(day, [...(byDay.get(day) ?? []), post]);
  }
  const last = [today, ...byDay.keys()].reduce((a, b) => (a > b ? a : b));
  const start = middayOf(today) - new Date(middayOf(today)).getUTCDay() * DAY_MS;
  const weeks: CalendarDay[][] = [];
  for (let sunday = start; sunday <= middayOf(last); sunday += 7 * DAY_MS) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const day = dayAt(sunday + i * DAY_MS);
        return { day, posts: byDay.get(day) ?? [] };
      }),
    );
  }
  return weeks;
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (day: string) => formatter.format(middayOf(day));
};
/** "7 Jan" */
export const shortDay = format({ day: 'numeric', month: 'short' });
/** "Thursday 7 January 2027" */
export const longDay = format({
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
