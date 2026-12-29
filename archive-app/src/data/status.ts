/**
 * What is new and what has gone stale, from the joined model. Pure TypeScript (no Node or DOM).
 * The rules mirror the commands that fix each item, so the numbers agree with what they would do.
 */
import { torontoDay } from '../review/posts.ts';
import type { SketchEntry } from '../types.ts';
import type { SourceKey, SourceState } from './sources.ts';
import type { Work } from './work.ts';

/** `tag:output` leaves an export this young for a later run (`WINDOW_AFTER_MS` in its shortlist). */
export const LABEL_WAIT_MS = 3 * 86_400_000;

const DAY_MS = 86_400_000;

/** A sketch entry point on disk, and the last commit that touched it (null when untracked). */
export type SketchFile = { id: string; path: string; sha: string | null };

export type StaleSketch = {
  id: string;
  path: string;
  reason: 'new' | 'no-image' | 'changed' | 'untracked';
};

/** Same decisions as the plan in `scripts/archive.ts`. */
export function staleSketches(files: SketchFile[], archived: SketchEntry[]): StaleSketch[] {
  const byId = new Map(archived.map((s) => [s.id, s]));
  return files.flatMap(({ id, path, sha }): StaleSketch[] => {
    const entry = byId.get(id);
    if (!entry) return [{ id, path, reason: 'new' }];
    if (!entry.cloudinary) return [{ id, path, reason: 'no-image' }];
    if (!sha) return [{ id, path, reason: 'untracked' }];
    return entry.lastCommitSha === sha ? [] : [{ id, path, reason: 'changed' }];
  });
}

/** A section is null when the file it depends on is damaged (or, for the Atlas, absent). */
export type Status = {
  now: string;
  sources: Record<SourceKey, SourceState>;
  renders: {
    total: number;
    keepers: number;
    /** exports stamped after `since`; null when no time was given */
    since: { at: string; count: number } | null;
    latest: { name: string; at: string } | null;
  };
  labels: {
    labelled: number;
    /** everything without a series: `due` + `waiting` + `undecided` */
    unlabelled: number;
    /** `tag:output` would label these now */
    due: number;
    /** too young for `tag:output` */
    waiting: number;
    /** already asked, with no confident answer; running it again changes nothing */
    undecided: number;
    /** when the newest label was written */
    updatedAt: string | null;
  } | null;
  archive: {
    total: number;
    generatedAt: string | null;
    /** sketches newer than their archive entry; null when git could not be read */
    stale: StaleSketch[] | null;
  } | null;
  atlas: {
    generatedAt: string;
    /** whole days */
    ageDays: number;
    /** archived but not in the Atlas */
    missing: string[];
    /** in the Atlas but no longer archived */
    departed: string[];
    /** when threads and insights were written, and sketches begun since; null when unknown */
    insights: { writtenAt: string; startedSince: number } | null;
  } | null;
  queue: {
    /** Toronto days that still have a post to come */
    daysLeft: number;
    lastAt: string | null;
    /** soonest first */
    upcoming: { name: string; publishAt: string }[];
    /** approved renders not yet queued; null when the answers are damaged */
    approved: number | null;
  } | null;
};

function labelStatus({ sources, renders }: Work, now: number): Status['labels'] {
  if (sources.labels.state === 'malformed') return null;
  const labels = new Map(Object.entries(sources.labels.data?.files ?? {}));
  let [labelled, due, waiting, undecided] = [0, 0, 0, 0];
  for (const { name, series, ts } of renders) {
    const entry = labels.get(name);
    if (series) labelled++;
    else if (entry && entry.reason !== 'error') undecided++;
    else if (ts !== null && ts + LABEL_WAIT_MS > now) waiting++;
    else due++;
  }
  let updatedAt: string | null = null;
  for (const { taggedAt } of labels.values()) {
    if (taggedAt && (updatedAt === null || taggedAt > updatedAt)) updatedAt = taggedAt;
  }
  const unlabelled = due + waiting + undecided;
  return { labelled, unlabelled, due, waiting, undecided, updatedAt };
}

function atlasStatus({ sources }: Work, now: number): Status['atlas'] {
  const atlas = sources.atlas.data;
  // Without a readable archive every sketch would look departed.
  if (!atlas || sources.archive.state === 'malformed') return null;
  const sketches = sources.archive.data?.sketches ?? [];
  const archived = new Set(sketches.map((s) => s.id));
  const known = new Set(atlas.nodes.map((n) => n.id));
  // By day, as `scripts/atlas/synthesis.ts status` counts it.
  const writtenAt = sources.insights.data?.generatedAt ?? null;
  const day = writtenAt?.slice(0, 10) ?? '';
  return {
    generatedAt: atlas.generatedAt,
    ageDays: Math.max(0, Math.floor((now - Date.parse(atlas.generatedAt)) / DAY_MS)),
    missing: [...archived].filter((id) => !known.has(id)),
    departed: [...known].filter((id) => !archived.has(id)),
    insights: writtenAt
      ? {
          writtenAt,
          startedSince: sketches.filter((s) => s.firstCommitDate.slice(0, 10) > day).length,
        }
      : null,
  };
}

function queueStatus({ sources, posts }: Work, now: number): Status['queue'] {
  if (sources.queue.state === 'malformed') return null;
  const upcoming = (sources.queue.data ?? [])
    .filter((q) => Date.parse(q.publishAt) > now)
    .sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt))
    .map(({ name, publishAt }) => ({ name, publishAt }));
  return {
    daysLeft: new Set(upcoming.map((q) => torontoDay(new Date(q.publishAt)))).size,
    lastAt: upcoming.at(-1)?.publishAt ?? null,
    upcoming,
    approved:
      sources.marks.state === 'malformed'
        ? null
        : posts.filter((p) => p.state === 'approved').length,
  };
}

export type StatusOptions = {
  now: Date;
  since: Date | null;
  /** entry points on disk; null when git could not be read */
  files: SketchFile[] | null;
};

export function workStatus(work: Work, { now, since, files }: StatusOptions): Status {
  const { sources, renders } = work;
  const at = now.getTime();
  const [latest] = renders;
  const sketches = sources.archive.data?.sketches ?? [];
  return {
    now: now.toISOString(),
    sources: Object.fromEntries(
      Object.entries(sources).map(([key, { state }]) => [key, state]),
    ) as Status['sources'],
    renders: {
      total: renders.length,
      keepers: renders.filter((r) => r.kept).length,
      since: since && {
        at: since.toISOString(),
        count: renders.filter((r) => r.ts !== null && r.ts > since.getTime()).length,
      },
      latest:
        latest && latest.ts !== null
          ? { name: latest.name, at: new Date(latest.ts).toISOString() }
          : null,
    },
    labels: labelStatus(work, at),
    archive:
      sources.archive.state === 'malformed'
        ? null
        : {
            total: sketches.length,
            generatedAt: sources.archive.data?.generatedAt ?? null,
            stale: files && staleSketches(files, sketches),
          },
    atlas: atlasStatus(work, at),
    queue: queueStatus(work, at),
  };
}
