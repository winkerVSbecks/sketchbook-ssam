import { angleAt } from './tracks-system';
import type { Pattern, Point, Segment, Tile, Track } from './tracks-system';

/**
 * Settles the lanes of a pattern into even curves, for drawing. Pure geometry, no canvas.
 *
 * In the pattern one tile makes the whole step of a spiral, so its arcs are quarter ellipses: tight
 * at one end, nearly flat at the other. Rounding each spiral by itself pushes its neighbours out of
 * shape, because they touch. So all the lanes are relaxed together. Their edges become a net of
 * points that lanes side by side share, and the points move until
 *
 * - every edge turns as evenly along each of its quarters as it can, and
 * - every lane is as close to one lane wide as it can be.
 *
 * Nothing is cut or joined, so what meets what stays as it was, and lanes still touch exactly.
 */

const QUARTER = Math.PI / 2;
/** Points along each quarter of an edge. */
const STEPS = 12;
const ROUNDS = 8;
/** How much an even bend counts against an even width. */
const BEND = 6;
const ALONG = 0.05;
const STAY = 0.002;

/** The layers round one corner within a quarter turn, as rows of points: one row per edge. */
type Quarter = { centre: Point; turn: number; stepX: number; stepY: number; rows: number[][] };

/** One wish: a weighted sum of points should equal a vector, which is worked out afresh each round. */
type Wish = {
  points: number[];
  shares: number[];
  weight: number;
  aim: (at: Float64Array[]) => Point;
};

export type Shape = {
  /** A point of a lane `along` a segment, `off` lanes to the left of its middle. */
  place: (segment: Segment, along: number, off: number) => Point;
  /** The outline of the hole that the layers leave in a tile. */
  holeOf: (tile: Tile) => Point[];
};

const spot = ([x, y]: Point) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
const quarterKey = ([x, y]: Point, turn: number) => `${spot([x, y])},${((turn % 4) + 4) % 4}`;
const radiiOf = (segment: Segment) =>
  segment.kind === 'arc' ? [segment.r, segment.r] : [segment.rx, segment.ry];

/** Every quarter turn of layers in the pattern, found from the lanes that run through it. */
function makeNet(tracks: Track[]) {
  const layers = new Map<string, { centre: Point; turn: number; stepX: number; stepY: number; count: number }>();
  tracks.forEach(({ legs }) =>
    legs.forEach(({ segment }) => {
      const [rx, ry] = radiiOf(segment);
      const inner = Math.min(rx, ry);
      const from = angleAt(segment, 0);
      const to = angleAt(segment, segment.length);
      const first = Math.round(Math.min(from, to) / QUARTER);
      const last = Math.round(Math.max(from, to) / QUARTER);
      for (let turn = first; turn < last; turn++) {
        const name = quarterKey(segment.centre, turn);
        const count = Math.max(Math.round(inner + 0.5), layers.get(name)?.count ?? 0);
        layers.set(name, { centre: segment.centre, turn, stepX: rx - inner, stepY: ry - inner, count });
      }
    })
  );

  const points: Point[] = [];
  const known = new Map<string, number>();
  const pointAt = (point: Point) => {
    const name = spot(point);
    if (!known.has(name)) {
      known.set(name, points.length);
      points.push(point);
    }
    return known.get(name)!;
  };
  const quarters = new Map<string, Quarter>();
  layers.forEach(({ centre, turn, stepX, stepY, count }, name) => {
    const rows = Array.from({ length: count + 1 }, (_, i) =>
      Array.from({ length: STEPS + 1 }, (_, j) => {
        const angle = (turn + j / STEPS) * QUARTER;
        return pointAt([
          centre[0] + (i + stepX) * Math.cos(angle),
          centre[1] + (i + stepY) * Math.sin(angle),
        ]);
      })
    );
    quarters.set(name, { centre, turn, stepX, stepY, rows });
  });
  return { points, quarters };
}

const cross = ([ax, ay]: Point, [bx, by]: Point) => ax * by - ay * bx;

/** What the net wants: even bends, even widths, and not to drift. */
function makeWishes(points: Point[], quarters: Iterable<Quarter>): Wish[] {
  const wishes: Wish[] = [];
  const from = (a: number, b: number): Point => [
    points[b][0] - points[a][0],
    points[b][1] - points[a][1],
  ];
  const unit = (at: Float64Array[], a: number, b: number): Point => {
    const [dx, dy] = [at[0][b] - at[0][a], at[1][b] - at[1][a]];
    const d = Math.hypot(dx, dy) || 1;
    return [dx / d, dy / d];
  };
  /** At `b`, the edge a-b-c should turn by `turn`, to the left if positive. */
  const bend = (a: number, b: number, c: number, before: number, after: number, turn: number) => {
    const aim = (at: Float64Array[]): Point => {
      const [hx, hy] = unit(at, a, c);
      return [-hy * turn, hx * turn];
    };
    const shares = [1 / before, -1 / before - 1 / after, 1 / after];
    wishes.push({ points: [a, b, c], shares, weight: (2 * BEND) / (before + after), aim });
  };

  /** Edges that arrive at the side of a quarter, to be joined to the one that carries on. */
  type End = { at: number; last: number; gap: number; centre: Point; joined: boolean };
  const ends = new Map<number, End[]>();

  for (const { centre, stepX, stepY, rows } of quarters) {
    const stepped = stepX + stepY > 0;
    rows.forEach((row, i) => {
      // The innermost edge is a single point, or the straight cap of a spiral's eye.
      if (i === 0) {
        if (stepped) for (let j = 1; j < STEPS; j++) bend(row[j - 1], row[j], row[j + 1], 1 / STEPS, 1 / STEPS, 0);
        return;
      }
      const length = row.slice(1).reduce((sum, p, j) => sum + Math.hypot(...from(row[j], p)), 0);
      const gap = length / STEPS;
      for (let j = 1; j < STEPS; j++) {
        bend(row[j - 1], row[j], row[j + 1], gap, gap, QUARTER / STEPS);
      }
      for (let j = 0; j < STEPS; j++) {
        const [a, b] = [row[j], row[j + 1]];
        const aim = (at: Float64Array[]): Point => {
          const [hx, hy] = unit(at, a, b);
          return [hx * gap, hy * gap];
        };
        wishes.push({ points: [a, b], shares: [-1, 1], weight: ALONG / gap, aim });
      }
      for (const [at, last] of [[row[0], row[1]], [row[STEPS], row[STEPS - 1]]]) {
        ends.set(at, [...(ends.get(at) ?? []), { at, last, gap, centre, joined: false }]);
      }
      const below = rows[i - 1];
      for (let j = 0; j <= STEPS; j++) {
        if (i === 1 && stepped && j > 0 && j < STEPS) continue;
        const [a, b] = [Math.max(0, j - 1), Math.min(STEPS, j + 1)];
        const aim = (at: Float64Array[]): Point => {
          const [hx, hy] = unit(at, row[a], row[b]);
          // Rows turn to the left, so outwards is to the right.
          return [hy, -hx];
        };
        wishes.push({ points: [below[j], row[j]], shares: [-1, 1], weight: gap, aim });
      }
    });
  }

  ends.forEach((list) => {
    for (const sameCentre of [true, false]) {
      list.forEach((a) => {
        if (a.joined) return;
        const b = list.find((other) => {
          if (other === a || other.joined) return false;
          if (sameCentre && spot(other.centre) !== spot(a.centre)) return false;
          const [p, q] = [from(a.at, a.last), from(other.at, other.last)];
          return (p[0] * q[0] + p[1] * q[1]) / (Math.hypot(...p) * Math.hypot(...q)) < -0.5;
        });
        if (!b) return;
        a.joined = b.joined = true;
        const heading = from(a.last, b.last);
        // Each edge turns towards its own centre, and the joint takes half a step of both.
        const half = ({ at, centre }: End) => {
          const inwards: Point = [centre[0] - points[at][0], centre[1] - points[at][1]];
          return (Math.sign(cross(heading, inwards)) * QUARTER) / STEPS / 2;
        };
        bend(a.last, a.at, b.last, a.gap, b.gap, half(a) + half(b));
      });
    }
  });

  points.forEach((point, i) =>
    wishes.push({ points: [i], shares: [1], weight: STAY, aim: () => point })
  );
  return wishes;
}

/** Least squares: alternates between aiming the wishes and moving the points to meet them. */
function settle(points: Point[], wishes: Wish[]): Float64Array[] {
  const size = points.length;
  const at = [0, 1].map((axis) => Float64Array.from(points, (point) => point[axis]));
  // All the wishes in flat lists, three places each, because this loop runs a great many times.
  const list = new Int32Array(wishes.length * 3);
  const shares = new Float64Array(wishes.length * 3);
  const scale = new Float64Array(size);
  wishes.forEach((wish, i) =>
    wish.points.forEach((p, k) => {
      list[i * 3 + k] = p;
      shares[i * 3 + k] = wish.shares[k] * Math.sqrt(wish.weight);
      scale[p] += shares[i * 3 + k] ** 2;
    })
  );
  /** Adds to `into` how far each point is pulled by what the wishes still miss. */
  const pull = (x: Float64Array, sign: number, aims: Float64Array | null, into: Float64Array) => {
    into.fill(0);
    for (let i = 0, k = 0; k < list.length; i++, k += 3) {
      const [a, b, c] = [list[k], list[k + 1], list[k + 2]];
      const [p, q, r] = [shares[k], shares[k + 1], shares[k + 2]];
      const miss = (aims ? aims[i] : 0) + sign * (p * x[a] + q * x[b] + r * x[c]);
      into[a] += p * miss;
      into[b] += q * miss;
      into[c] += r * miss;
    }
  };

  const rest = new Float64Array(size);
  const push = new Float64Array(size);
  const way = new Float64Array(size);
  for (let round = 0; round < ROUNDS; round++) {
    const aims = [0, 1].map(() => new Float64Array(wishes.length));
    wishes.forEach(({ aim, weight }, i) => {
      aim(at).forEach((value, axis) => (aims[axis][i] = value * Math.sqrt(weight)));
    });
    for (const axis of [0, 1]) {
      const x = at[axis];
      // Conjugate gradients, started from where the points are.
      pull(x, -1, aims[axis], rest);
      let power = 0;
      for (let i = 0; i < size; i++) {
        way[i] = rest[i] / scale[i];
        power += rest[i] * way[i];
      }
      for (let n = 0; n < 150 && power > 1e-8 * size; n++) {
        pull(way, 1, null, push);
        let work = 0;
        for (let i = 0; i < size; i++) work += way[i] * push[i];
        const far = power / work;
        let next = 0;
        for (let i = 0; i < size; i++) {
          x[i] += far * way[i];
          rest[i] -= far * push[i];
          next += rest[i] ** 2 / scale[i];
        }
        for (let i = 0; i < size; i++) way[i] = rest[i] / scale[i] + (next / power) * way[i];
        power = next;
      }
    }
  }
  return at;
}

export function relax({ tracks }: Pick<Pattern, 'tracks'>): Shape {
  const { points, quarters } = makeNet(tracks);
  const at = settle(points, makeWishes(points, quarters.values()));
  // The eye's cap is where a lane ends square, so it has to be exactly straight.
  quarters.forEach(({ stepX, stepY, rows: [cap] }) => {
    if (stepX + stepY === 0) return;
    const [a, b] = [cap[0], cap[STEPS]];
    for (let j = 1; j < STEPS; j++) {
      const t = stepX ? 1 - Math.cos((j / STEPS) * QUARTER) : Math.sin((j / STEPS) * QUARTER);
      for (const axis of at) axis[cap[j]] = axis[a] + (axis[b] - axis[a]) * t;
    }
  });

  // How far each point has moved. Between the points the move is blended, and the curve it is added
  // to is the exact one, so edges stay smooth at any size.
  const moved = at.map((axis, k) => axis.map((value, i) => value - points[i][k]));
  const settled = ({ centre, turn, stepX, stepY, rows }: Quarter, layer: number, t: number): Point => {
    const i = Math.min(rows.length - 2, Math.max(0, Math.floor(layer)));
    const j = Math.min(STEPS - 1, Math.max(0, Math.floor(t * STEPS)));
    const [down, along] = [layer - i, t * STEPS - j];
    const mix = (axis: Float64Array) =>
      (axis[rows[i][j]] * (1 - along) + axis[rows[i][j + 1]] * along) * (1 - down) +
      (axis[rows[i + 1][j]] * (1 - along) + axis[rows[i + 1][j + 1]] * along) * down;
    const angle = (turn + t) * QUARTER;
    return [
      centre[0] + (layer + stepX) * Math.cos(angle) + mix(moved[0]),
      centre[1] + (layer + stepY) * Math.sin(angle) + mix(moved[1]),
    ];
  };

  return {
    place(segment, along, off) {
      const angle = angleAt(segment, along) / QUARTER;
      const ends = [0, segment.length].map((d) => Math.round(angleAt(segment, d) / QUARTER));
      const turn = Math.min(Math.max(...ends) - 1, Math.max(Math.min(...ends), Math.floor(angle)));
      const quarter = quarters.get(quarterKey(segment.centre, turn))!;
      // Left of the way a segment runs is inwards when its angle grows.
      return settled(quarter, Math.min(...radiiOf(segment)) - segment.turn * off, angle - turn);
    },
    holeOf({ x, y, size }) {
      const corners: Point[] = [[x, y], [x + size, y], [x + size, y + size], [x, y + size]];
      return corners.flatMap((corner, k) => {
        const quarter = quarters.get(quarterKey(corner, k))!;
        return Array.from({ length: 49 }, (_, i) => settled(quarter, quarter.rows.length - 1, 1 - i / 48));
      });
    },
  };
}
