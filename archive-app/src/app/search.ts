/**
 * What the search finds: places, series, sketches and days with renders, each with the address
 * that opens it. Pure TypeScript (no Node or DOM).
 */
import { catalogueLabel, numberWork, seriesId } from '../data/work.ts';
import type { AttributionFile } from '../review/attribution.ts';
import { buildTimeline, seriesKeyOf } from '../review/model.ts';
import type { SketchEntry } from '../types.ts';
import { seriesHref } from './router.ts';

export type Entry = {
  /** `place`, `S012`, `P0446` or `day` */
  code: string;
  title: string;
  meta: string;
  href: string;
  /** more words that find it, lower case */
  words: string;
  /** "2026-05-17", on a day alone */
  day?: string;
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Series first, then sketches, each newest first: the order that breaks a tie. */
export function workEntries(sketches: SketchEntry[], labels: AttributionFile['files']): Entry[] {
  const { plates, catalogue } = numberWork(sketches);
  const works = new Map<string, number>();
  for (const { series } of plates) works.set(series, (works.get(series) ?? 0) + 1);
  const renders = new Map<string, number>();
  for (const label of Object.values(labels)) {
    const key = seriesKeyOf(label);
    if (key) renders.set(key, (renders.get(key) ?? 0) + 1);
  }
  // A series can be known from its renders alone, with nothing archived.
  const rendersOnly = [...renders.keys()].filter((key) => !catalogue.has(key)).sort();
  const series = [...[...catalogue.keys()].reverse(), ...rendersOnly].map((key): Entry => {
    const number = catalogue.get(key);
    const held = [
      works.has(key) && count(works.get(key)!, 'sketch', 'sketches'),
      renders.has(key) && count(renders.get(key)!, 'render'),
    ];
    return {
      code: number === undefined ? 'series' : catalogueLabel(number),
      title: seriesId(key),
      meta: held.filter(Boolean).join(', '),
      href: seriesHref(seriesId(key)),
      words: 'series',
    };
  });
  const single = [...plates].reverse().map((p): Entry => {
    const created = p.created.slice(0, 10);
    return {
      code: p.label,
      title: seriesId(p.id),
      meta: created.replaceAll('-', '.'),
      href: `/works#${new URLSearchParams({ sel: p.id })}`,
      words: `sketch ${p.name.toLowerCase()} ${created}`,
    };
  });
  return [...series, ...single];
}

const MONTHS =
  'january february march april may june july august september october november december'.split(
    ' ',
  );

/** One entry per day in `output/`, newest first. It opens on the day's first render. */
export function dayEntries(names: string[]): Entry[] {
  return buildTimeline(names)
    .days.filter((day) => day.key !== 'undated')
    .reverse()
    .map((day): Entry => {
      const [year = '', month = '', date = ''] = day.key.split('.');
      const monthName = MONTHS[Number(month) - 1] ?? '';
      return {
        code: 'day',
        title: day.label,
        meta: count(day.items.length, 'render'),
        href: `/renders#${encodeURIComponent(day.items[0]!.name)}`,
        words: `renders ${year}-${month}-${date} ${monthName} ${Number(date)} ${monthName}`,
        day: `${year}-${month}-${date}`,
      };
    });
}

/**
 * The end of a day's `YYYY-MM-DD` that a typed date names, or null when it is not a date:
 * "2026.10.12", "2026-10-12", "2026/10/12", "Oct 12", "12 october 2026", "October 12, 2026".
 * Without a year it is every such day.
 */
function typedDay(query: string): string | null {
  const pad = (n: string) => n.padStart(2, '0');
  const stamp = query.match(/^(\d{4})([-./])(\d{1,2})\2(\d{1,2})$/);
  if (stamp) return `${stamp[1]}-${pad(stamp[3]!)}-${pad(stamp[4]!)}`;
  const said =
    query.match(/^(?<month>[a-z]{3,})\.? (?<date>\d{1,2})(?:,? (?<year>\d{4}))?$/) ??
    query.match(/^(?<date>\d{1,2}) (?<month>[a-z]{3,})\.?(?:,? (?<year>\d{4}))?$/);
  const { month = '', date = '', year = '' } = said?.groups ?? {};
  const at = MONTHS.findIndex((name) => month !== '' && name.startsWith(month));
  return at < 0 ? null : `${year}-${pad(String(at + 1))}-${pad(date)}`;
}

/** 0 is the best match; null is none. Every word of the query must be found somewhere. */
function rank(entry: Entry, query: string, terms: string[]): number | null {
  const title = entry.title.toLowerCase();
  const code = entry.code.toLowerCase();
  const all = `${title} ${code} ${entry.words}`;
  if (!terms.every((term) => all.includes(term))) return null;
  if (title === query || code === query) return 0;
  if (title.startsWith(query)) return 1;
  const parts = title.split(/[^\p{L}\p{N}]+/u);
  if (parts.includes(query)) return 2;
  if (terms.every((term) => parts.some((part) => part.startsWith(term)))) return 3;
  return terms.every((term) => title.includes(term)) ? 4 : 5;
}

/**
 * Best matches first; entries that match equally well keep the order they came in. A typed date
 * opens its day before anything made on it.
 */
export function findEntries(entries: Entry[], text: string): Entry[] {
  const query = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const day = typedDay(query);
  return entries
    .flatMap((entry) => {
      const named = day !== null && entry.day?.endsWith(day);
      const score = named ? -1 : rank(entry, query, terms);
      return score === null ? [] : [{ entry, score }];
    })
    .sort((a, b) => a.score - b.score)
    .map(({ entry }) => entry);
}
