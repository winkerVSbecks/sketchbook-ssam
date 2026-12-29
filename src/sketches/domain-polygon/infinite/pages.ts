import Random from 'canvas-sketch-util/random';
import { generateDomainSystem, isIsland } from '../domain-polygon-system';
import type { Domain } from '../types';

/** One domain of a page, and what the page's polygon leaves in it. */
export interface Item {
  id: string;
  /** A window, or open space where the polygon only shows as vertices and lines (an island). */
  kind: 'window' | 'vertex';
  x: number;
  y: number;
  w: number;
  h: number;
  /** The part of it that the polygon can show in: left, top, right, bottom. */
  room: [number, number, number, number];
  /** In page pixels, like the rest. */
  piece: Point[] | null;
  /** Counts the solid pieces, so that neighbours never share a colour. */
  tint: number;
}

interface Page {
  items: Item[];
  /** All of it, before the domains cut it up. Convex. */
  polygon: Point[];
}

export interface PageOptions {
  seed: number;
  width: number;
  height: number;
  /** Share of the page left empty on each side: across, and down. */
  margin: [number, number];
  gap: number;
  inset: number;
  toolbar: number;
  /** Come back to the first page after this many. Left out, the pages never end. */
  loop?: number;
}

/** The resolutions `window/config` picks from, up to 4 by 4. */
const RESOLUTIONS: [number, number][] = [
  [4, 4],
  [3, 3],
  [2, 2],
];

/**
 * An endless run of pages. Each is its own composition, filled as `window/sketch` fills its canvas:
 * the same domain system and options, on a grid of 4 by 4 at most. A page depends only on the seed
 * and its number, so scrolling back finds the same one.
 */
export function createPages(options: PageOptions) {
  const { seed, width, height, margin, gap, inset, toolbar, loop } = options;
  const pages: Page[] = [];

  function fill(index: number): Page {
    const grid = {
      w: width * (1 - margin[0] * 2),
      h: height * (1 - margin[1] * 2),
      x: width * margin[0],
      y: height * margin[1],
    };
    let domains: Domain[] = [];
    let polygon: Point[] = [];
    let parts: ReturnType<typeof generateDomainSystem>['polygonParts'] = [];
    // The system gives up now and then and returns nothing. That page is dealt again.
    // A loop has few pages, so it also passes over those where the polygon misses every window.
    const poor = () =>
      !domains.length || (loop && !parts.some((part) => !part.island && part.area.length > 2));
    for (let attempt = 0; attempt < 30 && poor(); attempt++) {
      Random.setSeed(`${seed}/${index}/${attempt}`);
      ({ domains, polygon, polygonParts: parts } = generateDomainSystem(
        Random.pick(RESOLUTIONS),
        gap,
        width,
        height,
        {
          inset: [toolbar + inset, inset, inset, inset],
          doCombineSmallRegions: true,
          doCombineNarrowRegions: true,
          doReduceNarrowRegions: true,
        },
        grid,
      ));
    }
    let tint = index * 5;
    const items = domains.map((d): Item => {
      const area = parts.find((part) => part.domain === d)?.area ?? [];
      const piece = area.length > 2 ? area : null;
      const kind = isIsland(d) ? 'vertex' : 'window';
      return {
        id: `${index}/${d.id}`,
        kind,
        x: d.x,
        y: d.y,
        w: d.width,
        h: d.height,
        room:
          kind === 'vertex'
            ? [d.x, d.y, d.x + d.width, d.y + d.height]
            : [d.x + inset, d.y + toolbar + inset, d.x + d.width - inset, d.y + d.height - inset],
        piece,
        tint: piece && kind === 'window' ? tint++ : 0,
      };
    });
    return { items, polygon };
  }

  /** Which page stands at `index`: in a loop they come round again. */
  const own = (index: number): number => (loop ? index % loop : index);
  const at = (index: number): Page => (pages[own(index)] ??= fill(own(index)));
  const page = (index: number): Item[] => at(index).items;
  const polygon = (index: number): Point[] => at(index).polygon;
  return { height, own, page, polygon };
}

export type Pages = ReturnType<typeof createPages>;
