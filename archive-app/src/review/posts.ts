/**
 * Rules for the social post queue: which renders can still be picked, how they group, and when
 * they go out. Pure TypeScript (no Node or DOM), shared by `scripts/social.ts` and `/posts`.
 */
import type { AttributionFile } from './attribution';
import { parseName, seriesKeyOf } from './model';

/** What rejecting a sketch covers: its series when the file is labelled, else its work session. */
export type Group = { kind: 'series' | 'session'; key: string };
export type PostPick = { name: string; alt: string; group: Group };
export type Mark = { verdict: 'post' | 'no'; note: string; at: string };
export type PostMarks = { marks: Record<string, Mark>; rejected: Group[] };
/** `key` is the session's first filename. */
export type Session = { key: string; names: string[] };

const SESSION_GAP_MS = 45 * 60 * 1000;
const TIME_ZONE = 'America/Toronto';

/** A filename without its extension or punctuation, so a renamed or converted upload still matches. */
export const stemOf = (name: string): string =>
  name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .toLowerCase();

export const groupId = (g: Group): string => `${g.kind}:${g.key}`;

export function sessionsOf(names: string[]): Session[] {
  const dated = names
    .flatMap((name) => {
      const { ts } = parseName(name);
      return ts === null ? [] : [{ name, ts }];
    })
    .sort((a, b) => a.ts - b.ts || a.name.localeCompare(b.name));

  const sessions: Session[] = [];
  let last = -Infinity;
  for (const { name, ts } of dated) {
    if (ts - last > SESSION_GAP_MS) sessions.push({ key: name, names: [] });
    sessions.at(-1)?.names.push(name);
    last = ts;
  }
  return sessions;
}

/** `groupOf` for many files at once: the session lookup is built only once. */
export function grouper(
  sessions: Session[],
  files: AttributionFile['files'],
): (name: string) => Group {
  const sessionOf = new Map(sessions.flatMap((s) => s.names.map((n) => [n, s.key] as const)));
  return (name) => {
    const entry = files[name];
    const series = entry ? seriesKeyOf(entry) : null;
    return series
      ? { kind: 'series', key: series }
      : { kind: 'session', key: sessionOf.get(name) ?? name };
  };
}

export const groupOf = (
  name: string,
  sessions: Session[],
  files: AttributionFile['files'],
): Group => grouper(sessions, files)(name);

/** Files that were never posted (`posted` holds stems), marked, or rejected with their group. */
export function eligible(
  names: string[],
  posted: Set<string>,
  marks: PostMarks,
  sessions: Session[],
  files: AttributionFile['files'],
): string[] {
  const group = grouper(sessions, files);
  const rejected = new Set(marks.rejected.map(groupId));
  return names.filter(
    (name) =>
      !posted.has(stemOf(name)) &&
      !Object.hasOwn(marks.marks, name) &&
      !rejected.has(groupId(group(name))),
  );
}

/** Renders to post, in the order they were marked. Rejecting a sketch holds back all of it. */
export function approvedNames(
  marks: PostMarks,
  sessions: Session[],
  files: AttributionFile['files'],
): string[] {
  const group = grouper(sessions, files);
  const rejected = new Set(marks.rejected.map(groupId));
  return Object.keys(marks.marks).filter(
    (name) => marks.marks[name]?.verdict === 'post' && !rejected.has(groupId(group(name))),
  );
}

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const hourFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  hourCycle: 'h23',
});

/** The calendar day in Toronto, `YYYY-MM-DD`. */
export const torontoDay = (at: Date): string => dayFormat.format(at);

/** 12:00 in Toronto on `day`. Clocks change at 2am, so the offset at 17:00 UTC is noon's offset. */
function noonOn(day: string): Date {
  const guess = new Date(`${day}T17:00:00.000Z`);
  return new Date(guess.getTime() + (12 - Number(hourFormat.format(guess))) * 3_600_000);
}

/** Room to upload before a post is due. */
const LEAD_MS = 30 * 60_000;

/** The next `count` free noons as ISO UTC, one a day, skipping `takenDays`. Today counts if noon is far enough off. */
export function nextNoons(now: Date, takenDays: Set<string>, count: number): string[] {
  const out: string[] = [];
  // Step through calendar days at 12:00 UTC, where adding a day never lands on the same date twice.
  const cursor = new Date(`${torontoDay(now)}T12:00:00.000Z`);
  while (out.length < count) {
    const day = cursor.toISOString().slice(0, 10);
    const noon = noonOn(day);
    const inTime = noon.getTime() - now.getTime() >= LEAD_MS;
    if (inTime && !takenDays.has(day)) out.push(noon.toISOString());
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}
