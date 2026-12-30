import type { Vec2 } from '../city-map/packing';
import { sortAcross } from './bundle';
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
const left = ([x, y]: Vec2): Vec2 => [-y, x];

/** The grid crossings a line passes closest to, one side of a square at a time. */
function snap(line: Vec2[]): Vec2[] {
  const path: Vec2[] = [line[0].map(Math.round) as Vec2];
  const visit = (next: Vec2) => {
    // Coming back to a crossing undoes the detour since the last visit.
    const seen = path.findIndex(([x, y]) => x === next[0] && y === next[1]);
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

/** The routes as routes of a network of grid lines, sorted across the bundle. */
function toGrid({ nodes, edges }: Network, routes: Route[], place: (p: Vec2) => Vec2) {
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
  const moved = routes.map((route): Route => {
    const line = route.edges.flatMap((e, i) => {
      const { a, points } = edges[e];
      return a === route.nodes[i] ? points : [...points].reverse();
    });
    const path = snap([nodes[route.nodes[0]], ...line].map(place)).map(nodeOf);
    return { ...route, nodes: path, edges: path.slice(1).map((n, i) => sideOf(path[i], n)) };
  });
  return { grid, routes: sortAcross(grid, moved) };
}

export type GridLayout = {
  /** Size of a grid square on the page. */
  cell: number;
  /** Width of all routes together, as a share of a grid square. */
  bundle: number;
  widest: number;
  /** Width that all lanes share when they reach a spot. */
  neck: number;
};

/** Each route as a line in its own lane, along the grid. `place` gives positions in grid squares. */
export function layOnGrid(
  network: Network,
  streetRoutes: Route[],
  place: (p: Vec2) => Vec2,
  { cell, bundle, widest, neck }: GridLayout,
) {
  const { grid, routes } = toGrid(network, streetRoutes, place);
  const pitch = Math.min(widest, (cell * bundle) / routes.length);
  const narrowest = Math.min(1, neck / (pitch * routes.length));
  const paths = routes.map((r) => r.nodes.map((n) => grid.nodes[n]));

  // Lanes that leave a spot together open up over the same distance: as far as all go straight on.
  const roomAt = (ends: Vec2[][]) => {
    const room = new Map<string, number>();
    ends.forEach((path) => {
      const way = less(path[1], path[0]);
      let straight = 1;
      while (straight < 2 && path[straight + 1]) {
        const [dx, dy] = less(path[straight + 1], path[straight]);
        if (dx !== way[0] || dy !== way[1]) break;
        straight++;
      }
      // The last half square is taken by the turn, or by the lanes opening up at the other spot.
      room.set(way.join(), Math.min(room.get(way.join()) ?? Infinity, straight - 0.5));
    });
    return (path: Vec2[]) => room.get(less(path[1], path[0]).join())! * cell;
  };
  const backwards = paths.map((path) => [...path].reverse());
  const [roomOut, roomIn] = [roomAt(paths), roomAt(backwards)];

  const lines = paths.map((path, lane): LanePoint[] => {
    const offset = (lane - (routes.length - 1) / 2) * pitch;
    const line: LanePoint[] = [];
    path.forEach((node, i) => {
      if (!i || i === path.length - 1) return;
      const center: Vec2 = [node[0] * cell, node[1] * cell];
      const [come, go] = [less(node, path[i - 1]), less(path[i + 1], node)];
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
    const start = fan(path, offset, roomOut(path), cell, narrowest);
    const end = fan(backwards[lane], -offset, roomIn(backwards[lane]), cell, narrowest);
    return [...start, ...line, ...end.reverse()];
  });
  return { lines, routes, pitch };
}

/** A straight line from a spot out to a lane, and an arc that turns it into the lane. */
function fan(path: Vec2[], offset: number, room: number, cell: number, narrowest: number) {
  const spot: Vec2 = [path[0][0] * cell, path[0][1] * cell];
  const along = less(path[1], path[0]);
  const side = left(along);
  const at = (u: number, v: number): Vec2 => plus(plus(spot, along, u), side, v);

  // The arc touches the slanted line and the lane at the same distance from where they would meet.
  const bend = room * 0.35;
  const meet = room - bend;
  const angle = Math.atan2(offset, meet);
  const slant = Math.hypot(offset, meet);
  const reach = Math.min(bend, slant * 0.8);
  const radius = Math.abs(angle) > 1e-3 ? reach / Math.tan(Math.abs(angle) / 2) : 0;

  const points: LanePoint[] = [[...spot, narrowest]];
  const count = 24;
  for (let k = 0; k <= count; k++) {
    const t = k / count;
    if (!radius) {
      points.push([...at(slant - reach + 2 * reach * t, offset), 1]);
      continue;
    }
    // Turning back from the slant to the lane, measured from where the arc ends.
    const rest = Math.abs(angle) * (1 - t);
    const u = meet + reach - radius * Math.sin(rest);
    const v = offset - Math.sign(offset) * radius * (1 - Math.cos(rest));
    points.push([...at(u, v), 1]);
  }
  // Rays from one point come apart evenly, and so does the room for each.
  const full = meet + reach;
  return points.map(([x, y]): LanePoint => {
    const [dx, dy] = less([x, y], spot);
    const far = Math.min(1, (dx * along[0] + dy * along[1]) / full);
    return [x, y, narrowest + (1 - narrowest) * far];
  });
}
