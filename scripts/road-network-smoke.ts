/**
 * The route finder: every route it returns has to be a real one, no crossing visited twice, and the
 * shortest that uses its street. Small networks are checked against a list of every route.
 *
 * Run: npx tsx scripts/road-network-smoke.ts
 */
import assert from 'node:assert/strict';
import {
  createNetwork,
  distancesFrom,
  findRoutes,
  type Network,
} from '../src/sketches/road-network/routes';
import {
  cut,
  distinct,
  layLanes,
  sortAcross,
  type LanePoint,
} from '../src/sketches/road-network/bundle';
import { layOnGrid } from '../src/sketches/road-network/grid';
import type { Vec2 } from '../src/sketches/city-map/packing';
import { layArea } from '../src/sketches/city-map/postal';

let state = 11;
const uniform = () => (state = (state * 48271) % 2147483647) / 2147483647;

/** The shortest route along every street, by walking all of them. */
function listAll({ nodes, edges, at }: Network, A: number, B: number) {
  const best = edges.map(() => Infinity);
  const visited = nodes.map(() => false);
  const path: number[] = [];
  const step = (n: number, length: number) => {
    if (n === B) return path.forEach((e) => (best[e] = Math.min(best[e], length)));
    visited[n] = true;
    for (const e of at[n]) {
      const next = edges[e].a === n ? edges[e].b : edges[e].a;
      if (visited[next]) continue;
      path.push(e);
      step(next, length + edges[e].length);
      path.pop();
    }
    visited[n] = false;
  };
  step(A, 0);
  return best;
}

function checkRoutes(network: Network, A: number, B: number, longest = Infinity) {
  const routes = findRoutes(network, A, B, longest);
  routes.forEach((route, i) => {
    if (!route) return;
    assert.equal(route.nodes[0], A);
    assert.equal(route.nodes[route.nodes.length - 1], B);
    assert.equal(new Set(route.nodes).size, route.nodes.length, 'a crossing is visited twice');
    assert.ok(route.edges.includes(i), 'the route misses its street');
    route.edges.forEach((e, k) => {
      const { a, b } = network.edges[e];
      assert.deepEqual([a, b].sort(), [route.nodes[k], route.nodes[k + 1]].sort());
    });
    const length = route.edges.reduce((sum, e) => sum + network.edges[e].length, 0);
    assert.ok(Math.abs(length - route.length) < 1e-6 * length, 'the length is wrong');
    assert.ok(route.length <= longest + 1e-6);
  });
  return routes;
}

for (let round = 0; round < 60; round++) {
  // a wobbly 4 by 4 grid with a fifth of its streets missing
  const spots = Array.from({ length: 16 }, (_, i): Vec2 => [
    (i % 4) * 100 + uniform() * 50,
    Math.floor(i / 4) * 100 + uniform() * 50,
  ]);
  const lines: Vec2[][] = [];
  spots.forEach((p, i) => {
    if (i % 4 < 3 && uniform() > 0.2) lines.push([p, spots[i + 1]]);
    if (i < 12 && uniform() > 0.2) lines.push([p, spots[i + 4]]);
  });
  const network = createNetwork(lines, 1);
  const [A, B] = [0, network.nodes.length - 1];
  const truth = listAll(network, A, B);
  checkRoutes(network, A, B).forEach((route, i) =>
    assert.ok(
      route ? Math.abs(route.length - truth[i]) < 1e-6 : truth[i] === Infinity,
      `round ${round}, street ${i}: ${route?.length} is not ${truth[i]}`,
    ),
  );
}

// a real area, where only the routes themselves can be checked
const { streets, metres } = layArea('M9A', 1080, 0);
const network = createNetwork(
  streets.filter((s) => s.rank < 2).map((s) => s.points),
  8 / metres,
);
const far = distancesFrom(network, 0);
const B = far.indexOf(Math.max(...far));
const near = checkRoutes(network, 0, B, far[B] * 1.1).filter(Boolean).length;
const wide = checkRoutes(network, 0, B, far[B] * 1.5).filter(Boolean).length;
assert.ok(near > 5 && wide > near, `${near} streets within 10%, ${wide} within 50%`);

// side by side, the lines have to stay near the streets: no corner may shoot off the page
const bundle = sortAcross(network, distinct(findRoutes(network, 0, B, far[B] * 1.06)));
for (const lanes of ['kept', 'packed'] as const) {
  const width = 200;
  const lines = layLanes(network, bundle, (p) => p, {
    pitch: width / bundle.length,
    lanes,
    smooth: 30,
    taper: 150,
    neck: 30,
  });
  assert.equal(lines.length, bundle.length);
  // and every one has to run into both spots
  for (const line of lines) {
    [0, B].forEach((spot, k) => {
      const [x, y] = k ? line[line.length - 1] : line[0];
      const [sx, sy] = network.nodes[spot];
      assert.ok(Math.hypot(x - sx, y - sy) < 0.01, 'a line is left open');
    });
  }
  for (const [x, y] of lines.flat()) {
    assert.ok(x > -width * 2 && x < 1080 + width * 2 && y > -width * 2 && y < 1080 + width * 2);
  }
}
// on the grid, every line has to end at its spots and turn without a corner
for (const cells of [3, 5, 12]) {
  const place = ([x, y]: Vec2): Vec2 => [(x / 1080) * cells, (y / 1080) * cells];
  const layout = { cell: 100, bundle: 0.8, widest: 12, block: 40, neck: 30, merge: cells > 3 };
  const { lines, routes: sorted, spots } = layOnGrid(network, bundle, place, layout);
  assert.ok(sorted.length > 0 && sorted.length <= bundle.length);
  if (!layout.merge) assert.equal(sorted.length, bundle.length, 'a route got lost');
  for (const line of lines) {
    spots.forEach(([sx, sy], k) => {
      const [x, y] = k ? line[line.length - 1] : line[0];
      const [across, along] = [Math.abs(x - sx), Math.abs(y - sy)].sort((m, n) => m - n);
      assert.ok(Math.abs(along - 20) < 0.01 && across < 15, 'a line does not end at its spot');
    });
    const steps = line
      .slice(1)
      .map(([x, y], i) => [x - line[i][0], y - line[i][1]])
      .filter(([dx, dy]) => Math.hypot(dx, dy) > 0.01);
    steps.slice(1).forEach(([dx, dy], i) => {
      const [ex, ey] = steps[i];
      const turn = Math.abs(Math.atan2(ex * dy - ey * dx, ex * dx + ey * dy));
      assert.ok(turn < 0.5, `a line turns ${turn.toFixed(2)} at once`);
    });
  }
}
const corner: LanePoint[] = [[0, 0, 1], [10, 0, 1], [10, 10, 0]]; // prettier-ignore
assert.deepEqual(cut(corner, 0.75), [[0, 0, 1], [10, 0, 1], [10, 5, 0.5]]); // prettier-ignore

console.log(`road-network smoke: ok (${near} streets within 10%, ${wide} within 50%)`);
