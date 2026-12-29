import type { Vec2 } from '../city-map/packing';
import type { Network, Route } from './routes';

// Routes laid side by side as lines that never share a lane, so that a street is as wide as the
// number of routes that use it.

export type Lanes = 'kept' | 'packed';

/** A straight piece of street, and how far a lane is from the middle of it. */
type Segment = { from: Vec2; to: Vec2; along: Vec2; shift: Vec2 };

const TURN = Math.PI * 2;
/** The sharpest corner, as its length over the distance of the lane from the street. */
const MITER = 1.3;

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

/**
 * Each route as a line, `pitch` from its neighbours. `kept`, a route stays in one lane from A to
 * B and leaves a gap where its neighbours turn off. `packed`, the lanes close up on every street.
 */
export function layLanes(
  { edges }: Network,
  routes: Route[],
  place: (p: Vec2) => Vec2,
  pitch: number,
  lanes: Lanes,
): Vec2[][] {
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

  return routes.map((route, lane) => {
    const segments: Segment[] = [];
    route.edges.forEach((e, i) => {
      const forward = edges[e].a === route.nodes[i];
      const points = edges[e].points.map(place);
      if (!forward) points.reverse();
      const offset = offsetOf(lane, e, forward);
      points.slice(1).forEach((b, j) => {
        const a = points[j];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 0.01) return;
        const along: Vec2 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        segments.push({ from: a, to: b, along, shift: [-along[1] * offset, along[0] * offset] });
      });
    });
    return trace(segments);
  });
}

/** Where a segment starts or ends once it has moved `t` of the way into its lane. */
const moved = ({ shift }: Segment, [x, y]: Vec2, t: number): Vec2 => [
  x + shift[0] * t,
  y + shift[1] * t,
];

/** How one segment ends and the next begins: at one corner, or cut off if it would be too sharp. */
function joint(s: Segment, u: Segment, t: number): [Vec2, Vec2] {
  const [end, start] = [moved(s, s.to, t), moved(u, u.from, t)];
  const [gx, gy] = [start[0] - end[0], start[1] - end[1]];
  const sin = s.along[0] * u.along[1] - s.along[1] * u.along[0];
  if (Math.abs(sin) < 0.1) return [end, start];
  const k = (gx * u.along[1] - gy * u.along[0]) / sin;
  const reach = MITER * Math.hypot(...s.shift) * t + Math.hypot(gx, gy);
  if (Math.abs(k) > reach) return [end, start];
  const corner: Vec2 = [end[0] + s.along[0] * k, end[1] + s.along[1] * k];
  return [corner, corner];
}

/**
 * Joins shifted segments up. On the inside of a bend a segment gets shorter the further it moves,
 * until nothing is left of it; it is then left out and its neighbours meet instead. They have to go
 * in the order they run out, so the line moves out in one go from one such moment to the next.
 */
function trace(segments: Segment[]): Vec2[] {
  const left = [...segments];
  for (;;) {
    const run = (i: number, t: number) => {
      const s = left[i];
      const a = i ? joint(left[i - 1], s, t)[1] : moved(s, s.from, t);
      const b = i < left.length - 1 ? joint(s, left[i + 1], t)[0] : moved(s, s.to, t);
      return (b[0] - a[0]) * s.along[0] + (b[1] - a[1]) * s.along[1];
    };
    let gone = -1;
    let first = Infinity;
    left.forEach((_, i) => {
      const end = run(i, 1);
      if (end > -0.01) return;
      const start = Math.max(0, run(i, 0));
      const moment = start / (start - end);
      if (moment < first) [gone, first] = [i, moment];
    });
    if (gone < 0 || left.length < 3) break;
    left.splice(gone, 1);
  }
  const last = left[left.length - 1];
  return [
    moved(left[0], left[0].from, 1),
    ...left.slice(1).flatMap((u, i) => joint(left[i], u, 1)),
    moved(last, last.to, 1),
  ];
}

/** The first `share` of a line, by length. */
export function cut(line: Vec2[], share: number): Vec2[] {
  if (share >= 1) return line;
  const steps = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  let rest = steps.reduce((sum, d) => sum + d, 0) * Math.max(0, share);
  const kept = [line[0]];
  for (let i = 0; i < steps.length && rest > 0; i++) {
    const t = steps[i] ? Math.min(1, rest / steps[i]) : 1;
    const [a, b] = [line[i], line[i + 1]];
    kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    rest -= steps[i];
  }
  return kept;
}
