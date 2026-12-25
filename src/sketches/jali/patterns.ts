/**
 * Screens for ./pointillist, as plain polygons in a box centred on the origin.
 *
 * `twelvefold` and `penrose` use the constructions of ./hankin and ./de-bruijn. They are repeated
 * here because importing a sketch runs it.
 *
 * Not a sketch: it exports no `sketch`, so the gallery and archive skip it.
 */
import { lerp } from 'canvas-sketch-util/math';
import type { Vec2 } from './screen';

export interface Pattern {
  /** Outlines, each drawn as a bar. */
  bars: Vec2[][];
  /** Polygons left as stone. */
  solids: Vec2[][];
  /** Bar thickness, in the units of the box. */
  thickness: number;
}

/** Dodecagon centres are this many edges apart in the 4.6.12 tiling. */
const PITCH = 3 + Math.sqrt(3);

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

/** Hankin stars on dodecagons, hexagons and squares. */
function twelvefold(w: number, h: number): Pattern {
  const edge = w / 2 / PITCH;
  const angle = (64 * Math.PI) / 180;
  const bars = tiling([0, 0], edge, w, h).map((tile) => starIn(tile, angle));
  return { bars, solids: [], thickness: edge * 0.21 };
}

/** Star and cross: eight-pointed stars touching at their tips leave crosses between them. */
function starAndCross(w: number, h: number): Pattern {
  const pitch = w / 3;
  const outer = pitch / 2;
  // Two overlapping squares cross at this radius.
  const inner = (outer * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8);
  const star = (cx: number, cy: number, scale: number) =>
    Array.from({ length: 16 }, (_, i) =>
      step([cx, cy], (i / 16) * Math.PI * 2, (i % 2 ? inner : outer) * scale),
    );
  const rows = Math.ceil(h / 2 / pitch) + 1;
  const bars: Vec2[][] = [];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -2; col <= 2; col++) bars.push(star(col * pitch, row * pitch, 1));
  }
  return { bars, solids: [], thickness: pitch * 0.075 };
}

/** De Bruijn's multigrid with every shift equal: a Penrose tiling around a perfect star. */
function penrose(w: number, h: number): Pattern {
  const edge = w * 0.125;
  const families = 5;
  const shift = 1 / families;
  const directions = Array.from({ length: families }, (_, j) =>
    step([0, 0], (j / families) * Math.PI * 2 - Math.PI / 2, 1),
  );
  const radius = Math.hypot(w, h) / 2 / edge + 2;
  const reach = Math.ceil(radius / (families / 2)) + 2;
  const bars: Vec2[][] = [];
  const solids: Vec2[][] = [];

  const rhombus = (j: number, kj: number, l: number, kl: number) => {
    const [ax, ay] = directions[j];
    const [bx, by] = directions[l];
    const det = ax * by - ay * bx;
    const [a, b] = [kj - shift, kl - shift];
    const [px, py] = [(a * by - b * ay) / det, (ax * b - bx * a) / det];
    const index = directions.map(([dx, dy]) => Math.ceil(px * dx + py * dy + shift));
    const corner = (stepJ: number, stepL: number): Vec2 => {
      // Set by hand: the crossing lies on both lines, where rounding is unreliable.
      index[j] = kj + stepJ;
      index[l] = kl + stepL;
      return [
        directions.reduce((sum, [dx], i) => sum + index[i] * dx, 0) * edge,
        directions.reduce((sum, [, dy], i) => sum + index[i] * dy, 0) * edge,
      ];
    };
    const points = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    if (Math.hypot(...points[0]) > radius * edge) return;
    bars.push(points);
    // Neighbouring directions make wide rhombi, the others narrow ones.
    if (l - j !== 1 && l - j !== 4) solids.push(points);
  };

  for (let j = 0; j < families; j++) {
    for (let l = j + 1; l < families; l++) {
      for (let kj = -reach; kj <= reach; kj++) {
        for (let kl = -reach; kl <= reach; kl++) rhombus(j, kj, l, kl);
      }
    }
  }
  return { bars, solids, thickness: edge * 0.16 };
}

/** Rows of pointed drops, each hanging between two of the row above, with a smaller one inside. */
function ogee(w: number, h: number): Pattern {
  const pitch = w / 4;
  const tall = pitch * 1.5;
  const drop = (cx: number, cy: number, scale: number): Vec2[] => {
    // Half a cosine swells each side out from the tip to the waist.
    const side = Array.from({ length: 25 }, (_, i): Vec2 => {
      const t = i / 24;
      const x = ((1 - Math.cos(t * Math.PI * 2)) / 4) * pitch * scale;
      return [x, lerp(-tall / 2, tall / 2, t) * scale];
    });
    return [...side, ...side.map(([x, y]): Vec2 => [-x, y]).reverse()].map(
      ([x, y]): Vec2 => [cx + x, cy + y],
    );
  };
  const rows = Math.ceil(h / tall) + 1;
  const bars: Vec2[][] = [];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -3; col <= 3; col++) {
      const [x, y] = [(col + (row % 2 ? 0.5 : 0)) * pitch, (row * tall) / 2];
      bars.push(drop(x, y, 1), drop(x, y, 0.45));
    }
  }
  return { bars, solids: [], thickness: pitch * 0.11 };
}

/**
 * Hexagons and six-pointed stars, the screen of many Mughal tombs and palaces. Hankin's rays on a
 * honeycomb: at 60° they run on into the next cell, so the screen is all straight lines.
 */
function sixfold(w: number, h: number): Pattern {
  const pitch = w / 4;
  const edge = pitch / Math.sqrt(3);
  const rows = Math.ceil(h / 2 / (edge * 1.5)) + 1;
  const bars: Vec2[][] = [];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -3; col <= 3; col++) {
      const at: Vec2 = [(col + (row % 2 ? 0.5 : 0)) * pitch, row * edge * 1.5];
      bars.push(starIn(polygon(at, 6, edge, Math.PI / 6), Math.PI / 3));
    }
  }
  return { bars, solids: [], thickness: pitch * 0.12 };
}

export const patterns = { sixfold, twelvefold, starAndCross, penrose, ogee };
