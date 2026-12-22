/** Narrowing `output/` to candidates, and checking the batch Claude picks from them. */
import {
  groupId,
  type PostMarks,
  type PostPick,
  type Session,
} from '../../archive-app/src/review/posts.ts';

const isVideo = (name: string): boolean => /\.(mp4|mov)$/i.test(name);

/** The last export and last video of each session, thinned evenly over time to `count`. */
export function pickCandidates(sessions: Session[], names: string[], count: number): string[] {
  const usable = new Set(names);
  const all = sessions.flatMap((session) => {
    const left = session.names.filter((name) => usable.has(name));
    const keep = new Set([left.at(-1), left.filter(isVideo).at(-1)]);
    return left.filter((name) => keep.has(name));
  });
  if (all.length <= count) return all;
  return Array.from({ length: count }, (_, i) => all[Math.floor((i * all.length) / count)]);
}

export type BatchItem = { name: string; alt: string };

/** Everything wrong with a proposed batch; empty when it can be saved. */
export function checkBatch(items: unknown, output: string[], usable: Set<string>): string[] {
  if (!Array.isArray(items) || !items.length) return ['expected a non-empty list of { name, alt }'];
  const known = new Set(output);
  const seen = new Set<string>();
  return items.flatMap((item: Partial<BatchItem> | null) => {
    const name = item?.name;
    if (typeof name !== 'string') return ['a pick has no name'];
    if (seen.has(name)) return [`${name}: picked twice`];
    seen.add(name);
    if (!known.has(name)) return [`${name}: not in output/`];
    if (!usable.has(name)) return [`${name}: already posted, marked or rejected`];
    if (typeof item?.alt !== 'string' || !item.alt.trim()) return [`${name}: no alt text`];
    return [];
  });
}

/** Picks still waiting for an answer. */
export function unmarked(picks: PostPick[], marks: PostMarks): string[] {
  const rejected = new Set(marks.rejected.map(groupId));
  return picks
    .filter((p) => !Object.hasOwn(marks.marks, p.name) && !rejected.has(groupId(p.group)))
    .map((p) => p.name);
}
