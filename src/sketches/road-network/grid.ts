import type { Vec2 } from '../city-map/packing';
import { distinct, sortAcross } from './bundle';
import type { LanePoint } from './bundle';
import type { Network, Route } from './routes';

// Routes redrawn on a square grid, from straight runs and arcs only.
//
// Every route moves to the grid lines nearest its streets. Turns are quarter circles that start and
// end halfway along a side of a grid square, so there is always room for one, however soon the
// next turn comes. A lane keeps its distance from the grid line, which makes the arcs of
// neighbouring lanes concentric.

/** Distance between two points along an arc. */
const STEP = 2;

const less = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const plus = (a: Vec2, b: Vec2, k = 1): Vec2 => [a[0] + b[0] * k, a[1] + b[1] * k];
const same = (a: Vec2, b: Vec2) => a[0] === b[0] && a[1] === b[1];
const left = ([x, y]: Vec2): Vec2 => [-y, x];
const unit = ([x, y]: Vec2): Vec2 => [Math.sign(x), Math.sign(y)];

/** Length of the stem between a spot and the routes, in squares. A turn may take up half a square of
 * it; the rest is for the lanes to draw together. */
const STEM = 1.5;

/** The grid crossings a line passes closest to, one side of a square at a time. */
function snap(line: Vec2[]): Vec2[] {
  const path: Vec2[] = [line[0].map(Math.round) as Vec2];
  const visit = (next: Vec2) => {
    // Coming back to a crossing undoes the detour since the last visit.
    const seen = path.findIndex((p) => same(p, next));
    if (seen >= 0) path.length = seen + 1;
    else path.push(next);
  };
  line.slice(1).forEach((b, i) => {
    const a = line[i];
    const count = Math.max(1, Math.ceil(Math.hypot(...less(b, a)) / 0.1));
    for (let k = 1; k <= count; k++) {
      const p = plus(a, less(b, a), k / count);
      const goal = p.map(Math.round) as Vec2;
      for (;;) {
        const at = path[path.length - 1];
        const [dx, dy] = less(goal, at);
        if (!dx && !dy) break;
        // Past the corner of a square, the side nearer the line goes first.
        const across = dx && (!dy || Math.abs(p[0] - at[0]) >= Math.abs(p[1] - at[1]));
        visit(across ? [at[0] + Math.sign(dx), at[1]] : [at[0], at[1] + Math.sign(dy)]);
      }
    }
  });
  return path;
}

/**
 * The way from the start of the routes to their spot. The spot stands a little outside, so that all
 * lanes reach it side by side. The best way is one that no route takes, then one that crosses none,
 * then one that most routes leave straight on from.
 */
function stemOf(paths: Vec2[][]): Vec2 {
  const start = paths[0][0];
  const count = (test: (path: Vec2[]) => boolean) => paths.filter(test).length;
  const cost = (way: Vec2) => {
    const beside = [1, 2].map((k) => plus(start, way, k));
    const taken = count((path) => same(path[1], beside[0]));
    const crossed = count((path) => path.some((p) => beside.some((q) => same(p, q))));
    const straight = count((path) => same(path[1], plus(start, way, -1)));
    return taken * 1e6 + crossed * 1e3 - straight;
  };
  const ways: Vec2[] = [[0, -1], [0, 1], [-1, 0], [1, 0]]; // prettier-ignore
  return ways.reduce((best, way) => (cost(way) < cost(best) ? way : best));
}

/** The routes as routes of a network of grid lines, stems included, sorted across the bundle. */
function toGrid(
  { nodes, edges }: Network,
  routes: Route[],
  place: (p: Vec2) => Vec2,
  merge: boolean,
) {
  const snapped = routes.map((route) => {
    const line = route.edges.flatMap((e, i) => {
      const { a, points } = edges[e];
      return a === route.nodes[i] ? points : [...points].reverse();
    });
    return snap([nodes[route.nodes[0]], ...line].map(place));
  });
  const back = snapped.map((path) => [...path].reverse());
  const [first, last] = [snapped, back].map((paths) => plus(paths[0][0], stemOf(paths)));
  const whole = snapped.map((path) => [first, ...path, last]);

  const grid: Network = { nodes: [], edges: [], at: [] };
  const crossings = new Map<string, number>();
  const sides = new Map<string, number>();
  const nodeOf = (p: Vec2) => {
    const key = p.join();
    if (!crossings.has(key)) crossings.set(key, grid.nodes.push(p) - 1);
    return crossings.get(key)!;
  };
  const sideOf = (a: number, b: number) => {
    const key = [a, b].sort((m, n) => m - n).join();
    if (!sides.has(key)) {
      const points = [grid.nodes[a], grid.nodes[b]];
      sides.set(key, grid.edges.push({ a, b, points, length: 1 }) - 1);
    }
    return sides.get(key)!;
  };
  const moved = routes.flatMap((route, i): Route[] => {
    const path = whole[i];
    // Where routes leave a spot all four ways, one way has to give up its place to the stem.
    if (same(path[2], first) || same(path[path.length - 3], last)) return [];
    const ids = path.map(nodeOf);
    return [{ ...route, nodes: ids, edges: ids.slice(1).map((n, k) => sideOf(ids[k], n)) }];
  });
  // The shortest of the routes that became the same on the grid stands for all of them.
  const shortestLast = [...moved].sort((r, s) => s.length - r.length);
  return { grid, routes: sortAcross(grid, merge ? distinct(shortestLast) : moved) };
}

export type GridLayout = {
  /** Size of a grid square on the page. */
  cell: number;
  /** Width of all routes together, as a share of a grid square. */
  bundle: number;
  widest: number;
  /** Size of the clear space round a spot, where the lines end. */
  block: number;
  /** Width of all lines together where they end. */
  neck: number;
  /** Draw routes that follow the same grid lines all the way as one. */
  merge: boolean;
};

/** Each route as a line in its own lane, along the grid. `place` gives positions in grid squares. */
export function layOnGrid(
  network: Network,
  streetRoutes: Route[],
  place: (p: Vec2) => Vec2,
  { cell, bundle, widest, block, neck, merge }: GridLayout,
) {
  const { grid, routes } = toGrid(network, streetRoutes, place, merge);
  const pitch = Math.min(widest, (cell * bundle) / routes.length);
  const share = Math.min(1, neck / (pitch * routes.length));
  const paths = routes.map((r) => {
    const path = r.nodes.map((n) => grid.nodes[n]);
    const stretch = (end: Vec2, next: Vec2) => plus(next, less(end, next), STEM);
    return [
      stretch(path[0], path[1]),
      ...path.slice(1, -1),
      stretch(path[path.length - 1], path[path.length - 2]),
    ];
  });

  const backwards = paths.map((path) => [...path].reverse());

  const lines = paths.map((path, lane): LanePoint[] => {
    const offset = (lane - (routes.length - 1) / 2) * pitch;
    const line: LanePoint[] = [];
    path.forEach((node, i) => {
      if (!i || i === path.length - 1) return;
      const center: Vec2 = [node[0] * cell, node[1] * cell];
      const [come, go] = [unit(less(node, path[i - 1])), unit(less(path[i + 1], node))];
      const turn = come[0] * go[1] - come[1] * go[0];
      if (!turn) return;
      // The middle of the arc is the middle of the grid square inside the turn.
      const middle = plus(plus(center, come, -cell / 2), go, cell / 2);
      const radius = cell / 2 - turn * offset;
      const count = Math.max(4, Math.ceil((radius * Math.PI) / 2 / STEP));
      for (let k = 0; k <= count; k++) {
        const angle = (k / count) * (Math.PI / 2);
        const out = plus([0, 0], go, -Math.cos(angle));
        const [x, y] = plus(middle, plus(out, come, Math.sin(angle)), radius);
        line.push([x, y, 1]);
      }
    });
    const start = join(path, offset, cell, block, share);
    const end = join(backwards[lane], -offset, cell, block, share);
    return [...start, ...line, ...end.reverse()];
  });
  const spots = [paths[0], backwards[0]].map(([[x, y]]): Vec2 => [x * cell, y * cell]);
  return { lines, routes, pitch, spots };
}

/**
 * The start of a lane. It leaves the clear space straight on, in its place among lines that are only
 * `share` of their full width, and moves out to its lane by two equal arcs that bend opposite ways.
 */
function join(path: Vec2[], offset: number, cell: number, block: number, share: number) {
  const spot: Vec2 = [path[0][0] * cell, path[0][1] * cell];
  const along = unit(less(path[1], path[0]));
  const side = left(along);
  const length = (STEM - 0.5) * cell - block / 2;
  const out = Math.abs(offset) * (1 - share);
  const radius = out > 0.01 ? (length ** 2 + out ** 2) / (4 * out) : Infinity;
  const angle = 2 * Math.atan2(out, length);

  const count = 32;
  return Array.from({ length: count + 1 }, (_, k): LanePoint => {
    const t = k / count;
    // The second half is the first one turned round.
    const half = Math.min(t, 1 - t) * 2 * angle;
    const u = radius < Infinity ? radius * Math.sin(half) : Math.min(t, 1 - t) * length;
    const v = radius < Infinity ? radius * (1 - Math.cos(half)) : 0;
    const [du, dv] = t < 0.5 ? [u, v] : [length - u, out - v];
    const far = du / length;
    const opened = far < 0.5 ? 2 * far ** 2 : 1 - 2 * (1 - far) ** 2;
    const across = offset * share + Math.sign(offset) * dv;
    const [x, y] = plus(plus(spot, along, block / 2 + du), side, across);
    return [x, y, share + (1 - share) * opened];
  });
}
