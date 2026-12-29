/**
 * The files the companion joins, parsed and checked. Pure TypeScript (no Node or DOM): the server
 * hands in file text, tests hand in fixtures.
 *
 * Every file may be absent or damaged. Neither throws: the source is reported as `missing` or
 * `malformed` and reads as `null`, so one broken state file never takes a whole page down.
 */
import type { AtlasData } from '../atlas/model.ts';
import type { AttributionFile } from '../review/attribution.ts';
import type { PostMarks, PostPick } from '../review/posts.ts';
import type { Archive } from '../types.ts';

/** A render scheduled in Typefully (`social-queue.json`; written by `scripts/social/queue.ts`). */
export type QueueEntry = { name: string; draftId: number; publishAt: string };

export type SourceData = {
  archive: Archive;
  atlas: AtlasData;
  /** `scripts/atlas/data/synthesis/insights.json`, only for when it was written */
  insights: { generatedAt?: string };
  labels: AttributionFile;
  keepers: string[];
  /** the current batch */
  batch: PostPick[];
  marks: PostMarks;
  /** uploaded filenames by Typefully post id */
  history: Record<string, string[]>;
  queue: QueueEntry[];
};

export type SourceKey = keyof SourceData;
export type SourceState = 'ok' | 'missing' | 'malformed';
export type Source<T> = { state: SourceState; data: T | null };
export type Sources = { [K in SourceKey]: Source<SourceData[K]> };

export const SOURCE_KEYS: SourceKey[] = [
  'archive',
  'atlas',
  'insights',
  'labels',
  'keepers',
  'batch',
  'marks',
  'history',
  'queue',
];

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isDate = (v: unknown): v is string => isText(v) && !Number.isNaN(Date.parse(v));
const listOf = (v: unknown, test: (item: unknown) => boolean): boolean =>
  Array.isArray(v) && v.every(test);
const isGroup = (v: unknown): boolean => isObj(v) && isText(v.kind) && isText(v.key);

/** The fields the join reads, and nothing more: a new field elsewhere must not break a page. */
const CHECKS: Record<SourceKey, (v: unknown) => boolean> = {
  archive: (v) =>
    isObj(v) &&
    isDate(v.generatedAt) &&
    listOf(v.sketches, (s) => isObj(s) && isText(s.id) && isDate(s.firstCommitDate)),
  atlas: (v) =>
    isObj(v) &&
    isDate(v.generatedAt) &&
    listOf(v.nodes, (n) => isObj(n) && isText(n.id) && listOf(n.colorSystems, isText)) &&
    listOf(v.threads, (t) => isObj(t) && isText(t.key) && listOf(t.members, isText)) &&
    listOf(v.colorSystems, (c) => isObj(c) && isText(c.key)) &&
    listOf(v.edges, (e) => Array.isArray(e) && isText(e[0]) && isText(e[1])),
  insights: (v) => isObj(v) && (v.generatedAt === undefined || isDate(v.generatedAt)),
  labels: (v) =>
    isObj(v) && v.version === 1 && isObj(v.files) && listOf(Object.values(v.files), isObj),
  keepers: (v) => listOf(v, isText),
  batch: (v) => listOf(v, (p) => isObj(p) && isText(p.name) && isGroup(p.group)),
  marks: (v) =>
    isObj(v) &&
    isObj(v.marks) &&
    listOf(Object.values(v.marks), isObj) &&
    listOf(v.rejected, isGroup),
  history: (v) => isObj(v) && listOf(Object.values(v), (names) => listOf(names, isText)),
  queue: (v) =>
    listOf(
      v,
      (q) => isObj(q) && isText(q.name) && isDate(q.publishAt) && Number.isInteger(q.draftId),
    ),
};

/** `text` is null when the file does not exist. */
export function parseSource<K extends SourceKey>(
  key: K,
  text: string | null,
): Source<SourceData[K]> {
  if (text === null) return { state: 'missing', data: null };
  try {
    const data: unknown = JSON.parse(text);
    if (CHECKS[key](data)) return { state: 'ok', data: data as SourceData[K] };
  } catch {
    /* reported below */
  }
  return { state: 'malformed', data: null };
}

export function parseSources(texts: Partial<Record<SourceKey, string | null>>): Sources {
  return Object.fromEntries(
    SOURCE_KEYS.map((key) => [key, parseSource(key, texts[key] ?? null)]),
  ) as Sources;
}
