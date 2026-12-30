import type { Vec2 } from '../city-map/packing';
import type { Network, Route } from './routes';

// Routes laid side by side as lines that never share a lane, so that a street is as wide as the
// number of routes that use it.

export type Lanes = 'kept' | 'packed';

const TURN = Math.PI * 2;

/** Every route once, although the best route along one street is often the best along others. */
export const distinct = (routes: (Route | undefined)[]): Route[] => [
  ...new Map(routes.flatMap((r) => (r ? [[r.edges.join(), r] as const] : []))).values(),
];

/** Sorts routes from the leftmost to the rightmost, by the turns they take where they part. */
export function sortAcross({ nodes, edges }: Network, routes: Route[]): Route[] {
  const heading = (e: number, from: number) => {
    const { a, points } = edges[e];
    const [x, y] = a === from ? points[1] : points[points.length - 2];
    return Math.atan2(y - nodes[from][1], x - nodes[from][0]);
  };
  return [...routes].sort((r, s) => {
    let i = 0;
    while (i < r.edges.length && r.edges[i] === s.edges[i]) i++;
    if (i === r.edges.length) return 0;
    const n = r.nodes[i];
    // Angles are measured from the way the two came, or at the start from due north.
    const back = i ? heading(r.edges[i - 1], n) : -Math.PI / 2;
    const turn = (e: number) => (heading(e, n) - back + TURN * 2) % TURN;
    return turn(r.edges[i]) - turn(s.edges[i]);
  });
}

/** A point of a line, and how wide the lane is there, as a share of its full width. */
export type LanePoint = [x: number, y: number, share: number];

export type Layout = {
  /** Distance between neighbouring lanes. */
  pitch: number;
  lanes: Lanes;
  /** Length of street over which bends are evened out. 0 keeps every corner. */
  smooth: number;
  /** How far from a spot the lanes begin to gather, and the width they all share when they reach it. */
  taper: number;
  neck: number;
};

/** Distance between two points of a finished line. */
const STEP = 3;

/**
 * Each route as a line in its own lane. `kept`, a route stays in one lane from A to B and leaves a
 * gap where its neighbours turn off. `packed`, the lanes close up on every street.
 *
 * The streets are smoothed before the lanes are laid, not the lines after it. Routes on the same
 * street then follow the same curve, and their lines stay parallel through every bend.
 */
export function layLanes(
  { edges }: Network,
  routes: Route[],
  place: (p: Vec2) => Vec2,
  { pitch, lanes, smooth, taper, neck }: Layout,
): LanePoint[][] {
  const users = edges.map(() => [] as { lane: number; forward: boolean }[]);
  routes.forEach((route, lane) =>
    route.edges.forEach((e, i) =>
      users[e].push({ lane, forward: edges[e].a === route.nodes[i] }),
    ),
  );
  const offsetOf = (lane: number, e: number, forward: boolean) => {
    if (lanes === 'kept') return (lane - (routes.length - 1) / 2) * pitch;
    const all = users[e];
    const offset = (all.findIndex((u) => u.lane === lane) - (all.length - 1) / 2) * pitch;
    // Routes that use a street the other way see its lanes from the other side.
    return forward === all[0].forward ? offset : -offset;
  };
  const narrowest = Math.min(1, neck / (pitch * routes.length));

  return routes.map((route, lane) => {
    const street: number[][] = [];
    route.edges.forEach((e, i) => {
      const forward = edges[e].a === route.nodes[i];
      const points = edges[e].points.map(place);
      if (!forward) points.reverse();
      const offset = offsetOf(lane, e, forward);
      points.forEach(([x, y]) => street.push([x, y, offset]));
    });
    // The offset is smoothed along with the street, so a lane glides to its new place.
    const middle = soften(resample(street), smooth / STEP);

    const line = middle.map(([x, y, offset], i): LanePoint => {
      const [ax, ay] = middle[Math.max(0, i - 1)];
      const [bx, by] = middle[Math.min(middle.length - 1, i + 1)];
      const shift = offset / (Math.hypot(bx - ax, by - ay) || 1);
      return [x - (by - ay) * shift, y + (bx - ax) * shift, 1];
    });
    const widest = Math.max(...middle.map(([, , offset]) => Math.abs(offset)));
    const open = unloop(line, Math.ceil((widest * 7) / STEP));

    const [from, to] = [middle[0], middle[middle.length - 1]].map(([x, y]): Vec2 => [x, y]);
    // The outermost lanes start this far from the spot, so the gathering has to begin beyond them.
    const near = Math.min(
      Math.max(taper, (routes.length * pitch) / 1.6),
      Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.45,
    );
    const tail = gather([...gather(open, from, near, narrowest)].reverse(), to, near, narrowest);
    return (smooth ? soften(resample(tail), 2) : tail).reverse() as LanePoint[];
  });
}

/**
 * Leads the start of a line into a spot. Up to where the line is `near` away, a curve takes its
 * place that keeps the line's direction there and comes straight at the spot, narrowing on the way.
 */
function gather(line: LanePoint[], [x, y]: Vec2, near: number, narrowest: number): LanePoint[] {
  const leave = line.findIndex(([px, py]) => Math.hypot(px - x, py - y) >= near);
  if (leave < 0 || leave > line.length - 3) return line;
  const [ex, ey] = line[leave];
  const [nx, ny] = line[Math.min(line.length - 1, leave + 2)];
  const length = Math.hypot(nx - ex, ny - ey) || 1;
  const pull = near * 0.4;
  const controls = [
    [x, y],
    [x + (ex - x) * 0.4, y + (ey - y) * 0.4],
    [ex - ((nx - ex) / length) * pull, ey - ((ny - ey) / length) * pull],
    [ex, ey],
  ];
  const count = Math.max(4, Math.round(near / STEP));
  const curve = Array.from({ length: count }, (_, i): LanePoint => {
    const t = i / count;
    const weights = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    const [px, py] = [0, 1].map((k) => weights.reduce((sum, w, j) => sum + w * controls[j][k], 0));
    const far = Math.min(1, Math.hypot(px - x, py - y) / near);
    return [px, py, narrowest + (1 - narrowest) * far * (2 - far)];
  });
  return [...curve, ...line.slice(leave)];
}

/** Points at even distances along a line. Whatever they carry after x and y is interpolated. */
function resample(points: number[][]): number[][] {
  const at = [0];
  points.slice(1).forEach(([x, y], i) => {
    at.push(at[i] + Math.hypot(x - points[i][0], y - points[i][1]));
  });
  const total = at[at.length - 1];
  const count = Math.max(2, Math.round(total / STEP));
  let i = 0;
  return Array.from({ length: count + 1 }, (_, k) => {
    const d = (total * k) / count;
    while (i < points.length - 2 && at[i + 1] < d) i++;
    const t = at[i + 1] > at[i] ? (d - at[i]) / (at[i + 1] - at[i]) : 0;
    return points[i].map((v, j) => v + (points[i + 1][j] - v) * Math.min(1, t));
  });
}

/**
 * Averages every point with those around it, by a bell curve `spread` points wide. This is what
 * cutting corners over and over, as Chaikin's algorithm does, comes to. It only looks at what is
 * near, so two routes come out the same wherever they share enough street. The ends stay put.
 */
function soften(points: number[][], spread: number): number[][] {
  if (spread <= 0) return points;
  const reach = Math.ceil(spread * 3);
  const weights = Array.from({ length: reach + 1 }, (_, k) => Math.exp(-((k / spread) ** 2) / 2));
  const last = points.length - 1;
  // Beyond an end the line goes on as its own reflection through that end.
  const value = (i: number, j: number) => {
    if (i < 0) return 2 * points[0][j] - points[Math.min(last, -i)][j];
    if (i > last) return 2 * points[last][j] - points[Math.max(0, 2 * last - i)][j];
    return points[i][j];
  };
  const total = weights.reduce((sum, w, k) => sum + (k ? 2 * w : w), 0);
  return points.map((p, i) =>
    p.map((v, j) => {
      let sum = v * weights[0];
      for (let k = 1; k <= reach; k++) sum += weights[k] * (value(i - k, j) + value(i + k, j));
      return sum / total;
    }),
  );
}

/**
 * On the inside of a bend tighter than its distance from the street, a line turns back and crosses
 * itself. This drops each such loop, up to `reach` points long, and joins the line where it crosses.
 */
function unloop(points: LanePoint[], reach: number): LanePoint[] {
  const line = [points[0]];
  let i = 0;
  while (i < points.length - 1) {
    const a = line[line.length - 1];
    const b = points[i + 1];
    let jump = 0;
    for (let j = Math.min(points.length - 2, i + reach); j > i + 1 && !jump; j--) {
      const x = crossing(a, b, points[j], points[j + 1]);
      if (x) {
        line.push(x);
        jump = j;
      }
    }
    if (jump) i = jump;
    else {
      line.push(b);
      i++;
    }
  }
  return line;
}

/** Where two stretches of line cross, if they do. */
function crossing(a: LanePoint, b: LanePoint, c: LanePoint, d: LanePoint): LanePoint | undefined {
  const [px, py, qx, qy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const across = px * qy - py * qx;
  if (!across) return undefined;
  const t = ((c[0] - a[0]) * qy - (c[1] - a[1]) * qx) / across;
  const u = ((c[0] - a[0]) * py - (c[1] - a[1]) * px) / across;
  if (t <= 0 || t > 1 || u < 0 || u > 1) return undefined;
  return [a[0] + px * t, a[1] + py * t, a[2] + (b[2] - a[2]) * t];
}

/** The first `share` of a line, by length. */
export function cut(line: LanePoint[], share: number): LanePoint[] {
  if (share >= 1) return line;
  const steps = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  let rest = steps.reduce((sum, d) => sum + d, 0) * Math.max(0, share);
  const kept = [line[0]];
  for (let i = 0; i < steps.length && rest > 0; i++) {
    const t = steps[i] ? Math.min(1, rest / steps[i]) : 1;
    kept.push(line[i].map((v, j) => v + (line[i + 1][j] - v) * t) as LanePoint);
    rest -= steps[i];
  }
  return kept;
}

/** The outline of a line `width` wide where the lane has its full width. */
export function ribbon(line: LanePoint[], width: number): Vec2[] {
  const sides = line.map(([x, y, share], i) => {
    const [ax, ay] = line[Math.max(0, i - 1)];
    const [bx, by] = line[Math.min(line.length - 1, i + 1)];
    const half = (width * share) / 2 / (Math.hypot(bx - ax, by - ay) || 1);
    const [nx, ny] = [-(by - ay) * half, (bx - ax) * half];
    return [[x + nx, y + ny], [x - nx, y - ny]] as [Vec2, Vec2];
  });
  return [...sides.map(([left]) => left), ...sides.map(([, right]) => right).reverse()];
}
