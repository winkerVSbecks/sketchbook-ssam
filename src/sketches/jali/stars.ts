/**
 * Hankin stars on the 4.6.12 tiling, as plain polygons for ./pointillist.
 *
 * The same construction as ./hankin: two rays leave the midpoint of every tile edge and stop
 * where they meet the next edge's rays. It is repeated here because importing a sketch runs it.
 *
 * Not a sketch: it exports no `sketch`, so the gallery and archive skip it.
 */
import type { Vec2 } from './screen';

/** Dodecagon centres are this many edges apart in the 4.6.12 tiling. */
export const PITCH = 3 + Math.sqrt(3);

const step = ([x, y]: Vec2, angle: number, distance: number): Vec2 => [
  x + Math.cos(angle) * distance,
  y + Math.sin(angle) * distance,
];

const polygon = (centre: Vec2, sides: number, edge: number, turn: number): Vec2[] =>
  Array.from({ length: sides }, (_, i) =>
    step(centre, turn + (i / sides) * Math.PI * 2, edge / (2 * Math.sin(Math.PI / sides))),
  );

/** Dodecagons in offset rows, with a square between two and a hexagon between three. */
function tiling(centre: Vec2, edge: number, w: number, h: number): Vec2[][] {
  const pitch = PITCH * edge;
  const rowHeight = (pitch * Math.sqrt(3)) / 2;
  const rows = Math.ceil(h / 2 / rowHeight) + 1;
  const cols = Math.ceil(w / 2 / pitch) + 1;
  const tiles: Vec2[][] = [];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -cols; col <= cols; col++) {
      const at: Vec2 = [
        centre[0] + (col + (row % 2 ? 0.5 : 0)) * pitch,
        centre[1] + row * rowHeight,
      ];
      tiles.push(polygon(at, 12, edge, Math.PI / 12));
      // Each dodecagon brings three of its six squares and two of its six hexagons.
      for (const a of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
        tiles.push(polygon(step(at, a, pitch / 2), 4, edge, a + Math.PI / 4));
      }
      for (const a of [Math.PI / 6, Math.PI / 2]) {
        tiles.push(polygon(step(at, a, pitch / Math.sqrt(3)), 6, edge, 0));
      }
    }
  }
  return tiles;
}

/** Where the line through p at angle a crosses the line through q at angle b. */
function meet(p: Vec2, a: number, q: Vec2, b: number): Vec2 {
  const [ax, ay] = [Math.cos(a), Math.sin(a)];
  const [bx, by] = [Math.cos(b), Math.sin(b)];
  const det = ax * by - ay * bx;
  // The rays run straight at each other, as in the squares at 45°: they meet halfway.
  if (Math.abs(det) < 1e-6) return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const t = ((q[0] - p[0]) * by - (q[1] - p[1]) * bx) / det;
  return [p[0] + ax * t, p[1] + ay * t];
}

function starIn(tile: Vec2[], angle: number): Vec2[] {
  const edges = tile.map((a, i) => {
    const b = tile[(i + 1) % tile.length];
    const midpoint: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return { midpoint, along: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  });
  return edges.flatMap(({ midpoint, along }, i) => {
    const next = edges[(i + 1) % edges.length];
    return [
      midpoint,
      meet(midpoint, along + angle, next.midpoint, next.along + Math.PI - angle),
    ];
  });
}

/** Star outlines covering a w × h box around `centre`; `angle` between ray and edge, radians. */
export const stars = (centre: Vec2, edge: number, w: number, h: number, angle: number): Vec2[][] =>
  tiling(centre, edge, w, h).map((tile) => starIn(tile, angle));
