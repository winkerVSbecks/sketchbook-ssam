/**
 * Node smoke test for the pure logic of `src/sketches/punjab-fields/`, no canvas
 * needed: `layout.ts`, the seeded patchwork of plots, ways and plantings,
 * `land.ts`, which sets many side by side, `voxels.ts`, the block trees and bushes,
 * and `fills.ts`, the Nalee lines of
 * each plot and road (with the marigold field's blossoms, the speckled field's flecks, the patchy field's tints, and which plots
 * `patches.ts` gives them), and `gestures.ts`, which moves the view (on a stand-in canvas).
 * Run: `npx tsx scripts/punjab-fields-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import Random from 'canvas-sketch-util/random';

import { clipDomain, makeDomain } from '../src/sketches/nalee/domain';
import { buildFill, plotFillSpec, roadStretches } from '../src/sketches/punjab-fields/fills';
import type { Fill, FillSpec } from '../src/sketches/punjab-fields/fills';
import { attachGestures } from '../src/sketches/punjab-fields/gestures';
import type { View } from '../src/sketches/punjab-fields/gestures';
import { createLand } from '../src/sketches/punjab-fields/land';
import type { Land, LandTile } from '../src/sketches/punjab-fields/land';
import {
  createFieldLayout,
  createTiltedLattice,
  plotPolygon,
} from '../src/sketches/punjab-fields/layout';
import type {
  FieldLayout,
  LatticeRect,
  PlantingKind,
  Plot,
  PlotKind,
  WayKind,
} from '../src/sketches/punjab-fields/layout';
import { lineFit, plantSize, ZOOM } from '../src/sketches/punjab-fields/zoom';
import { blockShapes, blockUnit } from '../src/sketches/punjab-fields/overlays';
import {
  fieldPalette,
  fieldsPalette,
  marigoldFieldPalette,
  marigoldPlot,
  marigoldPlots,
  patchyPlot,
  speckledPlot,
} from '../src/sketches/punjab-fields/palette';
import type { FieldPalette } from '../src/sketches/punjab-fields/palette';
import { PATCHY_SHARE, plotPatches, SPECKLED_SHARE } from '../src/sketches/punjab-fields/patches';
import {
  EDGE,
  grownTo,
  rasterise,
  rasteriseShadow,
  TONES,
} from '../src/sketches/punjab-fields/voxels';
import type { VoxelPlant } from '../src/sketches/punjab-fields/voxels';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const TILT = (35 * Math.PI) / 180;
const CANVAS = 1080;
const lattice = createTiltedLattice({ width: CANVAS, height: CANVAS, cell: 4, tilt: TILT });
const SEEDS = Array.from({ length: 40 }, (_, i) => `punjab-${i}`);
const layouts = SEEDS.map((seed) =>
  createFieldLayout({ seed, cols: lattice.cols, rows: lattice.rows }),
);

/** Runs a check on every seed, naming the seed that fails. */
function everyLayout(check: (layout: FieldLayout) => void) {
  layouts.forEach((layout, i) => {
    try {
      check(layout);
    } catch (error) {
      console.error(`seed ${SEEDS[i]}`);
      throw error;
    }
  });
}

const area = (r: LatticeRect) => r.w * r.h;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => sum(values) / values.length;
const aspect = (r: LatticeRect) => Math.max(r.w, r.h) / Math.min(r.w, r.h);
const overlaps = (a: LatticeRect, b: LatticeRect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const strictlyInside = (r: LatticeRect, x: number, y: number) =>
  x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
const onEdge = (r: LatticeRect, x: number, y: number) =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h && !strictlyInside(r, x, y);

console.log('tilted lattice');

test('the lattice covers every canvas corner at any tilt, with square cells', () => {
  for (const tilt of [0, 0.3, TILT, Math.PI / 2, 2.5, -TILT]) {
    const { cols, rows, toWorld } = createTiltedLattice({
      width: 1080,
      height: 720,
      cell: 8,
      tilt,
    });
    const [ox, oy] = toWorld(0, 0);
    const [ax, ay] = toWorld(1, 0);
    const [bx, by] = toWorld(0, 1);
    const [ux, uy, vx, vy] = [ax - ox, ay - oy, bx - ox, by - oy];
    assert.ok(Math.abs(Math.hypot(ux, uy) - 8) < 1e-9 && Math.abs(Math.hypot(vx, vy) - 8) < 1e-9);
    for (const [cx, cy] of [
      [0, 0],
      [1080, 0],
      [1080, 720],
      [0, 720],
    ]) {
      const x = ((cx - ox) * ux + (cy - oy) * uy) / 64;
      const y = ((cx - ox) * vx + (cy - oy) * vy) / 64;
      assert.ok(x >= -1e-9 && x <= cols + 1e-9 && y >= -1e-9 && y <= rows + 1e-9);
    }
  }
});

console.log('plots and ways');

test('every plot and way is an integer rectangle inside the lattice bounds', () => {
  everyLayout(({ plots, ways, cols, rows }) => {
    for (const r of [...plots, ...ways]) {
      assert.ok([r.x, r.y, r.w, r.h].every(Number.isInteger));
      assert.ok(r.w > 0 && r.h > 0);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= cols && r.y + r.h <= rows);
    }
  });
});

test('plots and ways never overlap, and together tile the lattice', () => {
  everyLayout(({ plots, ways, cols, rows }) => {
    const all = [...plots, ...ways];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b))));
    assert.equal(sum(all.map(area)), cols * rows);
  });
});

test('roads are wider than laneways, and both kinds appear', () => {
  everyLayout(({ ways }) => {
    const widths = (kind: WayKind) =>
      ways.filter((w) => w.kind === kind).map((w) => (w.along === 'x' ? w.h : w.w));
    const [roads, laneways] = [widths('road'), widths('laneway')];
    assert.ok(roads.length > 0 && laneways.length > 0);
    assert.ok(Math.min(...roads) > Math.max(...laneways));
  });
});

test('plots vary in size and aspect, with long thin strips and shared bunds', () => {
  everyLayout(({ plots }) => {
    const areas = plots.map(area);
    assert.ok(Math.max(...areas) > 3 * Math.min(...areas), 'sizes vary');
    assert.ok(plots.filter((p) => aspect(p) >= 4).length >= 3, 'has strips');
    assert.ok(
      plots.some((p) => aspect(p) < 1.6),
      'has squarish plots',
    );
    const shared = plots.some((a) =>
      plots.some((b) => a.x + a.w === b.x && a.y < b.y + b.h && b.y < a.y + a.h),
    );
    assert.ok(shared, 'some neighbours share an edge');
  });
});

test('clipping a Nalee domain per plot never gives two plots the same node', () => {
  const { plots, cols, rows } = layouts[0];
  const domain = makeDomain([cols, rows], lattice.toWorld);
  const seen = new Set<string>();
  for (const plot of plots) {
    const nodes = clipDomain(domain, plotPolygon(plot));
    assert.equal(nodes.length, (plot.w - 1) * (plot.h - 1));
    for (const node of nodes) {
      assert.ok(strictlyInside(plot, node.x, node.y));
      assert.ok(!seen.has(node.id));
      seen.add(node.id);
    }
  }
});

console.log('kinds');

test('green is the clear majority by count and area, crop and earth both appear', () => {
  everyLayout(({ plots }) => {
    const share = (kind: PlotKind, weight: (r: LatticeRect) => number) =>
      sum(plots.filter((p) => p.kind === kind).map(weight)) / sum(plots.map(weight));
    const count = () => 1;
    assert.ok(share('green', count) > 0.55 && share('green', area) > 0.55);
    assert.ok(share('crop', count) > share('earth', count));
    const earth = share('earth', count);
    assert.ok(earth > 0.05 && earth < 0.15, `earth share ${earth}`);
  });
});

test('same-kind plots sit together more often than a random assignment would', () => {
  const excess = layouts.map(({ plots }) => {
    const pairs = plots.flatMap((a, i) =>
      plots.slice(i + 1).flatMap((b) => {
        const touch = a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
        return touch ? [a.kind === b.kind ? 1 : 0] : [];
      }),
    );
    const n = plots.length;
    const kinds: PlotKind[] = ['green', 'crop', 'earth'];
    const expected = sum(
      kinds.map((k) => {
        const c = plots.filter((p) => p.kind === k).length;
        return (c * (c - 1)) / (n * (n - 1));
      }),
    );
    return mean(pairs) - expected;
  });
  assert.ok(mean(excess) > 0.1, `mean excess ${mean(excess).toFixed(3)}`);
});

console.log('plantings');

test('plantings are distinct lattice points in bounds, outside every plot interior', () => {
  everyLayout(({ plots, plantings, cols, rows }) => {
    assert.equal(new Set(plantings.map((p) => `${p.x},${p.y}`)).size, plantings.length);
    for (const { x, y } of plantings) {
      assert.ok(Number.isInteger(x) && Number.isInteger(y));
      assert.ok(x >= 0 && y >= 0 && x <= cols && y <= rows);
      assert.ok(!plots.some((p) => strictlyInside(p, x, y)), `${x},${y} inside a plot`);
    }
  });
});

test('every planting stands on a plot edge, along the site it names', () => {
  everyLayout(({ plots, ways, plantings }) => {
    for (const { kind, site, x, y } of plantings) {
      const edges = plots.filter((p) => onEdge(p, x, y));
      assert.ok(edges.length > 0, `${kind} at ${x},${y} is on an edge`);
      if (site === 'bund') {
        assert.ok(edges.length > 1, `${x},${y} is between plots`);
      } else if (site === 'corner') {
        const near = edges.some((p) =>
          plotPolygon(p, 0).some(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) <= 4),
        );
        assert.ok(near, `${x},${y} is near a corner`);
      } else {
        assert.ok(
          ways.some((w) => w.kind === site && onEdge(w, x, y)),
          `${x},${y} on a ${site}`,
        );
      }
    }
  });
});

test('trees keep apart, and a way has a row on one side only', () => {
  everyLayout(({ ways, plantings }) => {
    const trees = plantings.filter((p) => p.kind === 'tree');
    trees.forEach((a, i) =>
      trees.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 6)),
    );
    for (const way of ways) {
      const across = plantings
        .filter((p) => p.site === way.kind && onEdge(way, p.x, p.y))
        // Not at its ends, where it meets another way.
        .filter((p) =>
          way.along === 'x'
            ? p.x > way.x && p.x < way.x + way.w
            : p.y > way.y && p.y < way.y + way.h,
        )
        .map((p) => (way.along === 'x' ? p.y : p.x));
      assert.ok(new Set(across).size <= 1);
    }
  });
});

test('plantings are few by default: some trees and bushes, most boundaries empty', () => {
  everyLayout(({ plantings }) => {
    const count = (kind: PlantingKind) => plantings.filter((p) => p.kind === kind).length;
    assert.ok(count('tree') >= 15 && count('tree') <= 45, `${count('tree')} trees`);
    assert.ok(count('bush') >= 5 && count('bush') <= 45, `${count('bush')} bushes`);
  });
  for (const site of ['road', 'laneway', 'bund', 'corner']) {
    assert.ok(
      layouts.some(({ plantings }) => plantings.some((p) => p.site === site)),
      `some at a ${site}`,
    );
  }
});

test('plantingDensity dials the plantings from none up and never moves a plot or way', () => {
  for (const seed of SEEDS.slice(0, 8)) {
    const [none, few, many] = [0, 0.06, 0.3].map((plantingDensity) =>
      createFieldLayout({ seed, cols: lattice.cols, rows: lattice.rows, plantingDensity }),
    );
    assert.equal(none.plantings.length, 0);
    assert.ok(many.plantings.length > 2 * few.plantings.length);
    for (const { plots, ways } of [few, many]) {
      assert.deepEqual(plots, none.plots);
      assert.deepEqual(ways, none.ways);
    }
  }
});

console.log('determinism');

test('the same seed gives the same layout, whatever else is drawn; another seed differs', () => {
  const make = (seed: string) =>
    JSON.stringify(createFieldLayout({ seed, cols: lattice.cols, rows: lattice.rows }));
  const first = make('wheat');
  make('mustard');
  assert.equal(make('wheat'), first);
  assert.notEqual(make('mustard'), first);
});

test('small and oblong lattices still give a valid layout', () => {
  for (const [cols, rows] of [
    [10, 10],
    [40, 12],
    [12, 90],
    [300, 60],
  ]) {
    const { plots, ways } = createFieldLayout({ seed: 'small', cols, rows });
    assert.ok(plots.length > 0);
    assert.equal(sum([...plots, ...ways].map(area)), cols * rows);
  }
});

console.log('fills');

const COLORS = ['#111', '#222'];
const [{ plots: somePlots, ways: someWays }] = layouts;
/** A few plots of each kind, and the stretches of one road. */
const fillSpecs: FillSpec[] = [
  ...(['green', 'crop', 'earth'] as PlotKind[]).flatMap((kind) =>
    somePlots
      .filter((plot) => plot.kind === kind)
      .slice(0, 3)
      .map((plot) => plotFillSpec(plot, SEEDS[0], COLORS)),
  ),
  ...someWays
    .filter((way) => way.kind === 'road')
    .slice(0, 1)
    .flatMap((road) => roadStretches(road, SEEDS[0], COLORS).map(({ spec }) => spec)),
];

test('a fill depends on its own spec only, not on the order or what else is drawn', () => {
  const forwards = fillSpecs.map(buildFill);
  const backwards = [...fillSpecs].reverse().map((spec) => {
    Random.value();
    return buildFill(spec);
  });
  assert.deepEqual(backwards.reverse(), forwards);
  // A worker sends specs and fills as plain data.
  assert.deepEqual(structuredClone(forwards), forwards);
});

test('plots of the same size in another place or under another seed are filled differently', () => {
  const plot = { ...somePlots[0], x: 0, y: 0, w: 30, h: 20 };
  const fill = (x: number, seed: string) => buildFill(plotFillSpec({ ...plot, x }, seed, COLORS));
  assert.notDeepEqual(fill(50, 'wheat'), fill(0, 'wheat'));
  assert.notDeepEqual(fill(0, 'mustard'), fill(0, 'wheat'));
});

/** Every lattice node the lines of a spec pass through, counted in lattice steps. */
function nodesOf(spec: FillSpec, { lines }: Fill = buildFill(spec)): string[] {
  const [stepX, stepY] =
    spec.kind === 'road'
      ? [spec.spacing, spec.spacing]
      : [spec.w / spec.columns, spec.h / spec.rows];
  return lines.flatMap(({ points }) => {
    const at = (i: number) => [points[2 * i] / stepX, points[2 * i + 1] / stepY];
    const nodes = [at(0)];
    for (let i = 1; i < points.length / 2; i++) {
      const [[ax, ay], [bx, by]] = [at(i - 1), at(i)];
      const steps = Math.round(Math.abs(bx - ax) + Math.abs(by - ay));
      for (let j = 1; j <= steps; j++) {
        nodes.push([ax + ((bx - ax) * j) / steps, ay + ((by - ay) * j) / steps]);
      }
    }
    return nodes.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
  });
}

const FITS = [ZOOM.min, 0.4, 0.75, 1, 1.4, ZOOM.max].map((zoom) => lineFit(zoom).spacing);
const ROADS = layouts[0].ways.filter((way) => way.kind === 'road');

test('at any zoom, green, crop and road lines pass once through every node inside', () => {
  const nodeCount = (spec: FillSpec) =>
    spec.kind === 'road' ? spec.columns * spec.rows : (spec.columns - 1) * (spec.rows - 1);
  for (const spacing of FITS) {
    const plots = (['green', 'crop'] as PlotKind[]).flatMap((kind) =>
      somePlots.filter((plot) => plot.kind === kind).slice(0, 3),
    );
    const specs = [
      ...plots.map((plot) => plotFillSpec(plot, SEEDS[0], COLORS, spacing)),
      ...roadStretches(ROADS[0], SEEDS[0], COLORS, spacing).map(({ spec }) => spec),
    ];
    for (const spec of specs) {
      const nodes = nodesOf(spec);
      assert.equal(nodes.length, nodeCount(spec));
      assert.equal(new Set(nodes).size, nodeCount(spec));
    }
  }
});

test('every plot keeps at least one line, inside its edges, however wide the spacing', () => {
  for (const spacing of [...FITS, 40]) {
    for (const plot of somePlots.filter(({ w, h }) => w * h < 900)) {
      const { lines } = buildFill(plotFillSpec(plot, SEEDS[0], COLORS, spacing));
      assert.ok(lines.length > 0);
      for (const { points } of lines) {
        points.forEach((v, i) => assert.ok(v > 0 && v < (i % 2 === 0 ? plot.w : plot.h)));
      }
    }
  }
});

test('a finer spacing fills the same plot with more lines of the same weight', () => {
  const plot = somePlots[0];
  const specs = [1, 0.5].map((spacing) => plotFillSpec(plot, SEEDS[0], COLORS, spacing));
  const [coarse, fine] = specs.map(buildFill);
  assert.equal(fine.weight, coarse.weight);
  assert.ok(Math.abs(fine.step - coarse.step / 2) < 1e-9);
  assert.equal(nodesOf(specs[1], fine).length, (2 * plot.w - 1) * (2 * plot.h - 1));
});

test('a few wide furrows leave the same margin on both sides', () => {
  for (let h = 14; h < 60; h++) {
    const plot: Plot = { kind: 'earth', x: 0, y: 0, w: 60, h };
    const spec = plotFillSpec(plot, 'wheat', COLORS, FITS[0]);
    assert.ok(spec.rows >= 10 || spec.rows % 2 === 0, `${spec.rows} rows in ${h}`);
  }
});

test('lines are as planned at zoom 1, and denser and finer the farther out', () => {
  const { spacing, coverage } = lineFit(1);
  assert.deepEqual([spacing, coverage, plantSize(1)], [1, 1, 1]);
  /** Line and gap widths on the canvas, for lines that cover `weight` of their spacing at zoom 1. */
  const onCanvas = (zoom: number, weight: number) => {
    const fit = lineFit(zoom);
    const line = weight * fit.coverage * fit.spacing * zoom;
    return { line, gap: fit.spacing * zoom - line, least: fit.leastWidth * zoom };
  };
  for (const weight of [0.42, 0.84]) {
    let before = onCanvas(ZOOM.min, weight);
    assert.ok(before.gap > 0 && before.line >= before.least);
    for (let zoom = ZOOM.min + 0.01; zoom <= ZOOM.max; zoom += 0.01) {
      const now = onCanvas(zoom, weight);
      const [lineGrowth, gapGrowth] = [now.line / before.line, now.gap / before.gap];
      assert.ok(lineGrowth > 1 && gapGrowth > lineGrowth, `at ${zoom}`);
      // Far less than the plots, and no jumps: only the number of lines goes in steps.
      assert.ok(lineGrowth < zoom / (zoom - 0.01) && gapGrowth < 1.1);
      before = now;
    }
  }
});

test('zoomed all the way out, the smallest plot still has a full fill', () => {
  const smallest = [...somePlots].sort((a, b) => area(a) - area(b))[0];
  const spec = plotFillSpec({ ...smallest, kind: 'green' }, SEEDS[0], COLORS, FITS[0]);
  assert.ok(nodesOf(spec).length >= 30, `${nodesOf(spec).length} nodes`);
});

test('the stretches of a road share one lattice and leave no gap between them', () => {
  everyLayout(({ ways }) => {
    const roads = ways.filter((way) => way.kind === 'road');
    for (const [road, spacing] of roads.flatMap((way) => FITS.map((fit) => [way, fit] as const))) {
      const usual = roadStretches(road, 'wheat', COLORS);
      const stretches = roadStretches(road, 'wheat', COLORS, spacing);
      // A stretch is the same one at every zoom.
      assert.deepEqual(
        stretches.map(({ spec }) => spec.seed),
        usual.map(({ spec }) => spec.seed),
      );
      const [at, size] = road.along === 'x' ? (['x', 'w'] as const) : (['y', 'h'] as const);
      stretches.forEach((stretch, i) => {
        const before = stretches[i - 1];
        if (before) {
          const step = stretch[at] - (before[at] + before[size]);
          assert.ok(Math.abs(step - stretch.spec.spacing) < 1e-9);
        }
        assert.ok(stretch.x > road.x && stretch.x + stretch.w < road.x + road.w);
        assert.ok(stretch.y > road.y && stretch.y + stretch.h < road.y + road.h);
      });
      assert.equal(new Set(stretches.map(({ spec }) => spec.seed)).size, stretches.length);
    }
  });
});

console.log('land');

const { cols: COLS, rows: ROWS } = lattice;
const makeLand = (seed = 'wheat') => createLand({ seed, cols: COLS, rows: ROWS });
/** The area `size` cells each way from a point. */
const around = (x: number, y: number, size = 10): LatticeRect => ({
  x: x - size,
  y: y - size,
  w: 2 * size,
  h: 2 * size,
});
/** Bounds about two tiles out from the origin on every side. */
const WIDE = around(COLS / 2, ROWS / 2, 2 * COLS);
/** A tile's plots and ways, on the land's lattice. */
const onLand = ({ x, y, layout }: LandTile): LatticeRect[] =>
  [...layout.plots, ...layout.ways].map((r) => ({ ...r, x: x + r.x, y: y + r.y }));

test('the tile at the origin is the plan of the bare seed, with roads added past its edge', () => {
  const [tile, ...others] = makeLand().tilesIn({ x: 0, y: 0, w: COLS, h: ROWS });
  const plan = createFieldLayout({ seed: 'wheat', cols: COLS, rows: ROWS });
  assert.equal(others.length, 0);
  assert.deepEqual([tile.x, tile.y, tile.seed], [0, 0, 'wheat']);
  assert.deepEqual(tile.layout.plots, plan.plots);
  assert.deepEqual(tile.layout.plantings, plan.plantings);
  assert.deepEqual(tile.layout.ways.slice(0, plan.ways.length), plan.ways);
  assert.equal(tile.layout.ways.length, plan.ways.length + 2);
});

test('plots and ways tile the land on both sides of the origin, with no overlaps or gaps', () => {
  const all = makeLand().tilesIn(WIDE).flatMap(onLand);
  const covered = all.map((r) => {
    const w = Math.min(r.x + r.w, WIDE.x + WIDE.w) - Math.max(r.x, WIDE.x);
    const h = Math.min(r.y + r.h, WIDE.y + WIDE.h) - Math.max(r.y, WIDE.y);
    return Math.max(0, w) * Math.max(0, h);
  });
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b))));
  assert.equal(sum(covered), area(WIDE));
});

test('no two tiles share a seed, so no two are alike', () => {
  const tiles = makeLand().tilesIn(WIDE);
  assert.ok(tiles.length > 12);
  assert.equal(new Set(tiles.map(({ seed }) => seed)).size, tiles.length);
  const plans = tiles.map(({ layout }) => JSON.stringify(layout.plots));
  assert.equal(new Set(plans).size, tiles.length);
});

test('a tile and its fills are the same whichever way it was reached, even once dropped', () => {
  const [farX, farY] = [3 * COLS, -2 * ROWS];
  const tileAt = (land: Land) => land.tilesIn(around(farX, farY, 1))[0];
  const firstFills = ({ seed, layout }: LandTile) =>
    layout.plots.slice(0, 3).map((plot) => buildFill(plotFillSpec(plot, seed, COLORS)));

  const direct = tileAt(makeLand());
  const land = makeLand();
  for (let i = 0; i <= 10; i++) land.tilesIn(around((farX * i) / 10, (farY * i) / 10, COLS));
  const wandered = tileAt(land);
  assert.deepEqual(wandered, direct);

  // Far enough to push it out.
  for (let i = 1; i <= 100; i++) land.tilesIn(around(farX, farY + i * ROWS));
  const back = tileAt(land);
  assert.notEqual(back, wandered, 'it was dropped');
  assert.deepEqual(back, direct);
  assert.deepEqual(firstFills(back), firstFills(direct));
});

/**
 * A stand-in canvas shown at half size, with the gestures on it. Points are given
 * on the canvas. `land` is what is under one, measured as the pan is.
 */
function gestureRig(reach = Infinity) {
  const page = new EventTarget();
  Object.assign(globalThis, { window: page });
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 10, top: 20, width: CANVAS / 2, height: CANVAS / 2 }),
  });
  let view: View = { pan: { x: 30, y: -50 }, zoom: 0.8 };
  // As the sketch does: the pan goes no farther than the reach.
  const within = (v: number) => Math.max(-reach, Math.min(reach, v));
  let frames: (() => void)[] = [];
  const detach = attachGestures(canvas as unknown as HTMLCanvasElement, {
    getSize: () => [CANVAS, CANVAS],
    getView: () => view,
    zoomRange: ZOOM,
    onView: ({ pan, zoom }) => (view = { pan: { x: within(pan.x), y: within(pan.y) }, zoom }),
    nextFrame: (callback) => frames.push(callback),
  });
  const send = (type: string, [x, y]: number[], more: object = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { clientX: 10 + x / 2, clientY: 20 + y / 2, button: 0, ...more });
    canvas.dispatchEvent(event);
    return event;
  };
  return {
    detach,
    view: () => view,
    land: ([x, y]: number[]) => [
      view.pan.x + (x - CANVAS / 2) / view.zoom,
      view.pan.y + (y - CANVAS / 2) / view.zoom,
    ],
    finger: (type: 'down' | 'move' | 'up' | 'cancel', pointerId: number, at: number[]) =>
      send(`pointer${type}`, at, { pointerId, pointerType: 'touch' }),
    mouse: (type: string, at: number[], more: object = {}) =>
      send(type, at, { pointerId: 1, pointerType: 'mouse', buttons: 1, ...more }),
    blur: () => page.dispatchEvent(new Event('blur')),
    wheel: (deltaY: number, ctrlKey: boolean, at: number[]) =>
      send('wheel', at, {
        deltaX: 0,
        deltaY,
        deltaMode: 0,
        ctrlKey,
        DOM_DELTA_LINE: 1,
        DOM_DELTA_PAGE: 2,
      }),
    scroll: (deltaX: number, deltaY: number, deltaMode = 0) =>
      send('wheel', [500, 500], {
        deltaX,
        deltaY,
        deltaMode,
        ctrlKey: false,
        DOM_DELTA_LINE: 1,
        DOM_DELTA_PAGE: 2,
      }),
    /** Draws a frame: runs what was asked for before it. Returns how many asked. */
    frame: () => {
      const due = frames;
      frames = [];
      due.forEach((callback) => callback());
      return due.length;
    },
    safari: (type: string, scale: number, at: number[]) => send(`gesture${type}`, at, { scale }),
  };
}

function assertNear(actual: number[], expected: number[]) {
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-6, `${actual} / ${expected}`));
}

test('one finger drags the land with it, and a cancelled touch leaves the view alone', () => {
  const { finger, land, view } = gestureRig();
  const held = land([200, 300]);
  finger('down', 1, [200, 300]);
  finger('move', 1, [420, 110]);
  assertNear(land([420, 110]), held);
  assert.equal(view().zoom, 0.8);
  const before = view();
  finger('cancel', 1, [0, 0]);
  finger('move', 1, [900, 900]);
  assert.deepEqual(view(), before);
});

test('a mouse drag ends when its button is no longer down, even if never told so', () => {
  type Rig = ReturnType<typeof gestureRig>;
  const endings: [string, (rig: Rig) => void][] = [
    ['no button held', ({ mouse }) => mouse('pointermove', [900, 900], { buttons: 0 })],
    ['only the right button held', ({ mouse }) => mouse('pointermove', [900, 900], { buttons: 2 })],
    ['pointercancel', ({ mouse }) => mouse('pointercancel', [900, 900])],
    ['lostpointercapture', ({ mouse }) => mouse('lostpointercapture', [900, 900])],
    ['the window loses focus', ({ blur }) => blur()],
  ];
  for (const [name, end] of endings) {
    const rig = gestureRig();
    const held = rig.land([200, 300]);
    rig.mouse('pointerdown', [200, 300]);
    rig.mouse('pointermove', [420, 110]);
    assertNear(rig.land([420, 110]), held);
    const before = rig.view();
    end(rig);
    rig.mouse('pointermove', [700, 600]);
    assert.deepEqual(rig.view(), before, name);
  }
});

test('only a plain press of the primary button starts a mouse drag', () => {
  for (const press of [{ button: 2, buttons: 2 }, { button: 1, buttons: 4 }, { ctrlKey: true }]) {
    const { mouse, view } = gestureRig();
    const before = view();
    mouse('pointerdown', [200, 300], press);
    mouse('pointermove', [420, 110]);
    assert.deepEqual(view(), before, JSON.stringify(press));
  }
});

test('a finger drags on whatever buttons it reports, and when the window loses focus', () => {
  const { finger, blur, land } = gestureRig();
  const held = land([200, 300]);
  finger('down', 1, [200, 300]);
  blur();
  finger('move', 1, [420, 110]);
  assertNear(land([420, 110]), held);
});

test('the land under two fingers stays under them as they spread and drift', () => {
  const { finger, land, view } = gestureRig();
  const held = [land([400, 500]), land([600, 500])];
  finger('down', 1, [400, 500]);
  finger('down', 2, [600, 500]);
  finger('move', 1, [350, 620]);
  finger('move', 2, [650, 620]);
  assertNear([view().zoom], [1.2]);
  assertNear(land([350, 620]), held[0]);
  assertNear(land([650, 620]), held[1]);
});

test('a pinch stops at the ends of the zoom, still about the fingers', () => {
  const { finger, land, view } = gestureRig();
  const held = land([500, 300]);
  finger('down', 1, [450, 300]);
  finger('down', 2, [550, 300]);
  finger('move', 1, [100, 300]);
  finger('move', 2, [900, 300]);
  assert.equal(view().zoom, ZOOM.max);
  assertNear(land([500, 300]), held);
  finger('move', 1, [499, 300]);
  finger('move', 2, [501, 300]);
  assert.equal(view().zoom, ZOOM.min);
  assertNear(land([500, 300]), held);
});

test('lifting either finger carries on as a drag, with no jump', () => {
  for (const [lifted, left, at] of [
    [1, 2, [700, 500]],
    [2, 1, [300, 500]],
  ] as [number, number, number[]][]) {
    const { finger, land, view } = gestureRig();
    finger('down', 1, [400, 500]);
    finger('down', 2, [600, 500]);
    finger('move', 1, [300, 500]);
    finger('move', 2, [700, 500]);
    const before = view();
    finger('up', lifted, [500, 500]);
    finger('move', left, at);
    assertNear([view().pan.x, view().pan.y], [before.pan.x, before.pan.y]);
    const held = land(at);
    finger('move', left, [at[0] + 40, at[1] - 70]);
    assertNear(land([at[0] + 40, at[1] - 70]), held);
    assert.equal(view().zoom, before.zoom);
  }
});

test('a trackpad pinch zooms about the pointer', () => {
  const { wheel, land, view } = gestureRig();
  const held = land([200, 900]);
  // Steps far finer than the slider's must add up.
  for (let i = 0; i < 100; i++) assert.ok(wheel(-0.2, true, [200, 900]).defaultPrevented);
  assertNear([view().zoom], [0.8 * Math.exp(0.2)]);
  assertNear(land([200, 900]), held);
  for (let i = 0; i < 20; i++) wheel(120, true, [200, 900]);
  assert.equal(view().zoom, ZOOM.min);
});

test('a two-finger scroll pans the way the page would scroll, once a frame, not the page', () => {
  const { scroll, frame, view } = gestureRig();
  const before = view();
  // The canvas is shown at half size: a screen pixel is two canvas units, and at zoom 0.8 that
  // is 2.5 units of land.
  for (let i = 0; i < 10; i++) {
    assert.ok(scroll(3, -2).defaultPrevented);
    assert.ok(scroll(1, 6).defaultPrevented);
  }
  assert.deepEqual(view(), before, 'nothing moves until the frame');
  assert.equal(frame(), 1, 'twenty events ask for one frame');
  assertNear([view().pan.x, view().pan.y], [30 + 40 * 2.5, -50 + 40 * 2.5]);
  assert.equal(view().zoom, 0.8);
  assert.equal(frame(), 0);
});

test('a scroll in lines or pages moves a sensible distance', () => {
  const lines = gestureRig();
  lines.scroll(0, 3, 1);
  lines.frame();
  assertNear([lines.view().pan.y], [-50 + (3 * 16 * 2) / 0.8]);
  const pages = gestureRig();
  pages.scroll(-1, 0, 2);
  pages.frame();
  assertNear([pages.view().pan.x], [30 - (0.9 * CANVAS) / 0.8]);
});

test('scrolling stops at the reach, and turns back at once', () => {
  const { scroll, frame, view } = gestureRig(400);
  for (let i = 0; i < 50; i++) {
    scroll(0, 400);
    frame();
  }
  assert.equal(view().pan.y, 400);
  scroll(0, -8);
  frame();
  assertNear([view().pan.y], [400 - 20]);
});

test('scroll and pinch alternate without a jump, and a drag starts from the scrolled view', () => {
  const { scroll, wheel, frame, mouse, land, view } = gestureRig();
  scroll(20, 0);
  // A pinch before the frame takes the scroll first, then zooms about the pointer.
  const held = [30 + 20 * 2.5 + (200 - CANVAS / 2) / 0.8, -50 + (900 - CANVAS / 2) / 0.8];
  wheel(-10, true, [200, 900]);
  assertNear(land([200, 900]), held);
  assert.equal(frame(), 1);
  const zoomed = view();
  frame();
  assert.deepEqual(view(), zoomed, 'the scroll is not applied twice');
  scroll(0, 10);
  const grab = [land([300, 300])[0], land([300, 300])[1] + (10 * 2) / zoomed.zoom];
  mouse('pointerdown', [300, 300]);
  mouse('pointermove', [350, 360]);
  assertNear(land([350, 360]), grab);
});

test("Safari's pinch zooms about the pointer, but not on top of the fingers' own", () => {
  const { safari, finger, land, view, detach } = gestureRig();
  const held = land([700, 200]);
  safari('start', 1, [700, 200]);
  safari('change', 1.2, [700, 200]);
  assert.ok(safari('change', 1.5, [700, 200]).defaultPrevented);
  safari('end', 1.5, [700, 200]);
  assertNear([view().zoom], [1.2]);
  assertNear(land([700, 200]), held);

  finger('down', 1, [400, 500]);
  finger('down', 2, [600, 500]);
  const before = view();
  safari('start', 1, [500, 500]);
  safari('change', 1.4, [500, 500]);
  assert.deepEqual(view(), before);

  detach();
  finger('move', 1, [100, 100]);
  assert.deepEqual(view(), before);
});

// --- Marigold field (palette.ts, fills.ts, patches.ts) ---

console.log('marigold field');

/** The pale yellow on Caramel Essence crop that the marigold field replaces in Fields. */
const PALE_ON_TAN = fieldPalette.plots.crop[1];
/** Every plot of the land around the start of Fields' default seed, as Fields colours it. */
const fieldsPlots = (palette: FieldPalette, seed = 'punjab') =>
  createLand({ seed, cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .flatMap((tile) => plotPatches(tile, lattice.toWorld, palette));
const isMarigold = (patch: { underlay?: string }) => patch.underlay === marigoldPlot.underlay;

test('Weave and Irrigation keep the pale yellow on Caramel Essence crop', () => {
  assert.deepEqual(PALE_ON_TAN, {
    underlay: '#DFB269',
    lines: ['#EEF9A9', '#E4E561'],
  });
});

test('Fields never draws the pale yellow on Caramel Essence crop', () => {
  const crops = marigoldFieldPalette().plots.crop;
  assert.ok(crops.every(({ underlay }) => underlay !== PALE_ON_TAN.underlay));
  const patches = fieldsPlots(marigoldFieldPalette());
  // Its yellow lines still run on another crop's green: it is the pair that goes.
  assert.ok(patches.some(({ wanted }) => wanted.spec.colors === fieldPalette.plots.crop[2].lines));
  patches.forEach(({ underlay }) => assert.notEqual(underlay, PALE_ON_TAN.underlay));
});

test('the marigold field is only new to Fields, in no other colours', () => {
  const { green, earth, crop } = marigoldFieldPalette().plots;
  assert.deepEqual([green, earth], [fieldPalette.plots.green, fieldPalette.plots.earth]);
  assert.deepEqual(crop, [fieldPalette.plots.crop[0], marigoldPlot, fieldPalette.plots.crop[2]]);
  const used = new Set([
    marigoldPlot.underlay,
    ...marigoldPlot.lines,
    ...(marigoldPlot.blossoms ?? []),
  ]);
  assert.deepEqual([...used].sort(), ['#504813', '#AF8C2E', '#ECE65A']);
});

test('marigold plots exist for the default seed, exactly where the pale crop was', () => {
  const before = fieldsPlots(fieldPalette);
  const after = fieldsPlots(marigoldFieldPalette());
  assert.equal(after.length, before.length);
  const wasPale = before.map(({ underlay, wanted }) =>
    underlay === PALE_ON_TAN.underlay && wanted.spec.kind !== 'road'
      ? wanted.spec.colors === PALE_ON_TAN.lines
      : false,
  );
  const marigold = after.map(isMarigold);
  assert.ok(marigold.filter(Boolean).length > 0, 'some marigold plots');
  assert.deepEqual(marigold, wasPale);
  // Every other plot is coloured as before, and has no blossoms.
  after.forEach((patch, i) => {
    if (marigold[i]) return;
    assert.equal(patch.underlay, before[i].underlay);
    assert.deepEqual(patch.wanted.spec, before[i].wanted.spec);
  });
});

test('marigold B is Quince and Walking on Sunshine with Matcha Mecha on Ficus, no sky blues', () => {
  const { B } = marigoldPlots;
  const used = new Set([B.underlay, ...B.lines, ...(B.blossoms ?? [])]);
  assert.deepEqual([...used].sort(), ['#345536', '#99AD70', '#DAD061', '#EFF59A']);
  assert.equal(B.underlay, '#345536');
});

/** A spec with its colours left out. */
const withoutColours = (spec: FillSpec) => {
  const { colors: _, ...rest } = spec;
  return { ...rest, blossoms: undefined };
};

test('the marigold switch changes the marigold plots only, and leaves every other plot as it was', () => {
  const [a, b] = (['A', 'B'] as const).map((colouring) =>
    fieldsPlots(marigoldFieldPalette(colouring)),
  );
  assert.equal(a.length, b.length);
  let marigolds = 0;
  a.forEach((patch, i) => {
    const other = b[i];
    if (isMarigold(patch)) {
      marigolds++;
      assert.equal(other.underlay, marigoldPlots.B.underlay);
      assert.notDeepEqual(other.wanted.spec, patch.wanted.spec);
      // The same place, size and seed: only the colours differ.
      assert.deepEqual(withoutColours(other.wanted.spec), withoutColours(patch.wanted.spec));
      return;
    }
    assert.equal(other.underlay, patch.underlay);
    assert.deepEqual(other.wanted.spec, patch.wanted.spec);
  });
  assert.ok(marigolds > 0);
  assert.equal(b.filter((patch) => patch.underlay === marigoldPlots.B.underlay).length, marigolds);
});

const marigoldSpecs = (spacing: number) =>
  fieldsPlots(marigoldFieldPalette())
    .filter(isMarigold)
    .slice(0, 6)
    .map((patch) => patch.fitAt(spacing).spec);

test('a marigold plot is thick with blossoms, and the same seed gives the same ones', () => {
  for (const spec of marigoldSpecs(1)) {
    const fill = buildFill(spec);
    const count = sum((fill.blossoms ?? []).map(({ opens }) => opens.length));
    // About one or more per node the lines pass through.
    assert.ok(count >= 0.8 * nodesOf(spec, fill).length, `${count} blossoms`);
    Random.value();
    assert.deepEqual(buildFill(spec), fill);
    assert.deepEqual(structuredClone(fill), fill);
    // The lines are the same as they would be with no blossoms.
    const { blossoms: _, ...lines } = fill;
    assert.deepEqual(buildFill({ ...spec, blossoms: undefined }), lines);
  }
});

test('blossoms stay inside their plot and open along their line, at any zoom', () => {
  for (const spacing of FITS) {
    for (const spec of marigoldSpecs(spacing)) {
      if (spec.kind === 'road') continue;
      const fill = buildFill(spec);
      assert.ok(fill.blossoms && fill.blossoms.length > 0);
      for (const { points, opens } of fill.blossoms) {
        assert.equal(points.length, 2 * opens.length);
        opens.forEach((open) => assert.ok(open >= 0 && open <= 1));
        // Clear of the edge by a half step, more than a blossom's half width.
        const margin = fill.step / 2;
        points.forEach((v, i) => {
          const side = i % 2 === 0 ? spec.w : spec.h;
          assert.ok(v > margin && v < side - margin, `${v} in ${side}`);
        });
      }
    }
  }
});

test('zoomed out, blossoms are packed closer on the canvas, as the lines are', () => {
  /** Blossoms of each plot per unit of canvas area, at a zoom. */
  const density = (zoom: number) =>
    marigoldSpecs(lineFit(zoom).spacing).map((spec) => {
      const count = sum((buildFill(spec).blossoms ?? []).map(({ opens }) => opens.length));
      return count / (spec.kind === 'road' ? 1 : spec.w * spec.h * zoom ** 2);
    });
  const [near, far] = [density(1), density(ZOOM.min)];
  near.forEach((atOne, i) => assert.ok(far[i] > 2 * atOne, `${far[i]} against ${atOne}`));
});

// --- Speckled field (palette.ts, fills.ts, patches.ts) ---

console.log('speckled field');

/** Varun's ten greens for speckled and patchy fields. */
const TEN_GREENS = [
  '#163527',
  '#2A4411',
  '#2C521D',
  '#405316',
  '#44671E',
  '#5F7727',
  '#6F8934',
  '#8B9B40',
  '#C4D479',
  '#E4F69F',
];
const isSpeckled = (patch: { underlay?: string; wanted: { spec: FillSpec } }) =>
  patch.wanted.spec.kind !== 'road' && !!patch.wanted.spec.speckle;
const fleckCount = ({ blossoms }: Fill) => sum((blossoms ?? []).map(({ opens }) => opens.length));

test("the speckled field is Fields only, in Varun's ten greens and nothing else", () => {
  assert.equal(fieldPalette.speckled, undefined);
  assert.equal(marigoldFieldPalette().speckled, undefined);
  (['A', 'B'] as const).forEach((colouring) =>
    assert.equal(fieldsPalette(colouring).speckled, speckledPlot),
  );
  const used = [
    speckledPlot.underlay,
    ...speckledPlot.lines,
    ...(speckledPlot.blossoms ?? []),
    speckledPlot.speckle?.shade ?? '',
  ];
  used.forEach((color) => assert.ok(TEN_GREENS.includes(color), color));
  // The brightest fleck is the rarest.
  const share = (color: string) => speckledPlot.blossoms!.filter((c) => c === color).length;
  assert.ok(share('#E4F69F') < share('#C4D479') && share('#C4D479') < share('#8B9B40'));
});

const marigoldOnly = fieldsPlots(marigoldFieldPalette());
/** Fields with its speckled plots but not its patchy ones. */
const withSpeckles = fieldsPlots({ ...fieldsPalette(), patchy: undefined });

test('about one green plot in six is speckled, and every other plot is as it was', () => {
  assert.equal(withSpeckles.length, marigoldOnly.length);
  const greens = withSpeckles.filter(({ kind }) => kind === 'green');
  const speckled = withSpeckles.filter(isSpeckled);
  assert.ok(speckled.every(({ kind }) => kind === 'green'));
  const share = speckled.length / greens.length;
  assert.ok(Math.abs(share - SPECKLED_SHARE) < 0.06, `${speckled.length} of ${greens.length}`);
  withSpeckles.forEach((patch, i) => {
    if (isSpeckled(patch)) {
      assert.equal(patch.underlay, speckledPlot.underlay);
      return;
    }
    assert.equal(patch.underlay, marigoldOnly[i].underlay);
    assert.deepEqual(patch.wanted.spec, marigoldOnly[i].wanted.spec);
  });
  // The same plots, whichever tile was made first, and with patchy plots too.
  assert.deepEqual(fieldsPlots(fieldsPalette()).map(isSpeckled), withSpeckles.map(isSpeckled));
});

const speckledSpecs = (spacing: number) =>
  withSpeckles
    .filter(isSpeckled)
    .slice(0, 8)
    .map((patch) => patch.fitAt(spacing).spec);

test('flecks are the same for the same seed, and leave the lines as they were', () => {
  for (const spec of speckledSpecs(1)) {
    const fill = buildFill(spec);
    assert.ok(fleckCount(fill) > 0);
    Random.value();
    assert.deepEqual(buildFill(spec), fill);
    assert.deepEqual(structuredClone(fill), fill);
    const { blossoms: _, ...lines } = fill;
    assert.deepEqual(buildFill({ ...spec, blossoms: undefined, speckle: undefined }), lines);
  }
});

test('flecks stay inside their plot at any zoom', () => {
  for (const spacing of FITS) {
    for (const spec of speckledSpecs(spacing)) {
      if (spec.kind === 'road') continue;
      const fill = buildFill(spec);
      const margin = fill.step / 2;
      for (const { points, opens } of fill.blossoms ?? []) {
        assert.equal(points.length, 2 * opens.length);
        points.forEach((v, i) => {
          const side = i % 2 === 0 ? spec.w : spec.h;
          assert.ok(v > margin && v < side - margin, `${v} in ${side}`);
        });
      }
    }
  }
});

test('flecks are thick in parts of a plot and nearly gone in others', () => {
  /** Flecks per node in blocks of the plot about eight cells square. */
  const BLOCK = 8;
  let varied = 0;
  const specs = speckledSpecs(1).filter((spec) => spec.w * spec.h >= 4 * BLOCK * BLOCK);
  assert.ok(specs.length > 0, 'some large speckled plots');
  for (const spec of specs) {
    if (spec.kind === 'road') continue;
    const fill = buildFill(spec);
    const key = (x: number, y: number) => `${Math.floor(x / BLOCK)},${Math.floor(y / BLOCK)}`;
    const nodes = new Map<string, number>();
    nodesOf(spec, fill).forEach((node) => {
      const [x, y] = node.split(',').map(Number);
      const k = key(x * (spec.w / spec.columns), y * (spec.h / spec.rows));
      nodes.set(k, (nodes.get(k) ?? 0) + 1);
    });
    const flecks = new Map<string, number>();
    fill.blossoms
      ?.filter(({ color }) => color !== speckledPlot.speckle?.shade)
      .forEach(({ points }) => {
        for (let i = 0; i < points.length; i += 2) {
          const k = key(points[i], points[i + 1]);
          flecks.set(k, (flecks.get(k) ?? 0) + 1);
        }
      });
    const rates = [...nodes]
      .filter(([, count]) => count >= 20)
      .map(([k, count]) => (flecks.get(k) ?? 0) / count);
    if (rates.length >= 3 && Math.max(...rates) > 0.35 && Math.min(...rates) < 0.12) varied++;
  }
  assert.ok(varied >= specs.length / 2, `${varied} of ${specs.length} plots vary`);
});

test('a speckled plot has far fewer marks than a marigold field', () => {
  const perNode = (specs: FillSpec[]) =>
    sum(specs.map((spec) => fleckCount(buildFill(spec)))) /
    sum(specs.map((spec) => nodesOf(spec).length));
  const [speckles, blossoms] = [perNode(speckledSpecs(1)), perNode(marigoldSpecs(1))];
  assert.ok(speckles < 0.5 * blossoms, `${speckles} against ${blossoms} per node`);
});

test('zoomed out, flecks are packed closer on the canvas, as the lines are', () => {
  const density = (zoom: number) =>
    speckledSpecs(lineFit(zoom).spacing).map((spec) =>
      spec.kind === 'road' ? 0 : fleckCount(buildFill(spec)) / (spec.w * spec.h * zoom ** 2),
    );
  const [near, far] = [density(1), density(ZOOM.min)];
  near.forEach((atOne, i) => assert.ok(far[i] > 2 * atOne, `${far[i]} against ${atOne}`));
});

// --- Patchy field (palette.ts, fills.ts, patches.ts) ---

console.log('patchy field');

const isPatchy = (patch: { wanted: { spec: FillSpec } }) =>
  patch.wanted.spec.kind !== 'road' && !!patch.wanted.spec.tints;
const speckledOnly = withSpeckles;
const withPatches = fieldsPlots(fieldsPalette());

test("the patchy field is Fields only, in Varun's ten greens and nothing else", () => {
  assert.equal(fieldPalette.patchy, undefined);
  assert.equal(marigoldFieldPalette().patchy, undefined);
  assert.equal(fieldsPalette('B').patchy, patchyPlot);
  [patchyPlot.underlay, ...patchyPlot.lines, ...(patchyPlot.tints ?? [])].forEach((color) =>
    assert.ok(TEN_GREENS.includes(color), color),
  );
});

test('about one plain green plot in eight is patchy, and every other plot is as it was', () => {
  assert.equal(withPatches.length, speckledOnly.length);
  const patchy = withPatches.filter(isPatchy);
  assert.ok(patchy.every(({ kind }) => kind === 'green'));
  // The speckled plots are the same ones, with or without patchy plots.
  assert.deepEqual(withPatches.map(isSpeckled), speckledOnly.map(isSpeckled));
  const plain = withPatches.filter(
    ({ kind }, i) => kind === 'green' && !isSpeckled(withPatches[i]),
  );
  const share = patchy.length / plain.length;
  assert.ok(Math.abs(share - PATCHY_SHARE) < 0.05, `${patchy.length} of ${plain.length}`);
  withPatches.forEach((patch, i) => {
    if (isPatchy(patch)) {
      assert.equal(patch.underlay, patchyPlot.underlay);
      return;
    }
    assert.equal(patch.underlay, speckledOnly[i].underlay);
    assert.deepEqual(patch.wanted.spec, speckledOnly[i].wanted.spec);
  });
});

const patchySpecs = (spacing: number) =>
  withPatches
    .filter(isPatchy)
    .slice(0, 8)
    .map((patch) => patch.fitAt(spacing).spec);

test('one or two tints per patchy plot, on whole plan cells inside it, whatever the zoom', () => {
  const atOne = patchySpecs(1);
  assert.ok(atOne.length > 0);
  for (const spacing of FITS) {
    patchySpecs(spacing).forEach((spec, i) => {
      if (spec.kind === 'road' || atOne[i].kind === 'road') return;
      const tints = spec.tints ?? [];
      assert.ok(tints.length === 1 || tints.length === 2);
      assert.deepEqual(tints, atOne[i].tints);
      tints.forEach(({ x, y, w, h, color }) => {
        [x, y, w, h].forEach((n) => assert.ok(Number.isInteger(n)));
        assert.ok(x >= 0 && y >= 0 && w >= 1 && h >= 1);
        assert.ok(x + w <= spec.w && y + h <= spec.h);
        assert.ok(patchyPlot.tints?.includes(color));
      });
    });
  }
});

test('tints recolour the lines inside them and leave the rest, the same for the same seed', () => {
  for (const spacing of FITS) {
    for (const spec of patchySpecs(spacing)) {
      if (spec.kind === 'road') continue;
      const fill = buildFill(spec);
      Random.value();
      assert.deepEqual(buildFill(spec), fill);
      const plain = buildFill({ ...spec, tints: undefined });
      // As much line, just cut and recoloured.
      const total = ({ lines }: Fill) => sum(lines.map(({ length }) => length));
      assert.ok(Math.abs(total(fill) - total(plain)) < 1e-6 * total(plain));
      const tints = spec.tints ?? [];
      const within = (x: number, y: number, t: LatticeRect, slack = 1e-9) =>
        x >= t.x - slack && x <= t.x + t.w + slack && y >= t.y - slack && y <= t.y + t.h + slack;
      fill.lines.forEach(({ color, points }) => {
        const tint = tints.find((t) => t.color === color);
        if (!tint) return;
        // A tinted line stays inside one of the tints of its colour.
        const ofColour = tints.filter((t) => t.color === color);
        for (let i = 0; i < points.length; i += 2) {
          assert.ok(ofColour.some((t) => within(points[i], points[i + 1], t)));
        }
      });
      tints.forEach(({ color }) => assert.ok(fill.lines.some((line) => line.color === color)));
      assert.ok(fill.lines.some(({ color }) => patchyPlot.lines.includes(color)));
    }
  }
});

// --- Block plants (voxels.ts) ---

const shapesOf = (kind: PlantingKind, seed: string) =>
  blockShapes(kind, Random.createRandom(`${seed}-blocks-${kind}`));
const signature = (plant: VoxelPlant) =>
  plant.voxels.map(({ i, j, k, material }) => `${i},${j},${k},${material}`).join(' ');

test('block plants: the same seed gives the same shapes, another seed others', () => {
  SEEDS.slice(0, 10).forEach((seed) => {
    (['tree', 'bush'] as const).forEach((kind) => {
      assert.deepEqual(shapesOf(kind, seed).map(signature), shapesOf(kind, seed).map(signature));
      assert.notDeepEqual(
        shapesOf(kind, seed).map(signature),
        shapesOf(kind, `${seed}-other`).map(signature),
      );
    });
  });
});

test('block plants: a tile has several shapes of each kind, not one repeated', () => {
  SEEDS.slice(0, 10).forEach((seed) => {
    assert.ok(new Set(shapesOf('tree', seed).map(signature)).size >= 4, `${seed} trees`);
    assert.ok(new Set(shapesOf('bush', seed).map(signature)).size >= 3, `${seed} bushes`);
  });
});

test('block plants: every tree stands taller than every bush', () => {
  const trees = SEEDS.flatMap((seed) => shapesOf('tree', seed));
  const bushes = SEEDS.flatMap((seed) => shapesOf('bush', seed));
  const shortestTree = Math.min(...trees.map(({ height }) => height));
  const tallestBush = Math.max(...bushes.map(({ height }) => height));
  assert.ok(shortestTree > tallestBush, `tree ${shortestTree} vs bush ${tallestBush}`);
  // And they stand on the ground over their foot, with nothing floating.
  [...trees, ...bushes].forEach(({ voxels }) => {
    const filled = new Set(voxels.map(({ i, j, k }) => `${i},${j},${k}`));
    assert.ok(filled.has('0,0,0'));
    voxels.forEach(({ i, j, k }) => {
      if (i === 0 && j === 0 && k > 0) assert.ok(filled.has(`0,0,${k - 1}`), 'gap in the stem');
    });
  });
});

test('block plants are whole blocks: integer voxels, block-sized sprites, whole pixels', () => {
  SEEDS.slice(0, 10).forEach((seed) => {
    [...shapesOf('tree', seed), ...shapesOf('bush', seed)].forEach((plant) => {
      plant.voxels.forEach(({ i, j, k }) =>
        [i, j, k].forEach((n) => assert.ok(Number.isInteger(n))),
      );
      for (let levels = 1; levels <= plant.height; levels++) {
        const voxels = grownTo(plant, levels);
        const body = rasterise(voxels);
        assert.ok(body.pixels.every((tone) => tone <= TONES.length));
        assert.ok(body.pixels.some((tone) => tone !== 0));
        // Shadows lie on the ground in whole blocks.
        const shadow = rasteriseShadow(voxels);
        // Block edges sit half a block either side of the foot.
        const { width, height, left, top } = shadow;
        [width, height, left + EDGE / 2, top + EDGE / 2].forEach((n) =>
          assert.equal(Math.abs(n % EDGE), 0),
        );
      }
    });
  });
  // The pixels per sprite pixel are whole, and at least one, at every zoom and pixel ratio.
  [1, 1.5, 2, 3].forEach((ratio) => {
    for (let zoom = ZOOM.min; zoom <= ZOOM.max; zoom += 0.05) {
      const unit = blockUnit(4, zoom * ratio, plantSize(zoom));
      assert.ok(Number.isInteger(unit) && unit >= 1);
    }
  });
});

test('block plants: a tree shows the top, lit and shaded tone of its leaves', () => {
  const tree = shapesOf('tree', SEEDS[0])[0];
  const body = rasterise(tree.voxels);
  const shown = new Set(body.pixels);
  ['top', 'lit', 'shade'].forEach((face) => {
    const tone = 1 + TONES.findIndex(([material, f]) => material === 'leaf' && f === face);
    assert.ok(shown.has(tone), `leaf ${face} shows`);
  });
});

console.log(`\n${passed} tests passed`);
