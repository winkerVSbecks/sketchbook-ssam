import type { Vec2 } from './field';

// Wind that can't pass through everything alike, as lines that never cross.
//
// The lines are contours of a stream function: a height map whose contours run along the flow, and
// lie closer together where it is faster. Contours of one surface can't meet, however hard the
// ground bends them. The surface is the smoothest one that still blows the given way at the edges,
// where "smooth" is up to the ground: each cell says how much the height resists changing along
// one direction and across it.
//   soft across           lines crowd in, following the cell's direction
//   1 and 1               open air
// A wall has one height all over, so that lines can only go round it.

/** How a cell steers the air: the way it runs, and the stiffness along and across that way. */
export type Ground = { angle: number; along: number; across: number };

/** The size of a square of numbers, `count` a side and `step` units apart, from `start`. */
export type Raster = { count: number; step: number; start: number };

type Matrix = {
  middle: Float64Array;
  east: Float64Array;
  south: Float64Array;
  southEast: Float64Array;
  southWest: Float64Array;
};

/** The energy of a surface over the ground, as weights between neighbouring points. */
function assemble(count: number, groundOf: (column: number, row: number) => Ground): Matrix {
  const zeros = () => new Float64Array(count * count);
  const [middle, east, south, southEast, southWest] = Array.from({ length: 5 }, zeros);
  for (let row = 0; row < count - 1; row++) {
    for (let column = 0; column < count - 1; column++) {
      const { angle, along, across } = groundOf(column, row);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const xx = along * cos * cos + across * sin * sin;
      const yy = along * sin * sin + across * cos * cos;
      const xy = (along - across) * cos * sin;
      const i = row * count + column;
      const j = i + count;
      // The four corners of a cell, with the height blended between them.
      const same = (xx + yy) / 3;
      middle[i] += same + xy / 2;
      middle[j + 1] += same + xy / 2;
      middle[i + 1] += same - xy / 2;
      middle[j] += same - xy / 2;
      const sideways = -xx / 3 + yy / 6;
      east[i] += sideways;
      east[j] += sideways;
      const down = xx / 6 - yy / 3;
      south[i] += down;
      south[i + 1] += down;
      southEast[i] += -(xx + yy) / 6 - xy / 2;
      southWest[i + 1] += -(xx + yy) / 6 + xy / 2;
    }
  }
  return { middle, east, south, southEast, southWest };
}

/** How hard each point is pulled by the points around it. */
function pull(count: number, matrix: Matrix, x: Float64Array, out: Float64Array) {
  const { middle, east, south, southEast, southWest } = matrix;
  for (let row = 1; row < count - 1; row++) {
    for (let i = row * count + 1; i < row * count + count - 1; i++) {
      out[i] =
        middle[i] * x[i] +
        east[i] * x[i + 1] +
        east[i - 1] * x[i - 1] +
        south[i] * x[i + count] +
        south[i - count] * x[i - count] +
        southEast[i] * x[i + count + 1] +
        southEast[i - count - 1] * x[i - count - 1] +
        southWest[i] * x[i + count - 1] +
        southWest[i - count + 1] * x[i - count + 1];
    }
  }
}

/** Changes `height` where it isn't `held`, until no change makes it smoother. */
function relax(
  count: number,
  matrix: Matrix,
  height: Float64Array,
  source: Float64Array,
  held: Uint8Array,
) {
  const { middle, east, south, southEast, southWest } = matrix;
  const size = count * count;
  const residual = new Float64Array(size);
  const ready = new Float64Array(size);
  const search = new Float64Array(size);
  const product = new Float64Array(size);

  /** One sweep down and one up, which spreads a change much further than a single step. */
  const OVER = 1.6;
  const sweep = () => {
    for (let row = 1; row < count - 1; row++) {
      for (let i = row * count + 1; i < row * count + count - 1; i++) {
        if (held[i]) continue;
        const before =
          east[i - 1] * ready[i - 1] +
          south[i - count] * ready[i - count] +
          southEast[i - count - 1] * ready[i - count - 1] +
          southWest[i - count + 1] * ready[i - count + 1];
        ready[i] = (OVER * (residual[i] - before)) / middle[i];
      }
    }
    for (let row = count - 2; row > 0; row--) {
      for (let i = row * count + count - 2; i > row * count; i--) {
        if (held[i]) continue;
        const after =
          east[i] * ready[i + 1] +
          south[i] * ready[i + count] +
          southEast[i] * ready[i + count + 1] +
          southWest[i] * ready[i + count - 1];
        ready[i] = (2 - OVER) * ready[i] - (OVER * after) / middle[i];
      }
    }
  };
  const dot = (a: Float64Array, b: Float64Array) => {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += a[i] * b[i];
    return sum;
  };

  pull(count, matrix, height, product);
  for (let i = 0; i < size; i++) residual[i] = held[i] ? 0 : source[i] - product[i];
  sweep();
  search.set(ready);
  let rho = dot(residual, ready);
  const enough = rho * 1e-9;
  for (let rounds = 0; rounds < 1500 && rho > enough && rho > 1e-12; rounds++) {
    pull(count, matrix, search, product);
    for (let i = 0; i < size; i++) if (held[i]) product[i] = 0;
    const stride = rho / dot(search, product);
    for (let i = 0; i < size; i++) {
      height[i] += stride * search[i];
      residual[i] -= stride * product[i];
    }
    sweep();
    const next = dot(residual, ready);
    for (let i = 0; i < size; i++) search[i] = ready[i] + (next / rho) * search[i];
    rho = next;
  }
}

export type Air = {
  /** The ground at a place. Open air everywhere, by default. */
  groundAt?: (at: Vec2) => Ground;
  /** Air turning on the spot at a place, anticlockwise on the canvas when it is more than 0. */
  spinAt?: (at: Vec2) => number;
  /** Whether a point is in a wall, by its index. */
  isWall?: (index: number) => boolean;
};

const OPEN: Ground = { angle: 0, along: 1, across: 1 };

/** What `relax` needs, with the points at the edges and in the walls held. */
function prepare({ count, step, start }: Raster, { groundAt, spinAt, isWall }: Air) {
  const at = (index: number) => start + (index + 0.5) * step;
  const matrix = assemble(count, (column, row) => groundAt?.([at(column), at(row)]) ?? OPEN);
  const [source, held] = [new Float64Array(count * count), new Uint8Array(count * count)];
  for (let i = 0; i < held.length; i++) {
    const [column, row] = [i % count, Math.floor(i / count)];
    const isEdge = Math.min(column, row) === 0 || Math.max(column, row) === count - 1;
    held[i] = isEdge || isWall?.(i) ? 1 : 0;
    if (!held[i] && spinAt) {
      source[i] = spinAt([start + column * step, start + row * step]) * step * step;
    }
  }
  return { matrix, source, held };
}

/**
 * The stream function of air that blows one way, at an angle, far from anything in its path. Its
 * height is 0 in the wall, so that lines on one side of it are above 0 and on the other below.
 */
export function solveStream(raster: Raster, angle: number, air: Air): Float64Array {
  const { count, step, start } = raster;
  const { matrix, source, held } = prepare(raster, air);
  const isWall = (i: number) => air.isWall?.(i) ?? false;
  const middle = start + ((count - 1) * step) / 2;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const height = new Float64Array(count * count);
  for (let i = 0; i < height.length; i++) {
    const [x, y] = [start + (i % count) * step, start + Math.floor(i / count) * step];
    height[i] = isWall(i) ? 0 : (y - middle) * cos - (x - middle) * sin;
  }
  relax(count, matrix, height, source, held);
  if (!air.isWall) return height;

  // The wall's height isn't known beforehand. It is where nothing pulls the wall up or down, so
  // that the air doesn't go round and round it. Raising the wall alone tells how that pull changes.
  const raised = Float64Array.from(height, (_, i) => (isWall(i) ? 1 : 0));
  relax(count, matrix, raised, new Float64Array(count * count), held);
  const pullOn = (surface: Float64Array) => {
    const pulls = new Float64Array(count * count);
    pull(count, matrix, surface, pulls);
    return pulls.reduce((sum, value, i) => (isWall(i) ? sum + value : sum), 0);
  };
  const lift = -pullOn(height) / pullOn(raised);
  return height.map((value, i) => value + lift * raised[i] - lift);
}

/** The stream function of air that only turns on the spot, held in by walls of height 0. */
export function solveEddies(raster: Raster, air: Air): Float64Array {
  const { matrix, source, held } = prepare(raster, air);
  const height = new Float64Array(raster.count ** 2);
  relax(raster.count, matrix, height, source, held);
  return height;
}

/** Where the height is `level`, as lines from edge to edge or closed loops. */
export function contour(
  height: ArrayLike<number>,
  { count, step, start }: Raster,
  level: number,
): Vec2[][] {
  // A line crosses the sides between points: `2 i` is the one to the east, `2 i + 1` to the south.
  const links = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      const known = links.get(from);
      if (known) known.push(to);
      else links.set(from, [to]);
    }
  };
  for (let row = 0; row < count - 1; row++) {
    for (let column = 0; column < count - 1; column++) {
      const i = row * count + column;
      const [a, b, c, d] = [height[i], height[i + 1], height[i + count + 1], height[i + count]];
      const [ha, hb, hc, hd] = [a > level, b > level, c > level, d > level];
      if (ha === hb && hb === hc && hc === hd) continue;
      const [top, right, bottom, left] = [i * 2, i * 2 + 3, (i + count) * 2, i * 2 + 1];
      const sides = [
        ha !== hb ? top : -1,
        hb !== hc ? right : -1,
        hc !== hd ? bottom : -1,
        hd !== ha ? left : -1,
      ].filter((side) => side >= 0);
      if (sides.length === 2) link(sides[0], sides[1]);
      else if ((a + b + c + d) / 4 > level === ha) {
        link(top, right);
        link(bottom, left);
      } else {
        link(top, left);
        link(bottom, right);
      }
    }
  }
  const place = (side: number): Vec2 => {
    const i = side >> 1;
    const other = side % 2 ? i + count : i + 1;
    const t = (level - height[i]) / (height[other] - height[i]);
    const [x, y] = [start + (i % count) * step, start + Math.floor(i / count) * step];
    return side % 2 ? [x, y + t * step] : [x + t * step, y];
  };
  const lines: Vec2[][] = [];
  const walk = (first: number) => {
    const line = [place(first)];
    let [last, side] = [-1, first];
    for (;;) {
      const next = (links.get(side) ?? []).find((other) => other !== last);
      links.delete(side);
      if (next === undefined) break;
      line.push(place(next));
      if (!links.has(next)) break;
      [last, side] = [side, next];
    }
    if (line.length > 2) lines.push(line);
  };
  // Lines that end at the edges first, so that only loops are left.
  for (const [side, others] of [...links]) if (others.length === 1 && links.has(side)) walk(side);
  for (const side of [...links.keys()]) if (links.has(side)) walk(side);
  return lines;
}
