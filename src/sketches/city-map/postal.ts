import type { Vec2 } from './packing';
import city from './postal.json';

// Toronto's postal areas, the first three characters of a postal code, laid out on a canvas.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py,
// which also explains how the areas were worked out; their edges are approximate.

/** Areas with fewer streets than this are single towers or parks. */
const FEWEST_STREETS = 80;

export type Street = { rank: number; points: Vec2[] };

const areas = city.areas as Record<string, { outline: number[][]; streets: number[][] }>;

/** Every area, and those with enough streets to be worth drawing. */
export const codes = Object.keys(areas);
export const busyCodes = codes.filter((code) => areas[code].streets.length >= FEWEST_STREETS);

const pairs = (flat: number[]): Vec2[] =>
  Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);

/** An area in the middle of a square canvas, as large as the space at the edges allows. */
export function layArea(code: string, size: number, edge: number) {
  const area = areas[code];
  const corners = area.outline.flatMap(pairs);
  const extent: Vec2 = [
    Math.max(...corners.map(([x]) => x)),
    Math.max(...corners.map(([, y]) => y)),
  ];
  const scale = (size - 2 * edge) / Math.max(...extent);
  const place = ([x, y]: Vec2): Vec2 => [
    size / 2 + (x - extent[0] / 2) * scale,
    size / 2 + (y - extent[1] / 2) * scale,
  ];
  return {
    /** Metres that one unit of the canvas covers. */
    metres: 1 / scale,
    outline: area.outline.map((ring) => pairs(ring).map(place)),
    /** Main roads first. */
    streets: area.streets
      .map(([rank, ...flat]): Street => ({ rank, points: pairs(flat).map(place) }))
      .sort((a, b) => a.rank - b.rank),
  };
}

/** Distance from a point to the nearest part of a line. */
function distanceTo([x, y]: Vec2, points: Vec2[]): number {
  const parts = points.slice(1).map(([bx, by], i) => {
    const [ax, ay] = points[i];
    const [dx, dy] = [bx - ax, by - ay];
    const t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
    const along = Math.min(1, Math.max(0, t));
    return Math.hypot(ax + dx * along - x, ay + dy * along - y);
  });
  return Math.min(...parts);
}

/** Ends of local streets that come no nearer than `reach` to another street or the area's edge. */
export function deadEnds(streets: Street[], outline: Vec2[][], reach: number): Vec2[] {
  const edges = outline.map((ring) => [...ring, ring[0]]);
  return streets
    .filter(({ rank }) => rank === 1)
    .flatMap((street) => {
      const others = streets.filter((other) => other !== street).map(({ points }) => points);
      const { points } = street;
      const [first, last] = [points[0], points[points.length - 1]];
      if (distanceTo(first, [last, last]) < 1) return [];
      return [first, last].filter((end) =>
        [...others, ...edges].every((line) => distanceTo(end, line) > reach),
      );
    });
}
