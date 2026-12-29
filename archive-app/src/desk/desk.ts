/**
 * What the Desk says, from `/api/status`. Pure TypeScript (no Node or DOM).
 *
 * Every command here is text to copy. The Desk never runs one: archiving uploads, labelling is
 * paid for, and queueing publishes.
 */
import type { StaleSketch, Status } from '../data/status.ts';
import { parseName } from '../review/model.ts';

export type Command = {
  text: string;
  /** what running it does, when that is not plain from the sentence above it */
  note?: string;
};

/** One section's answer: a sentence, and what to run when there is something to do. */
export type Item = { says: string; stale: boolean; commands: Command[] };

const DAY_MS = 86_400_000;
/** The next batch takes a week to pick, mark and queue. */
const LOW_QUEUE_DAYS = 7;

const COUNT = new Intl.NumberFormat('en-US');
export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${COUNT.format(n)} ${n === 1 ? one : many}`;

const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const yearFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
/** "19 Dec", or "19 Dec 2025" outside this year. */
export const shortDay = (iso: string, now: string): string => {
  const at = new Date(iso);
  const sameYear = at.getFullYear() === new Date(now).getFullYear();
  return (sameYear ? dayFormat : yearFormat).format(at);
};

const postDayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Toronto',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
/** Posts go out by the Toronto calendar, wherever this is read: "Tue 29 Dec". */
export const postDay = (iso: string): string =>
  postDayFormat.format(new Date(iso)).replace(',', '');

const damaged = (what: string): Item => ({
  says: `${what} could not be read, so nothing can be said here.`,
  stale: false,
  commands: [],
});

export function archiveItem({ archive }: Status): Item {
  if (!archive) return damaged('archive.json');
  if (!archive.stale) return damaged('The git history');
  const { length } = archive.stale;
  if (length === 0) {
    return { says: 'Every sketch is archived as it stands.', stale: false, commands: [] };
  }
  return {
    says: `${plural(length, 'sketch', 'sketches')} not archived as ${length === 1 ? 'it stands' : 'they stand'}.`,
    stale: true,
    commands: [
      { text: 'npm run archive -- --dry-run', note: 'Prints the plan.' },
      { text: 'npm run archive', note: 'Renders and uploads them.' },
    ],
  };
}

export const REASONS: Record<StaleSketch['reason'], string> = {
  new: 'new',
  changed: 'changed',
  'no-image': 'no image',
  untracked: 'not committed',
};

export function atlasItem({ atlas, sources, now }: Status): Item {
  if (!atlas) {
    return damaged(sources.archive === 'malformed' ? 'archive.json' : 'atlas.json');
  }
  const { missing, departed, insights } = atlas;
  const parts = [
    missing.length > 0 &&
      `${plural(missing.length, 'archived sketch', 'archived sketches')} not in it`,
    departed.length > 0 &&
      `${plural(departed.length, 'sketch', 'sketches')} in it no longer archived`,
    insights &&
      insights.startedSince > 0 &&
      `${plural(insights.startedSince, 'sketch', 'sketches')} begun since its insights were written on ${shortDay(insights.writtenAt, now)}`,
  ].filter((part) => typeof part === 'string');
  if (parts.length === 0) {
    return {
      says: `The Atlas is up to date, built ${shortDay(atlas.generatedAt, now)}.`,
      stale: false,
      commands: [],
    };
  }
  return {
    says: `${parts.join('; ')}.`,
    stale: true,
    commands: [
      { text: 'npx tsx scripts/atlas/synthesis.ts status', note: 'Lists what is behind.' },
      { text: 'claude "/atlas-synthesis"', note: 'Tags, regroups and rewrites the insights.' },
    ],
  };
}

export function labelsItem({ labels, now }: Status): Item {
  if (!labels) return damaged('sketches.json');
  const written = labels.updatedAt ? `, last done ${shortDay(labels.updatedAt, now)}` : '';
  if (labels.due === 0) {
    return { says: `Nothing to label${written}.`, stale: false, commands: [] };
  }
  return {
    says: `${plural(labels.due, 'render')} to label${written}.`,
    stale: true,
    commands: [{ text: 'npm run tag:output', note: 'Calls a paid API for each one.' }],
  };
}

export function queueItem({ queue }: Status): Item {
  if (!queue) return damaged('social-queue.json');
  const { daysLeft, lastAt, approved } = queue;
  const left = lastAt
    ? `${plural(daysLeft, 'day')} of posts left, the last on ${postDay(lastAt)}.`
    : 'Nothing is queued.';
  if (approved === null) {
    return {
      says: `${left} post-marks.json could not be read, so approved renders cannot be counted.`,
      stale: true,
      commands: [],
    };
  }
  if (approved) {
    return {
      says: `${left} ${plural(approved, 'approved render')} not queued yet.`,
      stale: true,
      commands: [
        { text: 'claude "/queue-posts"', note: 'Shows the list and asks before posting.' },
      ],
    };
  }
  const low = daysLeft < LOW_QUEUE_DAYS;
  return {
    says: left,
    stale: low,
    commands: low
      ? [{ text: 'claude "/pick-posts"', note: 'Picks a batch to mark in Posts.' }]
      : [],
  };
}

/** Names stamped after `since`, newest first. The same rule as `renders.since` in the status. */
export function rendersSince(names: string[], since: string): string[] {
  const after = Date.parse(since);
  return names
    .flatMap((name) => {
      const { ts } = parseName(name);
      return ts !== null && ts > after ? [{ name, ts }] : [];
    })
    .sort((a, b) => b.ts - a.ts || (a.name < b.name ? 1 : -1))
    .map(({ name }) => name);
}

const stampFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
/** "28 Dec 21:11", or the name itself when it carries no time. */
export function renderStamp(name: string): string {
  const { ts } = parseName(name);
  return ts === null ? name : stampFormat.format(ts).replace(',', '');
}

export type Month = {
  /** "2026.12" */
  key: string;
  /** "Dec 2026" */
  label: string;
  renders: number;
  kept: number;
};

const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' });

/** The twelve months up to `now`, newest first, empty ones included. */
export function activity(names: string[], keepers: string[], now: Date): Month[] {
  const months = Array.from({ length: 12 }, (_, i): Month => {
    const first = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const month = String(first.getMonth() + 1).padStart(2, '0');
    return {
      key: `${first.getFullYear()}.${month}`,
      label: monthFormat.format(first),
      renders: 0,
      kept: 0,
    };
  });
  const byKey = new Map(months.map((m) => [m.key, m]));
  const kept = new Set(keepers);
  for (const name of names) {
    const month = byKey.get(parseName(name).dayKey.slice(0, 7));
    if (!month) continue;
    month.renders += 1;
    if (kept.has(name)) month.kept += 1;
  }
  return months;
}

/** "14:02" for earlier today, else the day. */
export function sinceLabel(since: string, now: string): string {
  const at = new Date(since);
  if (Date.parse(now) - at.getTime() < DAY_MS && at.getDate() === new Date(now).getDate()) {
    return at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  }
  return shortDay(since, now);
}
