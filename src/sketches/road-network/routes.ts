import type { Vec2 } from '../city-map/packing';

// Every route between two spots of a street network.
//
// There are far too many routes to list, but a street only has to be on one of them to be drawn.
// So this finds, for every street, the shortest route from A to B that goes along it and never
// comes back to a crossing. That is the cheapest pair of paths, sharing no crossing, that join the
// two ends of the street to A and B: a flow of two units, found with two shortest path searches.
// A street that no such route can use, such as a dead end, gets none.

/** A stretch of street between two crossings. */
export type Edge = { a: number; b: number; points: Vec2[]; length: number };

export type Network = {
  nodes: Vec2[];
  edges: Edge[];
  /** For each crossing, the streets that meet there. */
  at: number[][];
};

/** The shortest route along one street: its streets and its crossings, both in order from A to B. */
export type Route = { via: number; length: number; edges: number[]; nodes: number[] };

const distance = ([ax, ay]: Vec2, [bx, by]: Vec2) => Math.hypot(ax - bx, ay - by);

/** Lines cut wherever they meet, and joined where their ends are within `reach` of each other. */
export function createNetwork(lines: Vec2[][], reach: number): Network {
  type Part = { a: Vec2; b: Vec2; cuts: number[] };
  const parts: Part[][] = lines.map((line) =>
    line.slice(1).map((b, i) => ({ a: line[i], b, cuts: [] })),
  );
  const flat = parts.flat();
  const ends = lines.flatMap((line) => [line[0], line[line.length - 1]]);

  flat.forEach((p, i) => {
    const d: Vec2 = [p.b[0] - p.a[0], p.b[1] - p.a[1]];
    const size = d[0] ** 2 + d[1] ** 2;
    if (!size) return;
    // An end that stops just short of another street still meets it.
    for (const [x, y] of ends) {
      const t = ((x - p.a[0]) * d[0] + (y - p.a[1]) * d[1]) / size;
      if (t <= 0 || t >= 1) continue;
      if (distance([x, y], [p.a[0] + d[0] * t, p.a[1] + d[1] * t]) < reach) p.cuts.push(t);
    }
    for (let j = i + 1; j < flat.length; j++) {
      const q = flat[j];
      const e: Vec2 = [q.b[0] - q.a[0], q.b[1] - q.a[1]];
      const cross = d[0] * e[1] - d[1] * e[0];
      if (!cross) continue;
      const [gx, gy] = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
      const t = (gx * e[1] - gy * e[0]) / cross;
      const u = (gx * d[1] - gy * d[0]) / cross;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      p.cuts.push(t);
      q.cuts.push(u);
    }
  });

  const nodes: Vec2[] = [];
  const nodeAt = (p: Vec2) => {
    const found = nodes.findIndex((n) => distance(n, p) < reach);
    return found < 0 ? nodes.push(p) - 1 : found;
  };
  // Crossings claim their places before the bends between them do.
  ends.forEach(nodeAt);
  const edges = new Map<string, Edge>();
  parts.forEach((line) => {
    let from = nodeAt(line[0].a);
    let points: Vec2[] = [nodes[from]];
    const close = (p: Vec2) => {
      const to = nodeAt(p);
      points.push(nodes[to]);
      const length = points.slice(1).reduce((sum, q, i) => sum + distance(q, points[i]), 0);
      // Of two streets between the same crossings, such as two carriageways, the shorter stays.
      const key = `${Math.min(from, to)} ${Math.max(from, to)}`;
      if (from !== to && !((edges.get(key)?.length ?? Infinity) <= length)) {
        edges.set(key, { a: from, b: to, points, length });
      }
      from = to;
      points = [nodes[to]];
    };
    line.forEach(({ a, b, cuts }, i) => {
      [...cuts]
        .sort((s, t) => s - t)
        .forEach((t) => close([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]));
      if (i < line.length - 1) points.push(b);
      else close(b);
    });
  });
  return joinUp({ nodes, edges: [...edges.values()], at: [] });
}

/** Drops all but the largest connected part, and lists the streets at each crossing. */
function joinUp({ nodes, edges }: Network): Network {
  const at: number[][] = nodes.map(() => []);
  edges.forEach(({ a, b }, i) => (at[a].push(i), at[b].push(i)));
  const seen = new Set<number>();
  let largest: number[] = [];
  nodes.forEach((_, start) => {
    if (seen.has(start)) return;
    seen.add(start);
    const part = [start];
    for (const n of part) {
      for (const e of at[n]) {
        const next = edges[e].a === n ? edges[e].b : edges[e].a;
        if (!seen.has(next)) seen.add(next) && part.push(next);
      }
    }
    if (part.length > largest.length) largest = part;
  });
  const index = new Map(largest.map((n, i) => [n, i]));
  const kept = edges
    .filter(({ a }) => index.has(a))
    .map((e) => ({ ...e, a: index.get(e.a)!, b: index.get(e.b)! }));
  const meets: number[][] = largest.map(() => []);
  kept.forEach(({ a, b }, i) => (meets[a].push(i), meets[b].push(i)));
  return { nodes: largest.map((n) => nodes[n]), edges: kept, at: meets };
}

/** Distance along the streets from one crossing to all others. */
export function distancesFrom({ nodes, edges, at }: Network, start: number): number[] {
  const far = nodes.map(() => Infinity);
  const heap = createHeap();
  far[start] = 0;
  heap.push(0, start);
  while (heap.size()) {
    const [d, n] = heap.pop();
    if (d > far[n]) continue;
    for (const i of at[n]) {
      const { a, b, length } = edges[i];
      const next = a === n ? b : a;
      if (d + length < far[next]) heap.push((far[next] = d + length), next);
    }
  }
  return far;
}

/**
 * For every street, the shortest route along it that visits no crossing twice, or undefined if
 * there is none within `longest`.
 */
export function findRoutes(network: Network, A: number, B: number, longest: number) {
  const fromA = distancesFrom(network, A);
  const fromB = distancesFrom(network, B);
  return network.edges.map(({ a, b, length }, via): Route | undefined => {
    // No route along the street can beat this, so most can be ruled out without a search.
    const least = length + Math.min(fromA[a] + fromB[b], fromA[b] + fromB[a]);
    return least > longest ? undefined : routeAlong(network, A, B, via, longest);
  });
}

function routeAlong({ nodes, edges, at }: Network, A: number, B: number, via: number, longest: number) {
  const count = nodes.length;
  // Every crossing is two vertices, in (n) and out (n + count), joined by an arc that one path may
  // use. The flow runs from the street's two ends to A and B; `next` and `prev` hold what flows.
  const next = new Int32Array(count).fill(-1); // street by which the flow leaves a crossing
  const prev = new Int32Array(count).fill(-1); // street by which it enters
  const used = new Uint8Array(count);
  const { a: u, b: v } = edges[via];
  const other = (e: number, n: number) => (edges[e].a === n ? edges[e].b : edges[e].a);
  const starts = new Set([u, v]);
  const goals = new Set([A, B]);
  const potential = new Float64Array(count * 2);
  let total = edges[via].length;

  for (let unit = 0; unit < 2; unit++) {
    const far = new Float64Array(count * 2).fill(Infinity);
    const came = new Int32Array(count * 2).fill(-1);
    const by = new Int32Array(count * 2).fill(-1);
    const heap = createHeap();
    for (const s of starts) heap.push((far[s] = 0), s);
    const relax = (from: number, to: number, cost: number, e: number) => {
      const d = far[from] + cost + potential[from] - potential[to];
      if (d < far[to] - 1e-9) {
        far[to] = d;
        came[to] = from;
        by[to] = e;
        heap.push(d, to);
      }
    };
    while (heap.size()) {
      const [d, x] = heap.pop();
      if (d > far[x]) continue;
      const n = x % count;
      if (x < count) {
        if (!used[n]) relax(x, x + count, 0, -1);
        if (prev[n] >= 0) relax(x, other(prev[n], n) + count, -edges[prev[n]].length, prev[n]);
      } else {
        if (used[n]) relax(x, n, 0, -1);
        for (const e of at[n]) {
          if (e !== via && e !== next[n]) relax(x, other(e, n), edges[e].length, e);
        }
      }
    }
    let goal = -1;
    for (const g of goals) {
      const x = g + count;
      if (far[x] + potential[x] < (goal < 0 ? Infinity : far[goal] + potential[goal])) goal = x;
    }
    if (goal < 0) return undefined;

    const steps: [number, number, number][] = [];
    let x = goal;
    for (; came[x] >= 0; x = came[x]) steps.push([came[x], x, by[x]]);
    starts.delete(x);
    goals.delete(goal - count);
    // Give back what the new path runs against, then lay the rest.
    const forward = ([from, to]: number[]) => from >= count && to < count;
    steps.forEach((step) => {
      const [from, to, e] = step;
      if (e < 0) used[from % count] = from < count ? 1 : 0;
      else if (!forward(step)) (prev[from] = -1), (next[to - count] = -1);
    });
    steps.forEach((step) => {
      const [from, to, e] = step;
      if (e >= 0 && forward(step)) (next[from - count] = e), (prev[to] = e);
    });
    total += steps.reduce(
      (sum, step) => sum + (step[2] < 0 ? 0 : (forward(step) ? 1 : -1) * edges[step[2]].length),
      0,
    );
    if (total > longest + 1e-6) return undefined;
    for (let i = 0; i < potential.length; i++) if (far[i] < Infinity) potential[i] += far[i];
  }

  const walk = (n: number) => {
    const [ids, stops] = [[] as number[], [n]];
    while (next[n] >= 0) {
      ids.push(next[n]);
      n = other(next[n], n);
      stops.push(n);
    }
    return { ids, stops };
  };
  const [one, two] = [walk(u), walk(v)];
  const [head, tail] = one.stops[one.stops.length - 1] === A ? [one, two] : [two, one];
  return {
    via,
    length: total,
    edges: [...head.ids.reverse(), via, ...tail.ids],
    nodes: [...head.stops.reverse(), ...tail.stops],
  };
}

function createHeap() {
  const items: [number, number][] = [];
  const swap = (i: number, j: number) => ([items[i], items[j]] = [items[j], items[i]]);
  return {
    size: () => items.length,
    push(key: number, value: number) {
      let i = items.push([key, value]) - 1;
      while (i && items[(i - 1) >> 1][0] > items[i][0]) swap(i, (i = (i - 1) >> 1));
    },
    pop(): [number, number] {
      const top = items[0];
      const last = items.pop()!;
      if (items.length) {
        items[0] = last;
        for (let i = 0; ; ) {
          const [l, r] = [i * 2 + 1, i * 2 + 2];
          let least = i;
          if (l < items.length && items[l][0] < items[least][0]) least = l;
          if (r < items.length && items[r][0] < items[least][0]) least = r;
          if (least === i) break;
          swap(i, least);
          i = least;
        }
      }
      return top;
    },
  };
}
