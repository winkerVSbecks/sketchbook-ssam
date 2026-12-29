/**
 * One joined model of the work: every archived sketch, render, keeper and post, by series.
 * Pure TypeScript (no Node or DOM). `status.ts` answers what is stale from the same model.
 *
 * A series is keyed the way render labels are (`seriesOf`): the first path segment under
 * `sketches/`, so a one-off sketch is a series of its own.
 */
import { seriesOf } from '../review/attribution.ts';
import { parseName, seriesKeyOf } from '../review/model.ts';
import { approvedNames, groupId, sessionsOf, stemOf } from '../review/posts.ts';
import type { SketchEntry } from '../types.ts';
import type { Sources } from './sources.ts';

export type Plate = {
  /** 1 is the oldest sketch */
  number: number;
  /** e.g. "P0446" */
  label: string;
  id: string;
  name: string;
  /** series key, e.g. "sketches/nalee" */
  series: string;
  path: string;
  created: string;
  archivedAt: string;
  image: { url: string; width: number; height: number } | null;
};

export type Numbering = {
  /** oldest first */
  plates: Plate[];
  /** catalogue number by series key, in the order each series began */
  catalogue: Map<string, number>;
};

export type Render = {
  name: string;
  kind: 'image' | 'video';
  /** ms epoch from the filename; null for undated files */
  ts: number | null;
  kept: boolean;
  series: string | null;
  sketch: string | null;
};

/**
 * `sent` is out (or due out by now), `scheduled` is in the queue, `approved` waits to be queued,
 * `picked` waits for an answer on `/posts`, `declined` was turned down, alone or with its series.
 */
export type PostState = 'sent' | 'scheduled' | 'approved' | 'picked' | 'declined';

export type Post = {
  /** the render in `output/`, or the uploaded filename when no render matches */
  name: string;
  /** false when the render is no longer in `output/` */
  onDisk: boolean;
  series: string | null;
  state: PostState;
  /** null for posts not yet queued, and for older posts, whose dates were never stored */
  publishAt: string | null;
  /** Typefully post id */
  draftId: number | null;
};

export type Kin = {
  id: string;
  key: string;
  /** strongest similarity between any two sketches of the pair, 0..1 */
  weight: number;
  /** how many sketch pairs connect the two series */
  links: number;
  /** the strongest pair: [this series' sketch, the kin's sketch] */
  via: [string, string];
};

export type SeriesSummary = {
  /** as in the route, e.g. "nalee" */
  id: string;
  key: string;
  /** null for a series known only from its renders: nothing of it is archived */
  catalogue: number | null;
  /** e.g. "S012" */
  label: string | null;
  /** oldest first */
  plates: Plate[];
  /** newest first */
  renders: Render[];
  /** how many of `renders` are kept */
  keepers: number;
  /** closest first */
  kin: Kin[];
  threads: { key: string; name: string; note: string; members: string[] }[];
  /** most used first; `count` is the number of plates importing it */
  colorSystems: { key: string; name: string; count: number }[];
  posts: Post[];
};

export type Work = {
  sources: Sources;
  numbering: Numbering;
  /** newest first, undated last */
  renders: Render[];
  posts: Post[];
  /** every series key, archived ones in catalogue order, then those known only from renders */
  seriesKeys: string[];
};

export const plateLabel = (n: number): string => `P${String(n).padStart(4, '0')}`;
export const catalogueLabel = (n: number): string => `S${String(n).padStart(3, '0')}`;

/** Series key → route id: "sketches/nalee" → "nalee". */
export const seriesId = (key: string): string => key.replace(/^sketches\//, '');
/** Route id (or key) → series key. */
export const seriesKey = (id: string): string => `sketches/${seriesId(id)}`;

/**
 * Plate and catalogue numbers, by first commit date. They depend only on the archive's contents,
 * never its order, and a sketch committed after the rest always takes the next number. Archiving
 * a sketch late, after newer ones were archived, does shift the plates that follow it.
 * An entry without an image still holds its number.
 */
export function numberWork(sketches: SketchEntry[]): Numbering {
  // Dates carry the author's UTC offset, so compare instants, not text.
  const at = new Map(sketches.map((s) => [s.id, Date.parse(s.firstCommitDate)]));
  const plates = [...sketches]
    .sort((a, b) => at.get(a.id)! - at.get(b.id)! || (a.id < b.id ? -1 : 1))
    .map((s, i): Plate => ({
      number: i + 1,
      label: plateLabel(i + 1),
      id: s.id,
      name: s.name,
      series: seriesOf(s.id),
      path: s.path,
      created: s.firstCommitDate,
      archivedAt: s.archivedAt,
      image: s.cloudinary
        ? { url: s.cloudinary.url, width: s.cloudinary.width, height: s.cloudinary.height }
        : null,
    }));
  const catalogue = new Map<string, number>();
  for (const { series } of plates) {
    if (!catalogue.has(series)) catalogue.set(series, catalogue.size + 1);
  }
  return { plates, catalogue };
}

function joinRenders(names: string[], sources: Sources): Render[] {
  const kept = new Set(sources.keepers.data);
  const labels = new Map(Object.entries(sources.labels.data?.files ?? {}));
  return names
    .map((name): Render => {
      const { kind, ts } = parseName(name);
      const label = labels.get(name);
      return {
        name,
        kind,
        ts,
        kept: kept.has(name),
        series: label ? seriesKeyOf(label) : null,
        sketch: label?.sketch ?? null,
      };
    })
    .sort((a, b) => (b.ts ?? -Infinity) - (a.ts ?? -Infinity) || (a.name < b.name ? 1 : -1));
}

function joinPosts(names: string[], sources: Sources, now: Date): Post[] {
  const labels = sources.labels.data?.files ?? {};
  const onDisk = new Set(names);
  // Uploads were often renamed or converted; stems are how the rest of the pipeline matches them.
  const byStem = new Map(names.map((name) => [stemOf(name), name]));
  const post = (
    upload: string,
    state: PostState,
    publishAt: string | null = null,
    draftId: number | null = null,
  ): Post => {
    const name = onDisk.has(upload) ? upload : (byStem.get(stemOf(upload)) ?? upload);
    const label = Object.hasOwn(labels, name) ? labels[name] : undefined;
    return {
      name,
      onDisk: onDisk.has(name),
      series: label ? seriesKeyOf(label) : null,
      state,
      publishAt,
      draftId,
    };
  };

  const queue = [...(sources.queue.data ?? [])].sort(
    (a, b) => Date.parse(b.publishAt) - Date.parse(a.publishAt),
  );
  const queuedIds = new Set(queue.map((q) => String(q.draftId)));
  const out = queue.map((q) =>
    post(q.name, new Date(q.publishAt) > now ? 'scheduled' : 'sent', q.publishAt, q.draftId),
  );
  for (const [id, uploads] of Object.entries(sources.history.data ?? {})) {
    if (!queuedIds.has(id)) out.push(...uploads.map((u) => post(u, 'sent', null, Number(id))));
  }

  // Answers and picks only matter for renders that have not gone out.
  const done = new Set(out.map((p) => stemOf(p.name)));
  const marks = sources.marks.data ?? { marks: {}, rejected: [] };
  const approved = new Set(approvedNames(marks, sessionsOf(names), labels));
  for (const name of Object.keys(marks.marks)) {
    if (!done.has(stemOf(name))) out.push(post(name, approved.has(name) ? 'approved' : 'declined'));
  }
  const rejected = new Set(marks.rejected.map(groupId));
  for (const { name, group } of sources.batch.data ?? []) {
    if (done.has(stemOf(name)) || Object.hasOwn(marks.marks, name)) continue;
    // With the answers unreadable, nobody knows whether this one still waits.
    if (sources.marks.state === 'malformed') continue;
    out.push(post(name, rejected.has(groupId(group)) ? 'declined' : 'picked'));
  }
  return out;
}

/** `names` are the media files in `output/`; `now` splits the queue into sent and scheduled. */
export function joinWork(sources: Sources, names: string[], now: Date): Work {
  const numbering = numberWork(sources.archive.data?.sketches ?? []);
  const renders = joinRenders(names, sources);
  const rendersOnly = new Set(
    renders.flatMap((r) => (r.series && !numbering.catalogue.has(r.series) ? [r.series] : [])),
  );
  return {
    sources,
    numbering,
    renders,
    posts: joinPosts(names, sources, now),
    seriesKeys: [...numbering.catalogue.keys(), ...[...rendersOnly].sort()],
  };
}

function kinOf(key: string, sources: Sources): Kin[] {
  const kin = new Map<string, Kin>();
  for (const [a, b, weight] of sources.atlas.data?.edges ?? []) {
    const [from, to] = seriesOf(a) === key ? [a, b] : [b, a];
    const other = seriesOf(to);
    // The Atlas splits a series by folder, so some of its edges stay inside ours.
    if (seriesOf(from) !== key || other === key) continue;
    const known = kin.get(other);
    const links = (known?.links ?? 0) + 1;
    if (known && known.weight >= weight) known.links = links;
    else kin.set(other, { id: seriesId(other), key: other, weight, links, via: [from, to] });
  }
  return [...kin.values()].sort(
    (a, b) => b.weight - a.weight || b.links - a.links || (a.key < b.key ? -1 : 1),
  );
}

function colorSystemsOf(key: string, sources: Sources): SeriesSummary['colorSystems'] {
  const atlas = sources.atlas.data;
  const counts = new Map<string, number>();
  for (const node of atlas?.nodes ?? []) {
    if (seriesOf(node.id) !== key) continue;
    for (const system of node.colorSystems) counts.set(system, (counts.get(system) ?? 0) + 1);
  }
  const names = new Map(atlas?.colorSystems.map((c) => [c.key, c.name]));
  return [...counts]
    .map(([system, count]) => ({ key: system, name: names.get(system) ?? system, count }))
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1));
}

/** Everything known about one series, by route id or key; null when there is no such series. */
export function seriesSummary(work: Work, id: string): SeriesSummary | null {
  const key = seriesKey(id);
  if (!work.seriesKeys.includes(key)) return null;
  const { sources, numbering } = work;
  const catalogue = numbering.catalogue.get(key) ?? null;
  const renders = work.renders.filter((r) => r.series === key);
  return {
    id: seriesId(key),
    key,
    catalogue,
    label: catalogue === null ? null : catalogueLabel(catalogue),
    plates: numbering.plates.filter((p) => p.series === key),
    renders,
    keepers: renders.filter((r) => r.kept).length,
    kin: kinOf(key, sources),
    threads: (sources.atlas.data?.threads ?? []).filter((t) =>
      t.members.some((m) => seriesOf(m) === key),
    ),
    colorSystems: colorSystemsOf(key, sources),
    posts: work.posts.filter((p) => p.series === key),
  };
}
