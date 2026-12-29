/**
 * The geometry of the Sri Yantra as a mechanism, and the machine that calibrates it.
 *
 * Nine isosceles triangles hang on nine level lines, numbered 1 to 9 from the top.
 * Triangles 1 to 5 point down and 6 to 9 point up. Each point rests on another
 * triangle's line, or on the circle for the two big ones.
 *
 * The opening position is the ruler recipe from Lakshmidhara's commentary on the
 * Saundaryalahari: divide the diameter into 48, put lines at 6, 12, 17, 20, 23, 27,
 * 30, 36 and 42, and trim their ends. It is known to leave crossings that miss.
 * Closing them all leaves four numbers free (Huet, "Sri Yantra Geometry", 2002), so
 * every start settles into a different, equally exact yantra.
 *
 * y runs up and the circle has radius 1.
 */

export type Point = [number, number];

/** A triangle: height of its line, height of its point, half the line's width, and how far it is knocked. */
export interface Part {
  base: number;
  tip: number;
  half: number;
  shift: number;
  tilt: number;
}

/** a·x + b·y + c, positive on the inside. */
export type Edge = [number, number, number];

const RECIPE_LINES = [6, 12, 17, 20, 23, 27, 30, 36, 42];
/** 48ths of its own length cut from each end of a line. The two that reach the circle keep theirs. */
const RECIPE_TRIM = [3, 4, 0, 16, 18, 16, 0, 4, 3];

/** The line each triangle's point rests on; 0 is the circle. */
const RESTS_ON = [6, 9, 0, 8, 7, 2, 0, 1, 3];

/** Where three lines have to meet: on line `at`, the sides of the two triangles `of`. */
const TRIPLES: { at: number; of: [number, number] }[] = [
  { at: 2, of: [1, 7] },
  { at: 3, of: [1, 8] },
  { at: 3, of: [2, 7] },
  { at: 4, of: [1, 6] },
  { at: 5, of: [1, 9] },
  { at: 5, of: [4, 6] },
  { at: 6, of: [4, 9] },
  { at: 7, of: [2, 9] },
  { at: 7, of: [3, 8] },
];

/** Where the end of one triangle's line has to touch the side of another. */
const CORNERS: { of: number; on: number }[] = [
  { of: 4, on: 8 },
  { of: 5, on: 6 },
  { of: 6, on: 2 },
];

export type Line = { part: number; side: 'base' | 'left' | 'right' } | 'circle';

/** A place where lines have to meet, as something that can be looked at. */
export interface Joint {
  lines: [Line, Line, Line];
}

/** Something that has to come to zero, and the joint where it shows (-1 for none). */
interface Condition {
  error: (parts: Part[]) => number;
  joint: number;
}

const base = (part: number): Line => ({ part, side: 'base' });

function bothSides(make: (side: 'left' | 'right') => Joint): Joint[] {
  return [make('right'), make('left')];
}

/** Every joint, mirrored pairs together (right one first), then the two on the axis. */
export const JOINTS: Joint[] = [
  ...TRIPLES.flatMap(({ at, of: [i, j] }) =>
    bothSides((side) => ({ lines: [base(at), { part: i, side }, { part: j, side }] })),
  ),
  // the end of line 5 meets the crossing already listed, so it needs no joint of its own
  ...CORNERS.filter((c) => c.of !== 5).flatMap(({ of, on }) =>
    bothSides((side) => ({ lines: [base(of), { part: of, side }, { part: on, side }] })),
  ),
  ...[3, 7].flatMap((part) =>
    bothSides((side) => ({ lines: [base(part), { part, side }, 'circle'] })),
  ),
  ...[7, 3].map(
    (part): Joint => ({ lines: [{ part, side: 'left' }, { part, side: 'right' }, 'circle'] }),
  ),
];

const sideAt = (p: Part, y: number) => (p.half * (y - p.tip)) / (p.base - p.tip);
const FREE = ['base', 'tip', 'half'] as const;

function meetings(): Condition[] {
  const get = (parts: Part[], n: number) => parts[n - 1];
  const list: Condition[] = [];
  TRIPLES.forEach(({ at, of: [i, j] }, n) => {
    list.push({
      joint: n * 2,
      error: (ps) => {
        const y = get(ps, at).base;
        return sideAt(get(ps, i), y) - sideAt(get(ps, j), y);
      },
    });
  });
  CORNERS.forEach(({ of, on }) => {
    const joint = of === 5 ? 5 : TRIPLES.length + (of === 4 ? 0 : 1);
    list.push({
      joint: joint * 2,
      error: (ps) => get(ps, of).half - sideAt(get(ps, on), get(ps, of).base),
    });
  });
  [3, 7].forEach((n, k) => {
    const corner = (TRIPLES.length + 2 + k) * 2;
    list.push({
      joint: corner,
      error: (ps) => Math.hypot(get(ps, n).half, get(ps, n).base) - 1,
    });
    list.push({
      joint: JOINTS.length - 1 - k,
      error: (ps) => Math.abs(get(ps, n).tip) - 1,
    });
  });
  // points resting on lines sit on the axis; they have no joint to look at
  RESTS_ON.forEach((on, i) => {
    if (on > 0) {
      list.push({ joint: -1, error: (ps) => ps[i].tip - get(ps, on).base });
    }
  });
  return list;
}
const MEETINGS = meetings();

export function recipe(): Part[] {
  const lines = RECIPE_LINES.map((n) => 1 - (2 * n) / 48);
  return lines.map((y, i) => ({
    base: y,
    tip: RESTS_ON[i] === 0 ? (i === 2 ? -1 : 1) : lines[RESTS_ON[i] - 1],
    half: Math.sqrt(1 - y * y) * (1 - (2 * RECIPE_TRIM[i]) / 48),
    shift: 0,
    tilt: 0,
  }));
}

/** The recipe with every part knocked out of true. `normal` returns a standard normal number. */
export function loosen(amount: number, normal: () => number): Part[] {
  return recipe().map((p) => ({
    base: p.base + normal() * amount,
    tip: p.tip + normal() * amount,
    half: p.half + normal() * amount,
    shift: normal() * amount * 1.6,
    tilt: normal() * amount * 1.6,
  }));
}

/** The largest amount by which any condition is missed. */
export function worstError(parts: Part[]): number {
  return Math.max(
    ...MEETINGS.map((m) => Math.abs(m.error(parts))),
    ...parts.map((p) => Math.max(Math.abs(p.shift), Math.abs(p.tilt))),
  );
}

/** One adjustment: the parts after it, which joint asked for it (-1 for none), and who moved. */
export interface Step {
  parts: Part[];
  joint: number;
  moved: number[];
  error: number;
}

/**
 * Calibrate: square each triangle up, then keep finding the crossing that misses
 * by most and close that one alone, with the smallest move that does it. Every fix
 * spoils its neighbours a little, so the errors are passed around and shrink ever
 * more slowly. Below `handover` the machine stops going one by one and closes all
 * of them together, which takes a few steps to reach the limit of the arithmetic.
 */
export function calibrate(start: Part[], handover = 0.004, maxSteps = 400): Step[] {
  let parts = start.map((p) => ({ ...p }));
  const steps: Step[] = [{ parts, joint: -1, moved: [], error: worstError(parts) }];

  const knocked = parts.map((_, i) => i);
  knocked.sort((a, b) => knock(start[b]) - knock(start[a]));
  for (const i of knocked) {
    parts = parts.map((p, k) => (k === i ? { ...p, shift: 0, tilt: 0 } : p));
    steps.push({ parts, joint: -1, moved: [i], error: worstError(parts) });
  }

  while (steps.length < maxSteps) {
    const worst = MEETINGS.reduce((a, b) =>
      Math.abs(b.error(parts)) > Math.abs(a.error(parts)) ? b : a,
    );
    if (Math.abs(worst.error(parts)) < handover) break;
    const before = parts;
    // one Newton step falls a little short on a curved condition, so take three
    for (let n = 0; n < 3; n++) parts = closeTogether([worst.error], parts);
    const moved = parts.flatMap((p, i) =>
      FREE.some((key) => Math.abs(p[key] - before[i][key]) > 1e-9) ? [i] : [],
    );
    steps.push({ parts, joint: worst.joint, moved, error: worstError(parts) });
  }

  const everyone = parts.map((_, i) => i);
  const errors = MEETINGS.map((m) => m.error);
  for (let n = 0; n < 8 && steps[steps.length - 1].error > 1e-13; n++) {
    parts = closeTogether(errors, parts);
    steps.push({ parts, joint: -1, moved: everyone, error: worstError(parts) });
  }
  return steps;
}

const knock = (p: Part) => Math.abs(p.shift) + Math.abs(p.tilt);

/** One Newton step on some conditions at once, by the shortest move that closes them. */
function closeTogether(errors: ((parts: Part[]) => number)[], parts: Part[]): Part[] {
  const h = 1e-6;
  const slopes = errors.map((error) =>
    parts.flatMap((p, i) =>
      FREE.map((key) => {
        const nudge = (d: number) =>
          error(parts.map((q, k) => (k === i ? { ...p, [key]: p[key] + d } : q)));
        return (nudge(h) - nudge(-h)) / (2 * h);
      }),
    ),
  );
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const pull = solveLinear(
    slopes.map((a) => slopes.map((b) => dot(a, b))),
    errors.map((error) => error(parts)),
  );
  return parts.map((p, i) => {
    const next = { ...p };
    FREE.forEach((key, j) => {
      next[key] -= pull.reduce((sum, v, k) => sum + v * slopes[k][i * FREE.length + j], 0);
    });
    return next;
  });
}

/** Gaussian elimination with partial pivoting. */
function solveLinear(matrix: number[][], right: number[]): number[] {
  const m = matrix.map((row, i) => [...row, right[i]]);
  const n = m.length;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = m[r][n];
    for (let k = r + 1; k < n; k++) sum -= m[r][k] * x[k];
    x[r] = sum / m[r][r];
  }
  return x;
}

/** Corners in the plane: the two ends of the line, left first, then the point. */
export function corners(p: Part): [Point, Point, Point] {
  const mid = (p.base + p.tip) / 2;
  const c = Math.cos(p.tilt);
  const s = Math.sin(p.tilt);
  const place = (x: number, y: number): Point => [
    x * c - (y - mid) * s + p.shift,
    x * s + (y - mid) * c + mid,
  ];
  return [place(-p.half, p.base), place(p.half, p.base), place(0, p.tip)];
}

/** Base, right and left edges of a triangle, scaled so their values are distances. */
export function edges(p: Part): [Edge, Edge, Edge] {
  const [l, r, t] = corners(p);
  return [through(l, r, t), through(r, t, l), through(t, l, r)];
}

function through(a: Point, b: Point, inside: Point): Edge {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let nx = -(b[1] - a[1]) / length;
  let ny = (b[0] - a[0]) / length;
  if (nx * (inside[0] - a[0]) + ny * (inside[1] - a[1]) < 0) [nx, ny] = [-nx, -ny];
  return [nx, ny, -(nx * a[0] + ny * a[1])];
}

const meet = (e: Edge, f: Edge): Point => {
  const d = e[0] * f[1] - e[1] * f[0];
  return [(e[1] * f[2] - f[1] * e[2]) / d, (e[2] * f[0] - f[2] * e[0]) / d];
};

/**
 * Where a joint is, and the size of its miss: the three lines cross in pairs, and
 * those three crossings are the corners of the gap between them.
 */
export function readJoint(all: Edge[][], joint: Joint): { at: Point; miss: number } {
  const [a, b] = joint.lines.map((l) => (l === 'circle' ? null : pickEdge(all, l)));
  const last = joint.lines[2];
  const first = meet(a!, b!);
  // close to, the circle is as good as straight
  const r = Math.hypot(...first);
  const c: Edge = last === 'circle' ? [-first[0] / r, -first[1] / r, 1] : pickEdge(all, last);
  const points = [first, meet(a!, c), meet(b!, c)];
  const at: Point = [
    (points[0][0] + points[1][0] + points[2][0]) / 3,
    (points[0][1] + points[1][1] + points[2][1]) / 3,
  ];
  return { at, miss: Math.max(...points.map((p) => Math.hypot(p[0] - at[0], p[1] - at[1]))) };
}

const NOWHERE: Edge = [0, 0, -1];

/**
 * The gap at every crossing of three straight lines, as the edges of the triangle
 * between them. A closed crossing gives a triangle with nothing in it.
 */
export function gaps(all: Edge[][]): [Edge, Edge, Edge][] {
  return JOINTS.filter((j) => !j.lines.includes('circle')).map((j) => {
    const { at, miss } = readJoint(all, j);
    // shut as far as the arithmetic can tell, so which way it faces is only rounding
    if (miss < 1e-13) return [NOWHERE, NOWHERE, NOWHERE];
    const facing = j.lines.map((l): Edge => {
      const [a, b, c] = pickEdge(all, l as Exclude<Line, 'circle'>);
      return a * at[0] + b * at[1] + c < 0 ? [-a, -b, -c] : [a, b, c];
    });
    return facing as [Edge, Edge, Edge];
  });
}

function pickEdge(all: Edge[][], line: Exclude<Line, 'circle'>): Edge {
  return all[line.part - 1][line.side === 'base' ? 0 : line.side === 'right' ? 1 : 2];
}

/** Which of the nine triangles cover a point, one bit each. */
export function coverAt(all: Edge[][], x: number, y: number): number {
  let mask = 0;
  all.forEach((tri, i) => {
    if (tri.every(([a, b, c]) => a * x + b * y + c > 0)) mask |= 1 << i;
  });
  return mask;
}

const mask = (cell: string) => [...cell].reduce((m, d) => m | (1 << (Number(d) - 1)), 0);

/**
 * The cells of a true Sri Yantra, each named by the triangles that cover it. Cells
 * under an odd number are the 43 triangles (mirrored ones share a name), and the
 * number says which ring they are in: 1 for the outer 14, then 3 for 10, 5 for 10,
 * 7 for 8, and 9 for the one in the middle. Cells under an even number are the
 * ground between them. Any other cell is a gap that calibration has to close.
 */
export const TRUE_CELLS = new Set(
  [
    '7 1 2 3 8 9',
    '178 127 237 378 389 239',
    '12678 12378 23478 23678 23789 23489',
    '1236789 1234678 2345678 2346789 2345789',
    '123456789',
    '17 27 37 38 39 89 1278 2378 2389 123678 234678 234789 12346789 23456789',
  ]
    .join(' ')
    .split(' ')
    .map(mask)
    .concat(0),
);

export interface Cell {
  cover: number;
  area: number;
}

/** The connected cells inside the circle, found on an n by n grid. */
export function findCells(parts: Part[], n = 360): Cell[] {
  const all = parts.map(edges);
  const at = (i: number) => ((i + 0.5) / n) * 2 - 1;
  const cover = new Int32Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) cover[r * n + c] = coverAt(all, at(c), -at(r));
  }
  const seen = new Uint8Array(n * n);
  const cells: Cell[] = [];
  for (let i = 0; i < n * n; i++) {
    if (seen[i] || cover[i] === 0) continue;
    const stack = [i];
    seen[i] = 1;
    let count = 0;
    while (stack.length > 0) {
      const k = stack.pop()!;
      count++;
      // corners of the canvas are never covered, so rows can't run into each other
      for (const q of [k - 1, k + 1, k - n, k + n]) {
        if (q < 0 || q >= n * n || seen[q] || cover[q] !== cover[i]) continue;
        seen[q] = 1;
        stack.push(q);
      }
    }
    cells.push({ cover: cover[i], area: (count * 4) / (n * n) });
  }
  return cells;
}

/** Odd cover, so one of the 43. */
export function isTriangle(cover: number): boolean {
  let odd = false;
  for (let m = cover; m > 0; m >>= 1) if (m & 1) odd = !odd;
  return odd;
}

/** Closed, with all 43 triangles there, no others, and none too thin to see. */
export function isTrue(parts: Part[], smallest = 0.0008): boolean {
  if (!(worstError(parts) < 1e-9)) return false;
  const cells = findCells(parts);
  if (cells.some((c) => !TRUE_CELLS.has(c.cover) && c.area > 1e-4)) return false;
  const triangles = cells.filter((c) => isTriangle(c.cover));
  return triangles.length === 43 && triangles.every((c) => c.area >= smallest);
}
