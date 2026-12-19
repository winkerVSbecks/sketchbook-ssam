/**
 * Node smoke test for the pure logic of `src/sketches/punjab-fields/`, no canvas
 * needed: `layout.ts`, the seeded patchwork of plots, ways and plantings,
 * `land.ts`, which sets many side by side, `voxels.ts`, the block trees, bushes and hay mounds
 * (placed by `overlays.ts`),
 * and `fills.ts`, the Nalee lines of
 * each plot and road (with the canola field's blossoms, the speckled field's flecks, the patchy field's tints, the edge strips, and which plots
 * `patches.ts` gives them), `gestures.ts`, which moves the view (on a stand-in canvas),
 * the grow-in's one clock (`patches.ts` drawn on a recording stand-in context),
 * the layers the panel shows and hides (`layers.ts`, and the textures on the same stand-in),
 * the camera drift's noise loop (`drift.ts`), the glide's pixel title (`title.ts`),
 * the widescreen bars (`widescreen.ts`), the square and reel frames (`format.ts`), and the
 * dithered morning mist and its burn-off (`mist.ts`).
 * Run: `npx tsx scripts/punjab-fields-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import Random from 'canvas-sketch-util/random';
import { formatHex, oklch } from 'culori';

import { clipDomain, makeDomain } from '../src/sketches/nalee/domain';
import {
  buildFill,
  EDGE_LEAST_LINES,
  EDGE_MAX_SHARE,
  edgeBand,
  edgeLinesFit,
  plotFillSpec,
  roadStretches,
} from '../src/sketches/punjab-fields/fills';
import type { Fill, FillSpec } from '../src/sketches/punjab-fields/fills';
import { attachGestures, landAt } from '../src/sketches/punjab-fields/gestures';
import type { View } from '../src/sketches/punjab-fields/gestures';
import {
  layerNames,
  LAYERS,
  paintSteps,
  startingLayers,
} from '../src/sketches/punjab-fields/layers';
import type { LayerName, PaintStep } from '../src/sketches/punjab-fields/layers';
import {
  DEFAULT_FORMAT,
  exportPixels,
  FORMATS,
  FRAME_SIZES,
  hasWidescreen,
  LAND,
  sizeLabel,
  viewOrigin,
  visibleBounds,
} from '../src/sketches/punjab-fields/format';
import type { FrameBounds } from '../src/sketches/punjab-fields/format';
import { createLand, MAX_TILES } from '../src/sketches/punjab-fields/land';
import {
  BAYER,
  CLEAR_AT,
  cellLand,
  coverageAt,
  createMist,
  createMistLayer,
  FILL_CAP,
  MIST_DEFAULTS,
  splitMist,
  THIN_CAP,
  mistCellPixels,
  mistCells,
} from '../src/sketches/punjab-fields/mist';
import type { DeviceRect, MistContext, MistFrame } from '../src/sketches/punjab-fields/mist';
import { drawRigs } from '../src/sketches/punjab-fields/tractor-draw';
import type { RigPose } from '../src/sketches/punjab-fields/tractor';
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
import {
  blockShapes,
  blockUnit,
  HAY_SHARE,
  moundShapes,
  placeMounds,
  HAY_PIND_GAP,
  plantGrowth,
  standsOn,
  wayGrowth,
  wayGrownAt,
} from '../src/sketches/punjab-fields/overlays';
import type { Mound } from '../src/sketches/punjab-fields/overlays';
import {
  fieldPalette,
  fieldsPalette,
  canolaFieldPalette,
  mistTone,
  overlayPalette,
  canolaPlot,
  edgeStrip,
  patchyPlot,
  speckledPlot,
  stubble,
  tractorTones,
  yardPlot,
} from '../src/sketches/punjab-fields/palette';
import type { FieldPalette } from '../src/sketches/punjab-fields/palette';
import {
  buildNow,
  CANOLA_SHARE,
  drawPatch,
  EDGE_SHARE,
  isCanola,
  isPlainGround,
  PATCHY_SHARE,
  patchesToBuild,
  patchesToPrepare,
  plotPatches,
  roadPatches,
  SPECKLED_SHARE,
  straighten,
  textureOf,
  yardPatch,
} from '../src/sketches/punjab-fields/patches';
import type { Patch, Texture } from '../src/sketches/punjab-fields/patches';
import {
  candidates,
  chooseFarmsteads,
  distanceTo,
  gapBetween,
  LANE,
  outlineOf,
  piecesOf,
  PIND_ASPECT,
  PIND_SHARE,
  PIND_SIDES,
  riseOf,
  treeShapes,
  wayAlong,
  withYards,
} from '../src/sketches/punjab-fields/pind';
import {
  blendViews,
  createDrift,
  createGlide,
  DRIFT_DEFAULTS,
  DRIFT_RANGES,
  driftedView,
  widestView,
  GLIDE_STAGES,
  GLIDE_ZOOM,
  glideStage,
  glideZoom,
  GROWN_SECONDS,
  growthAt,
  loopsPerRun,
  phaseAfterChange,
  RUN_SECONDS,
  softLimit,
} from '../src/sketches/punjab-fields/drift';
import * as driftModule from '../src/sketches/punjab-fields/drift';
import {
  DEFAULT_TITLE_STYLE,
  drawFontTitle,
  drawTitle,
  FADE_SECONDS,
  HEADLINE_ROWS,
  inLetter,
  lastMoveAt,
  TITLE_CELLS,
  TITLE_FONT,
  TITLE_LIT,
  TITLE_ROWS,
  TITLE_STYLES,
  TITLE_TEXT,
  TITLE_WIDTH,
  TITLE_WORDS,
  titleLayout,
  titleOpacityAt,
} from '../src/sketches/punjab-fields/title';
import type { TitleScratch, TitleSwitch } from '../src/sketches/punjab-fields/title';
import {
  EXPORT_DEFAULTS,
  EXPORT_FPS as EXPORT_FPS_CHOICES,
  EXPORT_SIZES,
  runPlayheadAt,
  takeCamera,
  takeFrameCount,
  takeFrameTimes,
  takePixelRatio,
  takeSeconds,
} from '../src/sketches/punjab-fields/take';
import { convexHull } from '../src/sketches/punjab-fields/pind-draw';
import type { Farmstead } from '../src/sketches/punjab-fields/pind';
import {
  EDGE,
  grownTo,
  rasterise,
  rasteriseShadow,
  spriteReach,
  TONES,
} from '../src/sketches/punjab-fields/voxels';
import type { VoxelPlant } from '../src/sketches/punjab-fields/voxels';
import {
  easedHeading,
  harvestOf,
  isHarvested,
  LAST_SHARE,
  LEAST_SIDE,
  MOST_TRACTORS,
  placeTractors,
  plotKey,
  pointAlong,
  RIG,
  RIG_HALF_WIDTH,
  rigPose,
  rowRoute,
  siteArea,
  SPEED,
  STARTS,
  TRACTOR_REACH,
  tractorShare,
  tractorSites,
} from '../src/sketches/punjab-fields/tractor';
import type { Route, Tractor } from '../src/sketches/punjab-fields/tractor';
import {
  drawWidescreen,
  WIDESCREEN_RATIO,
  widescreenBar,
} from '../src/sketches/punjab-fields/widescreen';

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
  for (let i = 1; i <= MAX_TILES; i++) land.tilesIn(around(farX, farY + i * ROWS));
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

// --- Canola field (palette.ts, fills.ts, patches.ts) ---

console.log('canola field');

/** Every plot of the land around the start of Fields' default seed, as Fields colours it. */
const fieldsPlots = (palette: FieldPalette, seed = 'punjab') =>
  createLand({ seed, cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .flatMap((tile) => plotPatches(tile, lattice.toWorld, palette));
const isCanola = (patch: { underlay?: string }) => patch.underlay === canolaPlot.underlay;
const isSpeckledOrPatchy = (patch: { underlay?: string }) =>
  patch.underlay === speckledPlot.underlay || patch.underlay === patchyPlot.underlay;

test('Weave and Irrigation keep the three crop colourings that Fields no longer draws', () => {
  assert.deepEqual(fieldPalette.plots.crop, [
    { underlay: '#819B48', lines: ['#E4E561', '#B7D570'] },
    { underlay: '#DFB269', lines: ['#EEF9A9', '#E4E561'] },
    { underlay: '#819B48', lines: ['#EEF9A9', '#E4E561'] },
  ]);
});

/** The light crop colourings' line colours: Yellow Chalk, Honeysuckle and Juicy Lime. */
const LIGHT_CROP_LINES = ['#EEF9A9', '#E4E561', '#B7D570'];
const linesOf = (patch: Patch) =>
  patch.wanted.spec.kind === 'road' ? [] : patch.wanted.spec.colors;
const greenLines = new Set(fieldPalette.plots.green.map(({ lines }) => lines));
const fieldsAll = fieldsPlots(fieldsPalette());

test('no Fields plot has Yellow Chalk, Honeysuckle or Juicy Lime lines but in its edge strip, and canola plots exist', () => {
  fieldsAll.forEach((patch) =>
    linesOf(patch).forEach((color) => assert.ok(!LIGHT_CROP_LINES.includes(color), color)),
  );
  assert.ok(fieldsAll.some(isCanola), 'some canola plots');
});

test('the canola field is only new to Fields, in no other colours', () => {
  const palette = canolaFieldPalette();
  assert.deepEqual(palette.plots, fieldPalette.plots);
  assert.equal(palette.canola, canolaPlot);
  assert.equal(fieldPalette.canola, undefined);
  const used = new Set([canolaPlot.underlay, ...canolaPlot.lines, ...(canolaPlot.blossoms ?? [])]);
  assert.deepEqual([...used].sort(), ['#504813', '#AF8C2E', '#ECE65A']);
});

test('in Fields a crop plot is canola or takes a green colouring; only crop plots are canola', () => {
  const crops = fieldsAll.filter(({ kind }) => kind === 'crop');
  assert.ok(crops.length > 50, `${crops.length} crop plots`);
  crops.forEach((patch) => {
    if (isCanola(patch)) return;
    assert.ok(greenLines.has(linesOf(patch)), `${patch.underlay} is a green colouring`);
  });
  fieldsAll.filter(({ kind }) => kind !== 'crop').forEach((patch) => assert.ok(!isCanola(patch)));
  // Earth plots are coloured as Weave colours them.
  const before = fieldsPlots(fieldPalette);
  fieldsAll.forEach((patch, i) => {
    if (patch.kind === 'earth') assert.deepEqual(patch.wanted.spec, before[i].wanted.spec);
  });
});

test('about CANOLA_SHARE of crop plots are canola for the default seed', () => {
  const crops = fieldsAll.filter(({ kind }) => kind === 'crop');
  const share = crops.filter(isCanola).length / crops.length;
  assert.ok(Math.abs(share - CANOLA_SHARE) < 0.25 * CANOLA_SHARE, `${share}`);
});

test('canola is about one crop plot in eight, well below the old one in three', () => {
  assert.equal(CANOLA_SHARE, 1 / 8);
  const crops = fieldsAll.filter(({ kind }) => kind === 'crop');
  const share = crops.filter(isCanola).length / crops.length;
  assert.ok(share < 0.2, `${share}`);
});

test('the first tile of the default seed has canola plots', () => {
  const [first] = createLand({
    seed: 'punjab',
    cols: COLS,
    rows: ROWS,
    plantingDensity: 0.06,
  }).tilesIn({ x: 0, y: 0, w: COLS, h: ROWS });
  assert.ok(plotPatches(first, lattice.toWorld, fieldsPalette()).some(isCanola));
});

test('crop plots drawn green are never speckled or patchy', () => {
  fieldsAll
    .filter(({ kind }) => kind === 'crop')
    .forEach((patch) => {
      assert.ok(!isSpeckledOrPatchy(patch), `${patch.x},${patch.y}`);
    });
});

const canolaSpecs = (spacing: number) =>
  fieldsPlots(canolaFieldPalette())
    .filter(isCanola)
    .slice(0, 6)
    .map((patch) => patch.fitAt(spacing).spec);

test('a canola plot is thick with blossoms, and the same seed gives the same ones', () => {
  for (const spec of canolaSpecs(1)) {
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
    for (const spec of canolaSpecs(spacing)) {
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
    canolaSpecs(lineFit(zoom).spacing).map((spec) => {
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
  assert.equal(canolaFieldPalette().speckled, undefined);
  assert.equal(fieldsPalette().speckled, speckledPlot);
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

const canolaOnly = fieldsPlots(canolaFieldPalette());
/** Fields with its speckled plots but not its patchy ones or edge strips. */
const withSpeckles = fieldsPlots({ ...fieldsPalette(), patchy: undefined, edge: undefined });

test('about one green plot in six is speckled, and every other plot is as it was', () => {
  assert.equal(withSpeckles.length, canolaOnly.length);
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
    assert.equal(patch.underlay, canolaOnly[i].underlay);
    assert.deepEqual(patch.wanted.spec, canolaOnly[i].wanted.spec);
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

test('a speckled plot has far fewer marks than a canola field', () => {
  const perNode = (specs: FillSpec[]) =>
    sum(specs.map((spec) => fleckCount(buildFill(spec)))) /
    sum(specs.map((spec) => nodesOf(spec).length));
  const [speckles, blossoms] = [perNode(speckledSpecs(1)), perNode(canolaSpecs(1))];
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
/** Fields with its speckled and patchy plots but no edge strips. */
const withPatches = fieldsPlots({ ...fieldsPalette(), edge: undefined });

test("the patchy field is Fields only, in Varun's ten greens and nothing else", () => {
  assert.equal(fieldPalette.patchy, undefined);
  assert.equal(canolaFieldPalette().patchy, undefined);
  assert.equal(fieldsPalette().patchy, patchyPlot);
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

// --- Edge strips (palette.ts, fills.ts, patches.ts) ---

console.log('edge strips');

const hasEdge = (patch: { wanted: { spec: FillSpec } }) =>
  patch.wanted.spec.kind !== 'road' && !!patch.wanted.spec.edge;
/** Yellow Chalk, Honeysuckle and Juicy Lime: in Fields only the edge strips have them. */
const LIGHT = ['#EEF9A9', '#E4E561', '#B7D570'];
const withEdges = fieldsAll;
const edgeSpecs = (spacing: number) =>
  withEdges
    .filter(hasEdge)
    .slice(0, 12)
    .map((patch) => patch.fitAt(spacing).spec);

test('edge strips are Fields only, in Rosemarried, Juicy Lime, Honeysuckle and Yellow Chalk', () => {
  assert.equal(fieldPalette.edge, undefined);
  assert.equal(canolaFieldPalette().edge, undefined);
  assert.equal(fieldsPalette().edge, edgeStrip);
  assert.equal(edgeStrip.underlay, '#819B48');
  assert.equal(edgeStrip.line, '#B7D570');
  assert.deepEqual([...new Set(edgeStrip.flecks)].sort(), ['#E4E561', '#EEF9A9']);
  // Yellow Chalk is the rare one.
  const count = (color: string) => edgeStrip.flecks.filter((c) => c === color).length;
  assert.ok(count('#EEF9A9') < count('#E4E561'));
});

test('about EDGE_SHARE of plain green plots have a strip, and every other plot is as it was', () => {
  assert.equal(withEdges.length, withPatches.length);
  const edged = withEdges.filter(hasEdge);
  // Only plain green plots: not canola, crop drawn green, speckled, patchy or earth.
  edged.forEach((patch) => {
    assert.equal(patch.kind, 'green');
    assert.ok(!isSpeckled(patch) && !isPatchy(patch) && !isCanola(patch));
  });
  const plain = withEdges.filter(
    (patch) => patch.kind === 'green' && !isSpeckled(patch) && !isPatchy(patch),
  );
  const share = edged.length / plain.length;
  assert.ok(Math.abs(share - EDGE_SHARE) < 0.05, `${edged.length} of ${plain.length}`);
  withEdges.forEach((patch, i) => {
    assert.equal(patch.underlay, withPatches[i].underlay);
    const spec = patch.wanted.spec;
    if (spec.kind === 'road' || !spec.edge) {
      assert.deepEqual(spec, withPatches[i].wanted.spec);
      return;
    }
    const { edge: _, ...rest } = spec;
    assert.deepEqual(rest, withPatches[i].wanted.spec);
  });
});

test('a strip runs along a long side, and both sides of each axis are used', () => {
  const sides = withEdges.filter(hasEdge).map((patch) => {
    const spec = patch.wanted.spec;
    assert.ok(spec.kind !== 'road' && spec.edge);
    const alongX = spec.edge.side === 'top' || spec.edge.side === 'bottom';
    // Along x on a plot wider than tall, along y on one taller than wide.
    if (spec.w !== spec.h) assert.equal(alongX, spec.w > spec.h, `${spec.edge.side}`);
    return spec.edge.side;
  });
  // Both sides of each axis appear.
  assert.ok(['top', 'bottom', 'left', 'right'].every((side) => sides.includes(side as never)));
});

test('where one long side looks onto a way or an earth plot and the other does not, the strip takes it', () => {
  let decided = 0;
  createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .forEach((tile) => {
      const { plots, ways } = tile.layout;
      plotPatches(tile, lattice.toWorld, fieldsPalette()).forEach((patch, i) => {
        const spec = patch.wanted.spec;
        if (spec.kind === 'road' || !spec.edge) return;
        const plot = plots[i];
        const near: Record<string, LatticeRect> = {
          top: { x: plot.x, y: plot.y - 3, w: plot.w, h: 3 },
          bottom: { x: plot.x, y: plot.y + plot.h, w: plot.w, h: 3 },
          left: { x: plot.x - 3, y: plot.y, w: 3, h: plot.h },
          right: { x: plot.x + plot.w, y: plot.y, w: 3, h: plot.h },
        };
        const open = (side: string) =>
          (side === 'top' && plot.y === 0) ||
          (side === 'left' && plot.x === 0) ||
          [...ways, ...plots.filter(({ kind }) => kind === 'earth')].some((r) =>
            overlaps(r, near[side]),
          );
        const sides = plot.w >= plot.h ? ['top', 'bottom'] : ['left', 'right'];
        const bordered = sides.filter(open);
        if (bordered.length !== 1) return;
        decided++;
        assert.equal(spec.edge.side, bordered[0], `${plot.x},${plot.y}`);
      });
    });
  assert.ok(decided > 10, `${decided} strips with one open side`);
});

test('edge strips are the same for the same seed and leave the lines as they were but in the band', () => {
  for (const spacing of FITS) {
    for (const spec of edgeSpecs(spacing)) {
      if (spec.kind === 'road' || !spec.edge) continue;
      const fill = buildFill(spec);
      Random.value();
      assert.deepEqual(buildFill(spec), fill);
      assert.deepEqual(structuredClone(fill), fill);
      const plain = buildFill({ ...spec, edge: undefined });
      const total = ({ lines }: Fill) => sum(lines.map(({ length }) => length));
      // As much line, cut where it crosses into the band and recoloured there.
      assert.ok(Math.abs(total(fill) - total(plain)) < 1e-6 * total(plain));
      assert.equal(fill.weight, plain.weight);
      assert.ok(fill.band);
      const band = fill.band;
      const slack = 1e-9;
      fill.lines.forEach(({ color, points }) => {
        if (color !== edgeStrip.line) return;
        for (let i = 0; i < points.length; i += 2) {
          const [x, y] = [points[i], points[i + 1]];
          assert.ok(x >= band.x - slack && x <= band.x + band.w + slack);
          assert.ok(y >= band.y - slack && y <= band.y + band.h + slack);
        }
      });
      assert.ok(
        fill.lines.some(({ color }) => color === edgeStrip.line),
        'strip lines',
      );
      assert.ok(
        fill.lines.some(({ color }) => spec.colors.includes(color)),
        'plot lines',
      );
    }
  }
});

test('a strip runs the full length of its side and is never deeper than a quarter of the plot', () => {
  for (const spacing of FITS) {
    for (const spec of edgeSpecs(spacing)) {
      if (spec.kind === 'road' || !spec.edge) continue;
      const { band } = buildFill(spec);
      assert.ok(band);
      const { side, depth } = spec.edge;
      assert.ok(depth >= 2 && depth <= 4);
      const alongX = side === 'top' || side === 'bottom';
      const [length, deep, across] = alongX ? [band.w, band.h, spec.h] : [band.h, band.w, spec.w];
      assert.equal(length, alongX ? spec.w : spec.h);
      assert.ok(deep > 0 && deep <= EDGE_MAX_SHARE * Math.min(spec.w, spec.h) + 1e-9, `${deep}`);
      // It lies against its own side, inside the plot.
      const [x0, y0] = [band.x, band.y];
      assert.ok(x0 >= 0 && y0 >= 0 && x0 + band.w <= spec.w + 1e-9 && y0 + band.h <= spec.h + 1e-9);
      const start = alongX ? y0 : x0;
      if (side === 'top' || side === 'left') assert.equal(start, 0);
      else assert.ok(Math.abs(start + deep - across) < 1e-9);
      assert.equal(band.color, edgeStrip.underlay);
    }
  }
});

test("at the plan's own spacing a strip is two to four lines deep, mostly three; narrow plots have none", () => {
  const depths: number[] = [];
  withEdges.filter(hasEdge).forEach((patch) => {
    const spec = patch.wanted.spec;
    if (spec.kind === 'road' || !spec.edge) return;
    assert.ok(edgeLinesFit(spec.w, spec.h) >= EDGE_LEAST_LINES, `${spec.w} by ${spec.h}`);
    const { side } = spec.edge;
    const step = side === 'top' || side === 'bottom' ? spec.h / spec.rows : spec.w / spec.columns;
    const { lines } = edgeBand(spec.edge, spec.w, spec.h, step, step);
    assert.ok(lines >= 2 && lines <= 4, `${lines} lines`);
    depths.push(lines);
  });
  const threes = depths.filter((d) => d === 3).length;
  assert.ok(threes > depths.length / 3, `${threes} of ${depths.length} three deep`);
  // The narrow plain green plots go without.
  const narrow = withEdges.filter(
    (patch) =>
      patch.kind === 'green' &&
      patch.wanted.spec.kind !== 'road' &&
      edgeLinesFit(patch.wanted.spec.w, patch.wanted.spec.h) < EDGE_LEAST_LINES,
  );
  narrow.forEach((patch) => assert.ok(!hasEdge(patch)));
});

test('flecks stay inside their plot at any zoom and thickest along the rim, in clumps with gaps', () => {
  let broken = 0;
  let checked = 0;
  let [outerFlecks, secondFlecks] = [0, 0];
  for (const spacing of FITS) {
    for (const spec of edgeSpecs(spacing)) {
      if (spec.kind === 'road' || !spec.edge) continue;
      const fill = buildFill(spec);
      const margin = fill.step / 2;
      const points: [number, number][] = [];
      for (const { color, points: xy, opens } of fill.blossoms ?? []) {
        assert.ok(edgeStrip.flecks.includes(color), color);
        assert.equal(xy.length, 2 * opens.length);
        opens.forEach((open) => assert.ok(open >= 0 && open <= 1));
        for (let i = 0; i < xy.length; i += 2) {
          const [x, y] = [xy[i], xy[i + 1]];
          assert.ok(x > margin && x < spec.w - margin, `${x} in ${spec.w}`);
          assert.ok(y > margin && y < spec.h - margin, `${y} in ${spec.h}`);
          points.push([x, y]);
        }
      }
      if (spacing !== 1) continue;
      // Within a step of the outer edge: the rim.
      const { side } = spec.edge;
      const [stepX, stepY] = [spec.w / spec.columns, spec.h / spec.rows];
      const fromEdge = ([x, y]: [number, number]) =>
        ({ top: y, bottom: spec.h - y, left: x, right: spec.w - x })[side];
      const rimStep = side === 'top' || side === 'bottom' ? stepY : stepX;
      const { lines } = edgeBand(spec.edge, spec.w, spec.h, stepX, stepY);
      const deep = Math.min(lines, 3);
      // On the strip's k-th line from the edge, give or take a fleck's drift.
      const onLine = (k: number) => (p: [number, number]) =>
        Math.abs(fromEdge(p) - k * rimStep) < 0.5 * rimStep;
      const rim = points.filter((p) => fromEdge(p) < (deep + 0.5) * rimStep);
      const outer = points.filter(onLine(1));
      const length = side === 'top' || side === 'bottom' ? spec.w : spec.h;
      // Two or three flecks deep: the second line is flecked too, less than the first.
      secondFlecks += points.filter(onLine(2)).length;
      outerFlecks += outer.length;
      // The rim is flecked more thickly than the rows inside, for its length.
      const inside = points.length - rim.length;
      const rowLength = sum(spec.edge.rows.map(({ from, to }) => to - from));
      if (rowLength > 0) assert.ok(outer.length / length > inside / rowLength / 1.5);
      assert.ok(outer.length < (2 * length) / rimStep);
      // Broken: some long stretch of the outermost line with no fleck at all.
      const along = outer
        .map(([x, y]) => (side === 'top' || side === 'bottom' ? x : y))
        .sort((a, b) => a - b);
      const gaps = along.slice(1).map((a, i) => a - along[i]);
      checked++;
      if (gaps.some((gap) => gap > 3)) broken++;
    }
  }
  assert.ok(checked > 0);
  assert.ok(broken >= checked / 2, `${broken} of ${checked} rims broken`);
  assert.ok(
    secondFlecks > outerFlecks / 2 && secondFlecks < outerFlecks,
    `${secondFlecks} on the second line against ${outerFlecks} on the first`,
  );
});

test('some strip plots have a few short rows or one crossing pair of flecks inside', () => {
  const rows = withEdges
    .filter(hasEdge)
    .map(({ wanted: { spec } }) => (spec.kind === 'road' ? [] : (spec.edge?.rows ?? [])));
  assert.ok(rows.some((r) => r.length === 0));
  assert.ok(rows.some((r) => r.length >= 1 && r.every(({ along }) => along === r[0].along)));
  assert.ok(
    rows.some((r) => r.length === 2 && r[0].along !== r[1].along),
    'a crossing pair',
  );
  rows.flat().forEach(({ from, to }) => assert.ok(to > from));
  rows.forEach((r) => assert.ok(r.length <= 3));
});

test('zoomed out, strip flecks are packed closer on the canvas, as the lines are', () => {
  const density = (zoom: number) =>
    edgeSpecs(lineFit(zoom).spacing).map((spec) =>
      spec.kind === 'road' ? 0 : fleckCount(buildFill(spec)) / (spec.w * spec.h * zoom ** 2),
    );
  const [near, far] = [density(1), density(ZOOM.min)];
  near.forEach((atOne, i) => assert.ok(far[i] > 2 * atOne, `${far[i]} against ${atOne}`));
});

test('the light colours are in edge strips only, and strips cover a few percent of the land at most', () => {
  let stripArea = 0;
  let landArea = 0;
  withEdges.forEach((patch) => {
    const spec = patch.wanted.spec;
    if (spec.kind === 'road') return;
    landArea += spec.w * spec.h;
    // Outside the strip: underlay, line, blossom and tint colours.
    const outside = [
      patch.underlay ?? '',
      ...spec.colors,
      ...(spec.blossoms ?? []),
      spec.speckle?.shade ?? '',
      ...(spec.tints ?? []).map(({ color }) => color),
    ];
    outside.forEach((color) => assert.ok(!LIGHT.includes(color), `${color} outside a strip`));
    if (!spec.edge) return;
    const fill = buildFill(spec);
    fill.lines
      .filter(({ color }) => LIGHT.includes(color))
      .forEach(({ color }) => assert.equal(color, edgeStrip.line));
    stripArea += fill.band ? fill.band.w * fill.band.h : 0;
  });
  const share = stripArea / landArea;
  assert.ok(share > 0.002 && share < 0.03, `${(100 * share).toFixed(2)}% of the plots`);
  // And far less than the canola fields.
  const canola = sum(
    withEdges
      .filter(isCanola)
      .map(({ wanted: { spec } }) => (spec.kind === 'road' ? 0 : spec.w * spec.h)),
  );
  assert.ok(stripArea < canola / 2, `${stripArea} against canola ${canola}`);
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
  const meanTree = mean(trees.map(({ height }) => height));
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

// --- Hay mounds (voxels.ts, overlays.ts) ---

/** The default seed's land, about as far as the view pans, with each tile's mounds. */
const hayTiles = createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
  .tilesIn({ x: -2 * COLS, y: -2 * ROWS, w: 5 * COLS, h: 5 * ROWS })
  .map((tile) => {
    const ground = tile.layout.plots.filter((plot) =>
      isPlainGround(plot, tile.seed, fieldsPalette()),
    );
    const shapes = moundShapes(tile.seed);
    const mounds = placeMounds({ seed: tile.seed, layout: tile.layout, plots: ground, shapes });
    return { tile, ground, shapes, mounds };
  });
const holder = (plots: Plot[], { x, y }: Mound) => plots.find((plot) => strictlyInside(plot, x, y));

test('hay mounds: the same seed and plots give the same mounds, and each plot its own', () => {
  hayTiles.slice(0, 8).forEach(({ tile, ground, shapes, mounds }) => {
    const again = placeMounds({
      seed: tile.seed,
      layout: tile.layout,
      plots: ground,
      shapes: moundShapes(tile.seed),
    });
    assert.deepEqual(again, mounds);
    assert.deepEqual(moundShapes(tile.seed).map(signature), shapes.map(signature));
    // A plot's mounds do not hang on the plots before it: alone it gets the same.
    ground.forEach((plot) => {
      const alone = placeMounds({ seed: tile.seed, layout: tile.layout, plots: [plot], shapes });
      assert.deepEqual(
        alone,
        mounds.filter((mound) => holder([plot], mound)),
      );
    });
  });
});

test('hay mounds stand inside their plot, clear of its edges, the ways and every plant', () => {
  let count = 0;
  hayTiles.forEach(({ tile, ground, shapes, mounds }) => {
    const plantReach = {
      tree: Math.max(...shapesOf('tree', tile.seed).map((plant) => spriteReach(plant))),
      bush: Math.max(...shapesOf('bush', tile.seed).map((plant) => spriteReach(plant))),
    };
    mounds.forEach((mound) => {
      count++;
      const plot = holder(ground, mound);
      assert.ok(plot, `${tile.seed}: a mound off its plots`);
      // The body, as a circle round the foot, a cell or more inside the plot. Its shadow may
      // fall across the edge.
      const reach = spriteReach(shapes[mound.shape]) + 1 - 1e-6;
      const { x, y } = mound;
      assert.ok(x - plot.x >= reach && plot.x + plot.w - x >= reach, `${tile.seed} x`);
      assert.ok(y - plot.y >= reach && plot.y + plot.h - y >= reach, `${tile.seed} y`);
      tile.layout.ways.forEach((way) =>
        assert.ok(!overlaps(way, { x: x - reach, y: y - reach, w: 2 * reach, h: 2 * reach })),
      );
      tile.layout.plantings.forEach((planting) => {
        const apart = Math.hypot(planting.x - x, planting.y - y);
        assert.ok(apart > reach - 1 + plantReach[planting.kind], `${tile.seed}: under a plant`);
      });
      // Near a corner or an edge: no farther in than the widest mound's reach and a cell (a
      // pair's second keeps the first one's line).
      const nearest = Math.min(x - plot.x, plot.x + plot.w - x, y - plot.y, plot.y + plot.h - y);
      const widest = Math.max(...shapes.map((plant) => spriteReach(plant))) + 1;
      assert.ok(nearest <= widest + 1e-6, `${tile.seed}: in the middle of the plot`);
    });
    // The two of a pair do not stand on each other.
    mounds.forEach((a, i) =>
      mounds.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 3)),
    );
  });
  assert.ok(count > 50, `${count} mounds`);
});

test('hay mounds stand only on plain green and earth plots, never canola, speckled or patchy', () => {
  const kinds = new Set<string>();
  hayTiles.forEach(({ tile, mounds }) => {
    const patches = plotPatches(tile, lattice.toWorld, fieldsPalette());
    mounds.forEach((mound) => {
      const plot = holder(tile.layout.plots, mound)!;
      const patch = patches[tile.layout.plots.indexOf(plot)];
      assert.ok(plot.kind === 'green' || plot.kind === 'earth', plot.kind);
      kinds.add(plot.kind);
      [canolaPlot, speckledPlot, patchyPlot].forEach((textured) =>
        assert.notEqual(patch.underlay, textured.underlay),
      );
    });
  });
  assert.deepEqual([...kinds].sort(), ['earth', 'green']);
});

test('hay mounds: about HAY_SHARE of the plots they may stand on have them, a few a pair', () => {
  const ground = sum(hayTiles.map(({ ground }) => ground.length));
  const held = sum(
    hayTiles.map(
      ({ ground, mounds }) => new Set(mounds.map((mound) => holder(ground, mound))).size,
    ),
  );
  const mounds = sum(hayTiles.map(({ mounds }) => mounds.length));
  const share = held / ground;
  assert.ok(share > HAY_SHARE * 0.75 && share < HAY_SHARE * 1.25, `${held} of ${ground}`);
  assert.ok(mounds > held && mounds < held * 1.4, `${mounds} mounds on ${held} plots`);
});

test('hay mounds: low domes, wider than tall, no taller than any tree and twice a crown across', () => {
  const trees = SEEDS.flatMap((seed) => shapesOf('tree', seed));
  const mounds = SEEDS.flatMap((seed) => moundShapes(seed));
  const shortestTree = Math.min(...trees.map(({ height }) => height));
  const meanTree = mean(trees.map(({ height }) => height));
  const footprint = ({ voxels }: VoxelPlant, level: (k: number) => boolean) =>
    new Set(voxels.filter(({ k }) => level(k)).map(({ i, j }) => `${i},${j}`)).size;
  const crowns = trees.map((tree) => {
    const levels = new Set(tree.voxels.filter((v) => v.material === 'leaf').map(({ k }) => k));
    return Math.max(...[...levels].map((k) => footprint(tree, (l) => l === k)));
  });
  mounds.forEach((mound) => {
    assert.ok(mound.height <= shortestTree, `mound ${mound.height} vs tree ${shortestTree}`);
    assert.ok(mound.height < meanTree - 1.5, `mound ${mound.height} vs mean tree ${meanTree}`);
    const across = Math.max(...mound.voxels.map(({ i, j }) => Math.max(i, j))) * 2 + 1;
    assert.ok(across > mound.height, 'wider than tall');
    // A dome: each level sits within the one below.
    const below = new Set(mound.voxels.map(({ i, j, k }) => `${i},${j},${k}`));
    mound.voxels.forEach(({ i, j, k }) => k === 0 || assert.ok(below.has(`${i},${j},${k - 1}`)));
    // Each level steps in from the one below.
    for (let k = 1; k < mound.height; k++)
      assert.ok(footprint(mound, (l) => l === k) < footprint(mound, (l) => l === k - 1));
  });
  // Six to eight blocks across, twice what they once were, so about four times the
  // footprint: some two and a half times a crown's widest level.
  const spans = mounds.map(({ voxels }) => {
    const is = voxels.map(({ i }) => i);
    return Math.max(...is) - Math.min(...is) + 1;
  });
  assert.ok(mean(spans) > 6 && mean(spans) < 8, `${mean(spans).toFixed(2)} blocks across`);
  const ratio = mean(mounds.map((m) => footprint(m, () => true))) / mean(crowns);
  console.log(
    `    mound ${mean(spans).toFixed(1)} blocks across, footprint ${ratio.toFixed(2)} of a crown`,
  );
  assert.ok(ratio > 2 && ratio < 3.2, `footprint ${ratio.toFixed(2)} of a crown`);
});

test('hay tones: paler than the straw trees, clearly not white', () => {
  const { hay, straw } = overlayPalette.blocks;
  (['top', 'lit', 'shade'] as const).forEach((face) => {
    const { l, c } = oklch(hay[face])!;
    // Creamed Caramel, the shade, is a dusty colour: only the lighter faces need the chroma.
    assert.ok(l < 0.9 && (face === 'shade' || c > 0.04), `${face} ${hay[face]} is too near white`);
    assert.ok(l > oklch(straw[face])!.l, `${face} ${hay[face]} not paler than ${straw[face]}`);
  });
  assert.equal(formatHex(hay.lit), '#dfb269');
  assert.equal(formatHex(hay.shade), '#b69993');
});

test('block shadows are long: every plant casts 1.5 blocks per level, trees the longest', () => {
  /** How far a plant's shadow runs from its foot, in blocks. */
  const shadowLength = ({ voxels }: VoxelPlant) => {
    const { width, left, top, pixels } = rasteriseShadow(voxels);
    let most = 0;
    pixels.forEach((filled, index) => {
      if (!filled) return;
      const [x, y] = [left + (index % width) + 0.5, top + Math.floor(index / width) + 0.5];
      most = Math.max(most, Math.hypot(x, y) / EDGE);
    });
    return most;
  };
  const tile = SEEDS.slice(0, 10);
  const trees = tile.flatMap((seed) => shapesOf('tree', seed));
  const lows = tile.flatMap((seed) => [...shapesOf('bush', seed), ...moundShapes(seed)]);
  // As long as the plant has levels, give or take its width and a block's rounding.
  [...trees, ...lows].forEach((plant) => {
    const length = shadowLength(plant);
    assert.ok(length >= 1.5 * plant.height - 0.5, `${length} for ${plant.height} levels`);
  });
  trees.forEach((tree) => assert.ok(shadowLength(tree) >= 6, `tree shadow ${shadowLength(tree)}`));
  const shortestTree = Math.min(...trees.map(shadowLength));
  const longestLow = Math.max(...lows.map(shadowLength));
  assert.ok(longestLow < shortestTree, `bush or mound ${longestLow} vs tree ${shortestTree}`);
});

test("block shadows are lighter than the dots' shadows, which Weave keeps as they were", () => {
  const { shadowAlpha, blockShadowAlpha } = overlayPalette;
  assert.equal(shadowAlpha, 0.7);
  assert.ok(blockShadowAlpha >= 0.35 && blockShadowAlpha <= 0.5, `${blockShadowAlpha}`);
});

console.log('grow-in: one clock');

/** Every plot and road patch of the default seed's land around the start. */
const clockPatches = () =>
  createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .flatMap((tile) => [
      ...plotPatches(tile, lattice.toWorld, fieldsPalette()),
      ...roadPatches(tile, lattice.toWorld, overlayPalette),
    ]);

test('every plot and road starts at growth 0 and takes all of it, for the default seed', () => {
  const patches = clockPatches();
  assert.ok(patches.some(({ kind }) => kind === 'road') && patches.length > 100);
  patches.forEach(({ delay, span }) => assert.deepEqual({ delay, span }, { delay: 0, span: 1 }));
});

/** Records what is drawn: calls and property sets, with paths written out. */
class RecordedPath {
  ops: unknown[] = [];
  moveTo(...args: number[]) {
    this.ops.push(['moveTo', ...args]);
  }
  lineTo(...args: number[]) {
    this.ops.push(['lineTo', ...args]);
  }
}
function recordingContext() {
  const log: unknown[] = [];
  const write = (value: unknown) => (value instanceof RecordedPath ? value.ops : value);
  let transform = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const target: Record<string, unknown> = {
    getTransform: () => ({ ...transform }),
    transform: (a: number, b: number, c: number, d: number, e: number, f: number) => {
      log.push(['transform', a, b, c, d, e, f]);
      transform = { a, b, c, d, e, f };
    },
  };
  const context = new Proxy(target, {
    get: (object, key: string) =>
      key in object ? object[key] : (...args: unknown[]) => log.push([key, ...args.map(write)]),
    set: (object, key: string, value) => {
      log.push(['set', key, value]);
      return true;
    },
  });
  return { context: context as unknown as CanvasRenderingContext2D, log };
}

test('a patch drawn at growth 1 is drawn exactly as with the old staggered timing', () => {
  Object.assign(globalThis, { Path2D: RecordedPath });
  const tile = createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .find((t) => t.x === 0 && t.y === 0)!;
  const patches = [
    ...plotPatches(tile, lattice.toWorld, fieldsPalette()),
    ...roadPatches(tile, lattice.toWorld, overlayPalette),
  ];
  buildNow(patches);
  const drawn = (patch: Patch) => {
    const { context, log } = recordingContext();
    drawPatch(context, patch, lattice.toWorld, 1, lineFit(1));
    return log;
  };
  // The latest the old timing finished: a plot in the last wave, a road at the far edge.
  const old = (patch: Patch) =>
    patch.kind === 'road' ? { delay: 0.65, span: 0.35 } : { delay: 0.55, span: 0.45 };
  let blossoms = 0;
  patches.forEach((patch) => {
    const now = drawn(patch);
    assert.deepEqual(drawn({ ...patch, ...old(patch) }), now);
    // Whole: solid at full strength, every line stroked in full, every blossom open.
    const alphas = now.filter((entry) => (entry as unknown[])[1] === 'globalAlpha');
    if (patch.underlay)
      assert.deepEqual(alphas, [
        ['set', 'globalAlpha', 1],
        ['set', 'globalAlpha', 1],
      ]);
    const dashed = now.filter(
      (entry) =>
        (entry as unknown[])[0] === 'setLineDash' && ((entry as unknown[])[1] as []).length,
    );
    assert.equal(dashed.length, 0);
    const rects = now.filter((entry) => (entry as unknown[])[0] === 'rect').length;
    const opens = (patch.fill!.blossoms ?? []).reduce((n, { opens }) => n + opens.length, 0);
    assert.equal(rects, opens);
    blossoms += rects;
  });
  assert.ok(blossoms > 0, 'some patch has blossoms');
});

test('part grown, every plot and road is equally far along, wherever it lies', () => {
  const patches = clockPatches();
  [0.1, 0.5, 0.9].forEach((growth) => {
    const along = new Set(
      patches.map(({ delay, span }) => Math.min(1, Math.max(0, (growth - delay) / span))),
    );
    assert.equal(along.size, 1);
  });
});

test('Fields plants, mounds and shadows rise together in the last third, ways over all of it', () => {
  const rows = ROWS;
  const spans = [0, rows / 3, rows - 1].map((y) => plantGrowth('together', y, rows));
  spans.forEach((span) => assert.deepEqual(span, spans[0]));
  assert.ok(Math.abs(spans[0].delay - 2 / 3) < 1e-9);
  // Fully up at growth 1 exactly, not a hair short.
  assert.equal((1 - spans[0].delay) / spans[0].span, 1);
  const layout = createFieldLayout({ seed: 'punjab', cols: COLS, rows });
  layout.ways.forEach((way) =>
    assert.deepEqual(wayGrowth('together', way, layout), { delay: 0, span: 1 }),
  );
});

test("Weave's staggered timing is as it was: ways early and in turn, plants down the canvas", () => {
  const rows = ROWS;
  assert.deepEqual(plantGrowth('staggered', 0, rows), { delay: 0.25, span: 0.25 });
  assert.deepEqual(plantGrowth('staggered', rows, rows), { delay: 0.75, span: 0.25 });
  const layout = createFieldLayout({ seed: 'punjab', cols: COLS, rows });
  layout.ways.forEach((way) => {
    const { delay, span } = wayGrowth('staggered', way, layout);
    const expected = 0.2 * (way.along === 'x' ? way.y / rows : way.x / COLS);
    assert.ok(Math.abs(delay - expected) < 1e-12 && span === 0.45);
    assert.equal(wayGrownAt(way, layout), delay + span);
  });
});

console.log('layers: show and hide');

const ALL_TEXTURES = { canola: true, speckles: true, edges: true };

test('the table lists every layer the panel shows, all shown to start', () => {
  assert.deepEqual(layerNames(), [
    'roads',
    'laneways',
    'trees',
    'bushes',
    'hayMounds',
    'pind',
    'shadows',
    'canola',
    'speckles',
    'edges',
    'tractors',
  ]);
  const shown = startingLayers();
  layerNames().forEach((name) => {
    assert.equal(shown[name], true, name);
    assert.ok(LAYERS[name].label.length > 0);
    // One short word, no longer than the longest before the tractors, so none wraps.
    assert.ok(!LAYERS[name].label.includes(' ') && LAYERS[name].label.length <= 8, name);
  });
  // A fresh object each time: one sketch's switches are not another's.
  assert.notEqual(startingLayers(), shown);
});

test("with every layer shown, the paint order is the picture's as it was", () => {
  assert.deepEqual(paintSteps(startingLayers()), [
    { draw: 'overlay', layer: 'laneways' },
    { draw: 'overlay', layer: 'roads' },
    { draw: 'roadLines' },
    { draw: 'plots', textures: ALL_TEXTURES, harvest: true },
    { draw: 'shadows', layers: ['bushes', 'hayMounds', 'pind', 'trees'], tractors: true },
    { draw: 'tractors' },
    { draw: 'overlay', layer: 'bushes' },
    { draw: 'overlay', layer: 'hayMounds' },
    { draw: 'overlay', layer: 'pind' },
    { draw: 'overlay', layer: 'trees' },
  ]);
});

test('each checkbox hides its own layer and nothing else', () => {
  const all = paintSteps(startingLayers());
  const without = (...drop: PaintStep[]) =>
    all.filter((step) => !drop.some((d) => JSON.stringify(d) === JSON.stringify(step)));
  const withShadows = (layers: string[]) =>
    all.map((step) => (step.draw === 'shadows' ? { ...step, layers } : step));
  const withTextures = (off: Texture) =>
    all.map((step) =>
      step.draw === 'plots' ? { ...step, textures: { ...ALL_TEXTURES, [off]: false } } : step,
    );
  const block = (layer: 'trees' | 'bushes' | 'hayMounds' | 'pind') =>
    withShadows(['bushes', 'hayMounds', 'pind', 'trees'].filter((l) => l !== layer)).filter(
      (step) => !(step.draw === 'overlay' && step.layer === layer),
    );
  const expected: Record<LayerName, PaintStep[]> = {
    roads: without({ draw: 'overlay', layer: 'roads' }, { draw: 'roadLines' }),
    laneways: without({ draw: 'overlay', layer: 'laneways' }),
    trees: block('trees'),
    bushes: block('bushes'),
    hayMounds: block('hayMounds'),
    // The buildings and their shadows go; the yards swap back to plots as the scene loads them.
    pind: block('pind'),
    shadows: all.filter((step) => step.draw !== 'shadows'),
    canola: withTextures('canola'),
    speckles: withTextures('speckles'),
    edges: withTextures('edges'),
    // The tractors, their shadows and their stubble go; nothing else changes.
    tractors: all
      .filter((step) => step.draw !== 'tractors')
      .map((step) => {
        if (step.draw === 'plots') return { ...step, harvest: false };
        if (step.draw === 'shadows') return { ...step, tractors: false };
        return step;
      }),
  };
  layerNames().forEach((name) => {
    assert.deepEqual(paintSteps({ ...startingLayers(), [name]: false }), expected[name], name);
  });
});

test('with no plants shown, the shadow layer casts only the tractors', () => {
  const steps = paintSteps({
    ...startingLayers(),
    trees: false,
    bushes: false,
    hayMounds: false,
    pind: false,
  });
  assert.deepEqual(
    steps.filter((step) => step.draw === 'shadows'),
    [{ draw: 'shadows', layers: [], tractors: true }],
  );
  // With the tractors off as well, there is no shadow layer at all.
  assert.ok(
    paintSteps({
      ...startingLayers(),
      trees: false,
      bushes: false,
      hayMounds: false,
      pind: false,
      tractors: false,
    }).every((step) => step.draw !== 'shadows'),
  );
});

/** Plot patches of the default seed with lines built: some of each texture, and plain ones. */
const texturedPatches = (() => {
  const byTexture = new Map<Texture | 'plain', Patch[]>();
  createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .flatMap((tile) => plotPatches(tile, lattice.toWorld, fieldsPalette()))
    .forEach((patch) => {
      const key = textureOf(patch.wanted.spec) ?? 'plain';
      const list = byTexture.get(key) ?? [];
      if (list.length < 4) list.push(patch);
      byTexture.set(key, list);
    });
  const patches = [...byTexture.values()].flat();
  buildNow(patches);
  return byTexture;
})();

test('the default seed has plots of every texture to switch off', () => {
  (['canola', 'speckles', 'edges', 'plain'] as const).forEach((key) =>
    assert.ok((texturedPatches.get(key) ?? []).length > 0, key),
  );
  // Speckles and patches share one checkbox: both kinds are among them.
  const all = createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .flatMap((tile) => plotPatches(tile, lattice.toWorld, fieldsPalette()))
    .map(({ wanted }) => wanted.spec);
  assert.ok(all.some((spec) => spec.kind !== 'road' && spec.tints));
  assert.ok(all.some((spec) => spec.kind !== 'road' && spec.speckle));
});

test('a tinted piece of line keeps the colour it had before the tint', () => {
  [...(texturedPatches.get('speckles') ?? []), ...(texturedPatches.get('edges') ?? [])].forEach(
    ({ fill }) => {
      const spec = fill!.spec;
      if (spec.kind === 'road' || !(spec.tints || spec.edge)) return;
      const tinted = fill!.lines.filter((line) => line.untinted);
      assert.ok(tinted.length > 0);
      tinted.forEach((line) => {
        assert.notEqual(line.color, line.untinted);
        assert.ok(spec.colors.includes(line.untinted!));
      });
      fill!.lines
        .filter((line) => !line.untinted)
        .forEach((line) => assert.ok(spec.colors.includes(line.color)));
    },
  );
});

/** What a patch draws, finished, with these textures. */
const drawnWith = (patch: Patch, textures?: Partial<Record<Texture, boolean>>) => {
  const { context, log } = recordingContext();
  drawPatch(context, patch, lattice.toWorld, 1, lineFit(1), textures);
  return log as unknown[][];
};
/** Every corner of every stroked line, in a fixed order, whatever path it was in. */
const strokedCorners = (log: unknown[][]) =>
  log
    .filter(([op]) => op === 'stroke')
    .flatMap(([, ops]) => ops as unknown[][])
    .map((op) => JSON.stringify(op))
    .sort();
const strokeColors = (log: unknown[][]) =>
  log.filter(([op, key]) => op === 'set' && key === 'strokeStyle').map(([, , color]) => color);

test('a harvested plot strokes its driven stretches in stubble and loses the blossoms on them', () => {
  // A copy, straightened as a tractor's plot is, so the others are left as they are.
  const patch = { ...texturedPatches.get('canola')![0] };
  straighten(patch);
  buildNow([patch]);
  const fill = patch.fill!;
  const route = rowRoute(patch.fitAt(1).spec, 0);
  const harvest = harvestOf(route, route.length / 2, fill.lines);
  const drawn = (growth: number, withHarvest: boolean) => {
    const { context, log } = recordingContext();
    const asked = { of: () => harvest, colors: stubble };
    drawPatch(
      context,
      patch,
      lattice.toWorld,
      growth,
      lineFit(1),
      {},
      withHarvest ? asked : undefined,
    );
    return log as unknown[][];
  };
  const [plain, harvested] = [drawn(1, false), drawn(1, true)];
  // Stubble goes over the lines, after them; nothing else changes but the blossoms.
  assert.ok(stubble.every((color) => strokeColors(harvested).includes(color)));
  assert.ok(!stubble.some((color) => strokeColors(plain).includes(color)));
  const gone = fill.blossoms!.reduce(
    (count, { opens, lines }) =>
      count + opens.filter((open, i) => isHarvested(harvest, lines![i], open)).length,
    0,
  );
  assert.ok(gone > 0);
  const rects = (log: unknown[][]) => log.filter(([op]) => op === 'rect').length;
  assert.equal(rects(plain) - rects(harvested), gone);
  // Still growing, the harvest waits for the lines.
  assert.deepEqual(drawn(0.5, true), drawn(0.5, false));
});

test('every texture shown draws each plot exactly as before', () => {
  [...texturedPatches.values()].flat().forEach((patch) => {
    assert.deepEqual(drawnWith(patch, ALL_TEXTURES), drawnWith(patch));
  });
});

test('a texture off keeps its plots’ lines and solid, and drops only its marks', () => {
  (['canola', 'speckles', 'edges'] as const).forEach((texture) => {
    const off = { ...ALL_TEXTURES, [texture]: false };
    texturedPatches.get(texture)!.forEach((patch) => {
      const [on, hidden] = [drawnWith(patch), drawnWith(patch, off)];
      const spec = patch.fill!.spec;
      if (spec.kind === 'road') throw new Error('a plot');
      // The same lines, corner for corner, in the plot's own colours only.
      assert.deepEqual(strokedCorners(hidden), strokedCorners(on));
      strokeColors(hidden).forEach((color) => assert.ok(spec.colors.includes(color as string)));
      // No blossoms or flecks, and no strip's solid.
      assert.equal(hidden.filter(([op]) => op === 'rect').length, 0);
      assert.equal(hidden.filter(([op]) => op === 'fillRect').length, 0);
      // The solid is still there.
      const fills = (log: unknown[][]) =>
        log.filter(([op, key]) => op === 'set' && key === 'fillStyle')[0];
      assert.deepEqual(fills(hidden), fills(on));
      // Some mark was there to drop.
      const marks = (log: unknown[][]) =>
        log.filter(([op]) => op === 'rect' || op === 'fillRect').length;
      const tinted = patch.fill!.lines.some((line) => line.untinted);
      assert.ok(marks(on) > 0 || tinted, `${texture} plot has something to hide`);
    });
    // Plots of the other textures, and plain ones, are drawn as before.
    [...texturedPatches]
      .filter(([key]) => key !== texture)
      .flatMap(([, patches]) => patches)
      .forEach((patch) => assert.deepEqual(drawnWith(patch, off), drawnWith(patch)));
  });
});

// --- Farmsteads (pind.ts) ---

console.log('farmsteads (pind)');

/** The default seed's land, about as far as the view pans, with each tile's farmsteads. */
const pindTiles = createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
  .tilesIn({ x: -2 * COLS, y: -2 * ROWS, w: 5 * COLS, h: 5 * ROWS })
  .map((tile) => ({
    tile,
    farmsteads: chooseFarmsteads(tile.seed, tile.layout, fieldsPalette()),
  }));
const allFarmsteads = pindTiles.flatMap(({ farmsteads }) => farmsteads);

test('farmsteads: the same seed gives the same ones, each plot by itself', () => {
  pindTiles.slice(0, 8).forEach(({ tile, farmsteads }) => {
    assert.deepEqual(chooseFarmsteads(tile.seed, tile.layout, fieldsPalette()), farmsteads);
    // A plot's choice does not hang on the others: alone in its layout it is chosen the same.
    tile.layout.plots.forEach((plot) => {
      const alone = chooseFarmsteads(tile.seed, { ...tile.layout, plots: [plot] }, fieldsPalette());
      assert.deepEqual(
        alone,
        farmsteads.filter((farmstead) => farmstead.plot === plot),
      );
    });
  });
  // Another seed, other farmsteads.
  const other = createLand({ seed: 'malwa', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn({ x: 0, y: 0, w: COLS, h: ROWS })
    .flatMap((tile) => chooseFarmsteads(tile.seed, tile.layout, fieldsPalette()));
  assert.notDeepEqual(
    other.map(({ plot }) => [plot.x, plot.y]),
    pindTiles[0].farmsteads.map(({ plot }) => [plot.x, plot.y]),
  );
});

test('farmsteads: small to medium plots with a road or laneway along their front, never canola', () => {
  assert.ok(allFarmsteads.length > 20, `${allFarmsteads.length} farmsteads`);
  pindTiles.forEach(({ tile, farmsteads }) =>
    farmsteads.forEach(({ plot, front }) => {
      assert.ok(wayAlong(plot, front, tile.layout), `${tile.seed} ${plot.x},${plot.y} faces a way`);
      assert.ok(!isCanola(plot, tile.seed, fieldsPalette()));
      assert.ok(
        Math.min(plot.w, plot.h) >= PIND_SIDES[0] && Math.max(plot.w, plot.h) <= PIND_SIDES[1],
      );
      assert.ok(Math.max(plot.w, plot.h) / Math.min(plot.w, plot.h) <= PIND_ASPECT);
    }),
  );
  // Both roads and laneways have farmsteads by them, and plots of every kind but canola.
  const kinds = new Set(
    pindTiles.flatMap(({ tile, farmsteads }) =>
      farmsteads.map(({ plot, front }) => wayAlong(plot, front, tile.layout)),
    ),
  );
  assert.deepEqual([...kinds].sort(), ['laneway', 'road']);
});

test('farmsteads: a road beats a laneway for the front, and a plot by no way is never one', () => {
  pindTiles.forEach(({ tile }) =>
    candidates(tile.seed, tile.layout, fieldsPalette()).forEach(({ plot, front }) => {
      const sides = (['top', 'right', 'bottom', 'left'] as const).map((side) =>
        wayAlong(plot, side, tile.layout),
      );
      if (sides.includes('road')) assert.equal(wayAlong(plot, front, tile.layout), 'road');
    }),
  );
  const unbordered = pindTiles.flatMap(({ tile }) =>
    tile.layout.plots.filter((plot) =>
      (['top', 'right', 'bottom', 'left'] as const).every(
        (side) => !wayAlong(plot, side, tile.layout),
      ),
    ),
  );
  assert.ok(unbordered.length > 0, 'some plots have only bunds round them');
  assert.ok(unbordered.every((plot) => !allFarmsteads.some((f) => f.plot === plot)));
});

test('farmsteads: about PIND_SHARE of the plots that may be one are, so a view has one or two', () => {
  const may = sum(
    pindTiles.map(({ tile }) => candidates(tile.seed, tile.layout, fieldsPalette()).length),
  );
  const share = allFarmsteads.length / may;
  assert.ok(
    share > PIND_SHARE * 0.7 && share < PIND_SHARE * 1.3,
    `${allFarmsteads.length} of ${may}`,
  );
  // The default view (the canvas at zoom 1) shows one or two.
  const inView = pindTiles.flatMap(({ tile, farmsteads }) =>
    farmsteads.filter(({ plot }) => {
      const [x, y] = lattice.toWorld(tile.x + plot.x + plot.w / 2, tile.y + plot.y + plot.h / 2);
      return x > 0 && x < CANVAS && y > 0 && y < CANVAS;
    }),
  );
  assert.ok(inView.length >= 1 && inView.length <= 2, `${inView.length} in the default view`);
});

/** A tile with a farmstead, its plot patches, and those with the yards in. */
const yardTile = (() => {
  const { tile, farmsteads } = pindTiles.find(({ farmsteads }) => farmsteads.length > 0)!;
  const plots = plotPatches(tile, lattice.toWorld, fieldsPalette());
  const yarded = withYards(plots, tile, farmsteads, (plot) =>
    yardPatch(plot, tile, lattice.toWorld, yardPlot),
  );
  return { tile, farmsteads, plots, yarded };
})();
const pick = ({ x, y, w, h }: LatticeRect) => ({ x, y, w, h });
const isFarmsteadIn = (farmsteads: Farmstead[], plot: Plot) =>
  farmsteads.some((farmstead) => farmstead.plot === plot);

test('a yard takes its farmstead plot’s place, and every other plot is the same patch', () => {
  const { tile, farmsteads, plots, yarded } = yardTile;
  assert.equal(yarded.length, plots.length);
  tile.layout.plots.forEach((plot, i) => {
    if (!isFarmsteadIn(farmsteads, plot)) {
      assert.equal(yarded[i], plots[i]);
      return;
    }
    assert.notEqual(yarded[i], plots[i]);
    // On the same plot, growing on the same clock.
    const { x, y, w, h, bounds, delay, span } = yarded[i];
    assert.deepEqual({ x, y, w, h, bounds }, { ...pick(plots[i]), bounds: plots[i].bounds });
    assert.deepEqual([delay, span], [0, 1]);
  });
  // With farmsteads off the scene draws `plots`: they are exactly the ordinary patches.
  const again = plotPatches(tile, lattice.toWorld, fieldsPalette());
  assert.deepEqual(
    plots.map(({ underlay, wanted }) => [underlay, wanted.spec]),
    again.map(({ underlay, wanted }) => [underlay, wanted.spec]),
  );
});

test('a yard is bare packed earth: a flat Olivary solid with sparse lines in a close tone', () => {
  const { tile, farmsteads, plots, yarded } = yardTile;
  const i = tile.layout.plots.findIndex((plot) => isFarmsteadIn(farmsteads, plot));
  const [yard, field] = [yarded[i], plots[i]];
  assert.equal(yard.underlay, '#695936'); // Olivary
  const spec = yard.wanted.spec;
  assert.ok(spec.kind !== 'road');
  if (spec.kind === 'road') return;
  // No blossoms, flecks, tints or strip.
  assert.deepEqual(
    [spec.blossoms, spec.speckle, spec.tints, spec.edge],
    [undefined, undefined, undefined, undefined],
  );
  assert.deepEqual(spec.colors, ['#3F3A27']); // Graphite
  // Close to the solid: a small step in OKLCH lightness, not a crop colour.
  const [ground, line] = [oklch(yardPlot.underlay)!, oklch(yardPlot.lines[0])!];
  assert.ok(Math.abs(ground.l - line.l) < 0.2, `${ground.l} vs ${line.l}`);
  // Sparse: about a third as many lines each way as a field of its size, at any zoom.
  [1, 0.5, 2].forEach((spacing) => {
    patchesToBuild([yard, field], spacing);
    const [y, f] = [yard.wanted.spec, field.wanted.spec];
    assert.ok(y.columns * y.rows * 4 < f.columns * f.rows, `spacing ${spacing}`);
  });
});

test('no hay on or right beside a farmstead while farmsteads are shown', () => {
  // The scene hides these mounds while the pind layer is on (`standsOn`); off, they are back.
  assert.ok(HAY_PIND_GAP >= 4);
  const manyTiles = ['punjab', 'malwa', 'doaba', 'majha'].flatMap((seed) =>
    createLand({ seed, cols: COLS, rows: ROWS, plantingDensity: 0.06 })
      .tilesIn({ x: -2 * COLS, y: -2 * ROWS, w: 5 * COLS, h: 5 * ROWS })
      .map((tile) => ({
        tile,
        farmsteads: chooseFarmsteads(tile.seed, tile.layout, fieldsPalette()),
      })),
  );
  const held = manyTiles.flatMap(({ tile, farmsteads }) => {
    const ground = tile.layout.plots.filter((plot) =>
      isPlainGround(plot, tile.seed, fieldsPalette()),
    );
    const shapes = moundShapes(tile.seed);
    const mounds = placeMounds({ seed: tile.seed, layout: tile.layout, plots: ground, shapes });
    const plots = farmsteads.map(({ plot }) => plot);
    return mounds.filter((mound) => standsOn(plots, mound, HAY_PIND_GAP));
  });
  assert.ok(held.length > 0, 'some farmstead plots, or plots right beside them, would have hay');
  pindTiles.forEach(({ tile, farmsteads }) =>
    tile.layout.plots
      .filter((plot) => !isFarmsteadIn(farmsteads, plot))
      .forEach((plot) => {
        const middle = { x: plot.x + plot.w / 2, y: plot.y + plot.h / 2 };
        assert.ok(
          !standsOn(
            farmsteads.map((f) => f.plot),
            middle,
          ),
        );
      }),
  );
});

// --- Farmstead buildings (pind.ts, pind-draw.ts) ---

const buildingArea = (b: Parameters<typeof piecesOf>[0]) =>
  sum(piecesOf(b).map(area)) - (b.courtyard ? area(b.courtyard) : 0);

test('buildings: three to six a farmstead, the first the largest, with a courtyard inside it', () => {
  assert.ok(
    allFarmsteads.filter(({ buildings }) => buildings[0].courtyard).length >
      allFarmsteads.length * 0.7,
  );
  allFarmsteads.forEach(({ buildings }) => {
    assert.ok(buildings.length >= 3 && buildings.length <= 6, `${buildings.length} buildings`);
    const [largest, ...rest] = buildings;
    rest.forEach((b) => assert.ok(area(largest) > area(b)));
    const yard = largest.courtyard!;
    // Every largest big enough to hold one has its courtyard.
    if (!yard) {
      assert.ok(Math.min(largest.w, largest.h) < 8, 'the largest has a courtyard');
      return;
    }
    assert.ok(
      yard.x >= largest.x + 2 &&
        yard.y >= largest.y + 2 &&
        yard.x + yard.w <= largest.x + largest.w - 2 &&
        yard.y + yard.h <= largest.y + largest.h - 2,
    );
  });
  allFarmsteads.forEach(({ buildings: [, ...rest] }) =>
    rest.forEach((b) => assert.equal(b.courtyard, undefined)),
  );
});

test('buildings: big, several times a tree crown, filling about a quarter of the plot or more', () => {
  // Crown footprints, in cells: one per block a crown covers seen from above.
  const crowns = SEEDS.slice(0, 8)
    .flatMap((seed) => shapesOf('tree', seed))
    .map(({ voxels }) => new Set(voxels.map(({ i, j }) => `${i},${j}`)).size);
  const [crown, widest] = [mean(crowns), Math.max(...crowns)];
  const covers: number[] = [];
  allFarmsteads.forEach(({ plot, buildings }) => {
    // Every building's footprint is more than a tree crown's, the largest several times it.
    buildings.forEach((b) =>
      assert.ok(buildingArea(b) > widest, `${buildingArea(b)} vs ${widest}`),
    );
    const largest = buildingArea(buildings[0]);
    assert.ok(largest > 3 * crown && largest > 2 * widest, `largest ${largest} vs ${crown}`);
    covers.push(sum(buildings.map(buildingArea)) / area(plot));
  });
  covers.sort((a, b) => a - b);
  const median = covers[covers.length >> 1];
  assert.ok(median > 0.2 && median < 0.5, `median cover ${median}`);
});

test('buildings: rectangles and L-shapes, dead straight and square to the lattice', () => {
  let ls = 0;
  allFarmsteads.forEach(({ buildings }) =>
    buildings.forEach((b) => {
      const outline = outlineOf(b);
      assert.ok(outline.length === 4 || outline.length === 6);
      if (outline.length === 6) ls++;
      outline.forEach(([x, y], i) => {
        const [nx, ny] = outline[(i + 1) % outline.length];
        assert.ok(x === nx || y === ny, 'every edge runs along the lattice');
      });
      // The pieces tile the footprint without overlapping.
      const pieces = piecesOf(b);
      const notch = b.notch ? area(b.notch) : 0;
      assert.ok(Math.abs(sum(pieces.map(area)) - (area(b) - notch)) < 1e-9);
      pieces.forEach((p, i) => pieces.slice(i + 1).forEach((q) => assert.ok(!overlaps(p, q))));
      if (b.notch) {
        assert.ok(b.notch.w < b.w && b.notch.h < b.h);
        assert.ok(b.notch.x === b.x || b.notch.x + b.notch.w === b.x + b.w);
        assert.ok(b.notch.y === b.y || b.notch.y + b.notch.h === b.y + b.h);
      }
      assert.ok(b.levels === 2 || b.levels === 4, 'one or two storeys, low');
    }),
  );
  assert.ok(ls > 0, 'some L-shapes');
});

test('buildings: inside the compound wall, a lane apart, clear of every tree and bush', () => {
  pindTiles.forEach(({ tile, farmsteads }) => {
    const reach = {
      tree: Math.max(...shapesOf('tree', tile.seed).map((plant) => spriteReach(plant))),
      bush: Math.max(...shapesOf('bush', tile.seed).map((plant) => spriteReach(plant))),
    };
    farmsteads.forEach(({ plot, buildings, wall }) => {
      const inside = { x: plot.x + 1.5, y: plot.y + 1.5, w: plot.w - 3, h: plot.h - 3 };
      buildings.forEach((b, i) => {
        assert.ok(
          b.x >= inside.x &&
            b.y >= inside.y &&
            b.x + b.w <= inside.x + inside.w &&
            b.y + b.h <= inside.y + inside.h,
          'inside the wall',
        );
        wall.forEach((piece) => assert.ok(!overlaps(piece, b)));
        buildings.slice(i + 1).forEach((other) => assert.ok(gapBetween(b, other) >= LANE[0]));
        tile.layout.plantings.forEach((planting) =>
          assert.ok(
            distanceTo(b, planting) >= reach[planting.kind] + riseOf(b) - 1e-9,
            'under a plant',
          ),
        );
      });
    });
  });
});

test('buildings: about half brick, at least one and never all', () => {
  let brick = 0;
  let all = 0;
  allFarmsteads.forEach(({ buildings }) => {
    const n = buildings.filter((b) => b.brick).length;
    assert.ok(n >= 1 && n < buildings.length, `${n} of ${buildings.length}`);
    brick += n;
    all += buildings.length;
  });
  assert.ok(brick / all > 0.35 && brick / all < 0.65, `${brick} of ${all}`);
});

test('the compound wall: straight pieces inside the plot, round the yard, with a gate at the front', () => {
  allFarmsteads.forEach(({ plot, front, wall, buildings }) => {
    assert.equal(wall.length, 5);
    wall.forEach((piece) => {
      assert.ok(Math.min(piece.w, piece.h) === 1, 'one cell thick');
      assert.ok(
        piece.x >= plot.x &&
          piece.y >= plot.y &&
          piece.x + piece.w <= plot.x + plot.w &&
          piece.y + piece.h <= plot.y + plot.h,
      );
    });
    // The two front pieces leave a gap, and no building stands right behind it.
    const [a, b] = wall;
    const across = front === 'top' || front === 'bottom';
    const gap = across
      ? { x: Math.min(a.x + a.w, b.x + b.w), y: a.y, w: Math.abs(b.x - (a.x + a.w)), h: 1 }
      : { x: a.x, y: Math.min(a.y + a.h, b.y + b.h), w: 1, h: Math.abs(b.y - (a.y + a.h)) };
    assert.ok((across ? gap.w : gap.h) >= 4, 'a gate wide enough to see');
    // Off to the side by a lane at least, and never right behind it.
    buildings.forEach((building) => {
      assert.ok(gapBetween(building, gap) >= 2, 'the gate is clear');
      const inLine = across
        ? building.x < gap.x + gap.w && gap.x < building.x + building.w
        : building.y < gap.y + gap.h && gap.y < building.y + building.h;
      if (inLine) assert.ok(gapBetween(building, gap) >= 5, 'nothing right behind the gate');
    });
  });
});

test("farmstead colours are Varun's seven and one mix; roofs Horseradish, red only in brick", () => {
  const seven = ['#E5DDC2', '#D5B675', '#AE8757', '#B26444', '#695936', '#3F3A27', '#201A06'];
  const { plaster, brick, wall, openings, courtyard } = overlayPalette.pind;
  const used = [
    ...Object.values(plaster),
    ...Object.values(brick),
    ...Object.values(wall),
    openings,
    courtyard,
    yardPlot.underlay,
    ...yardPlot.lines,
  ];
  const mixes = used.filter((color) => !seven.includes(color));
  assert.deepEqual([...new Set(mixes)], ['#774f36'], 'Mars–Graphite midpoint only');
  assert.equal(plaster.roof, '#E5DDC2');
  assert.equal(brick.roof, '#E5DDC2');
  assert.deepEqual([plaster.lit, plaster.shade, plaster.rim], ['#D5B675', '#AE8757', '#AE8757']);
  assert.deepEqual([brick.lit, brick.rim, wall.top], ['#B26444', '#B26444', '#B26444']);
  assert.equal(openings, '#201A06');
  // The rim is darker than the roof, so each roof reads as an outlined rectangle.
  [plaster, brick].forEach((tones) => assert.ok(oklch(tones.rim)!.l < oklch(tones.roof)!.l - 0.1));
});

test('ring trees: four to ten, the tile’s own tree shapes, round the yard’s inside edge', () => {
  pindTiles.forEach(({ tile, farmsteads }) => {
    const shapes = treeShapes(tile.seed);
    // The same shapes as the tile's other trees.
    assert.deepEqual(shapes.map(signature), shapesOf('tree', tile.seed).map(signature));
    farmsteads.forEach(({ plot, trees }) => {
      assert.ok(trees.length >= 4 && trees.length <= 10, `${trees.length} trees`);
      trees.forEach(({ x, y, shape }) => {
        assert.ok(shape >= 0 && shape < shapes.length);
        const nearest = Math.min(x - plot.x, plot.x + plot.w - x, y - plot.y, plot.y + plot.h - y);
        assert.ok(Math.abs(nearest - 3) < 1e-9, 'three cells in from the edge, inside the wall');
      });
    });
  });
});

test('ring trees never overlap a building, and stand thickest away from the way', () => {
  let [front, back] = [0, 0];
  pindTiles.forEach(({ tile, farmsteads }) => {
    const reaches = treeShapes(tile.seed).map((shape) => spriteReach(shape));
    farmsteads.forEach(({ plot, front: side, buildings, trees }) => {
      trees.forEach((tree) => {
        buildings.forEach((b) =>
          assert.ok(distanceTo(b, tree) >= reaches[tree.shape] + riseOf(b), 'a crown on a roof'),
        );
        const toFront = {
          top: tree.y - plot.y,
          bottom: plot.y + plot.h - tree.y,
          left: tree.x - plot.x,
          right: plot.x + plot.w - tree.x,
        }[side];
        const depth = side === 'top' || side === 'bottom' ? plot.h : plot.w;
        if (toFront < 3 + 1e-9) front++;
        if (toFront > depth - 3 - 1e-9) back++;
      });
    });
  });
  assert.ok(back > 3 * front, `${back} at the back, ${front} at the front`);
});

test('a shadow is the hull of a footprint swept along the light', () => {
  const hull = convexHull([
    [0, 0],
    [2, 0],
    [2, 1],
    [0, 1],
    [1, 3],
    [3, 3],
    [3, 4],
    [1, 4],
  ]);
  assert.equal(hull.length, 6);
  assert.ok(hull.some(([x, y]) => x === 0 && y === 0) && hull.some(([x, y]) => x === 3 && y === 4));
});

/**
 * Camera drift
 */

const driftLimits = {
  size: { x: CANVAS, y: CANVAS },
  reach: { x: 2 * CANVAS, y: 2 * CANVAS },
  zoomRange: ZOOM,
};
const driftSteps = 2000;
const offsetGap = (a: { x: number; y: number; zoom: number }, b: typeof a) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.zoom - b.zoom));

test('the drift loop closes at every loop length: the same at 0 and 1, no bigger a step across the seam', () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const drift = createDrift(seed);
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      const loops = loopsPerRun(loopSeconds);
      const at = (i: number) => drift(i / driftSteps, loops);
      assert.ok(offsetGap(at(0), at(driftSteps)) < 1e-9, `${seed} ${loopSeconds} s closes`);
      // Each loop ends where it began, not only the run.
      const loopEnd = drift(1 / loops, loops);
      assert.ok(offsetGap(at(0), loopEnd) < 1e-9, `${seed} ${loopSeconds} s: one loop closes`);
      let most = 0;
      for (let i = 1; i < driftSteps; i++) most = Math.max(most, offsetGap(at(i), at(i - 1)));
      const seam = offsetGap(at(driftSteps - 1), at(0));
      assert.ok(seam <= most * 1.0001, `${seed} ${loopSeconds} s: seam ${seam} against ${most}`);
      assert.ok(most < 0.03 * loops, `${seed} ${loopSeconds} s: smooth, most step ${most}`);
    }
  }
});

test('the run is 120 s; loops of 120, 60, 40, 20 and 10 s divide it, 60 s by default', () => {
  assert.equal(RUN_SECONDS, 120);
  assert.deepEqual(DRIFT_RANGES.loopSeconds, [120, 60, 40, 20, 10]);
  assert.equal(DRIFT_DEFAULTS.loopSeconds, 60);
  assert.equal(loopsPerRun(DRIFT_DEFAULTS.loopSeconds), 2);
  assert.deepEqual(
    DRIFT_RANGES.loopSeconds.map((s) => loopsPerRun(s)),
    [1, 2, 3, 6, 12],
  );
  for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
    const loops = loopsPerRun(loopSeconds);
    assert.ok(Number.isInteger(RUN_SECONDS / loopSeconds), `${loopSeconds} s divides the run`);
    assert.equal(loops * loopSeconds, RUN_SECONDS);
  }
  assert.equal(DRIFT_DEFAULTS.drift, false);
  assert.equal(DRIFT_DEFAULTS.panAmount, 1);
  assert.equal(DRIFT_DEFAULTS.panAmount, DRIFT_RANGES.panAmount.max);
  assert.equal(DRIFT_DEFAULTS.zoomAmount, 0.2);
  assert.equal(DRIFT_DEFAULTS.move, 'glide');
  assert.deepEqual(DRIFT_RANGES.move, ['glide', 'wander']);
});

test('changing the loop length part way keeps the view where it is, and the run still closes', () => {
  const drift = createDrift('punjab');
  const lengths = DRIFT_RANGES.loopSeconds;
  for (const from of lengths) {
    for (const to of lengths) {
      for (const playhead of [0, 0.013, 0.37, 0.5, 0.999]) {
        for (const fromPhase of [0, 0.42]) {
          const [a, b] = [loopsPerRun(from), loopsPerRun(to)];
          const phase = phaseAfterChange(playhead, a, fromPhase, b);
          assert.ok(phase >= 0 && phase < 1, `phase ${phase}`);
          const label = `${from} → ${to} s at ${playhead}`;
          assert.ok(
            offsetGap(drift(playhead, a, fromPhase), drift(playhead, b, phase)) < 1e-9,
            label,
          );
          // A whole number of loops still fits the run, so its end meets its start.
          assert.ok(offsetGap(drift(0, b, phase), drift(1, b, phase)) < 1e-9, `${label} closes`);
        }
      }
    }
  }
});

test('the grow-in still takes 5.6 s (0.7 of the old 8 s run) and then holds', () => {
  assert.equal(GROWN_SECONDS, 0.7 * 8);
  const playheadAt = (seconds: number) => seconds / RUN_SECONDS;
  assert.equal(growthAt(0), 0);
  assert.ok(Math.abs(growthAt(playheadAt(2.8)) - 0.5) < 1e-12);
  assert.ok(growthAt(playheadAt(5.59)) < 1);
  assert.equal(growthAt(playheadAt(5.6)), 1);
  for (const seconds of [6, 10, 20, 39.9, 60, 119.9])
    assert.equal(growthAt(playheadAt(seconds)), 1);
  // The same seconds as the old run's growth, playhead / 0.7 of 8 s.
  for (const seconds of [0.5, 1, 3, 5]) {
    assert.ok(Math.abs(growthAt(playheadAt(seconds)) - seconds / 8 / 0.7) < 1e-12);
  }
});

test('the drift is the same for a seed, differs between seeds, and its channels differ', () => {
  const a = createDrift('punjab');
  const b = createDrift('punjab');
  const c = createDrift('punjab-2');
  for (let i = 0; i < 50; i++) assert.deepEqual(a(i / 50), b(i / 50));
  const ts = Array.from({ length: 50 }, (_, i) => i / 50);
  assert.ok(ts.some((t) => offsetGap(a(t), c(t)) > 0.1));
  assert.ok(ts.some((t) => Math.abs(a(t).x - a(t).y) > 0.1));
  assert.ok(ts.some((t) => Math.abs(a(t).x - a(t).zoom) > 0.1));
});

test('the drift swings well out each way and never past ±1', () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const drift = createDrift(seed);
    const xs = Array.from({ length: driftSteps }, (_, i) => drift(i / driftSteps));
    for (const channel of ['x', 'y', 'zoom'] as const) {
      const values = xs.map((o) => o[channel]);
      assert.ok(Math.max(...values.map(Math.abs)) <= 1, `${seed} ${channel} within ±1`);
      assert.ok(Math.max(...values) - Math.min(...values) > 0.8, `${seed} ${channel} swings`);
    }
  }
});

test('softLimit leaves the middle alone, bends smoothly into the limits and never passes them', () => {
  assert.equal(softLimit(0.3, -1, 1, 0.2), 0.3);
  assert.equal(softLimit(0.8, -1, 1, 0.2), 0.8);
  for (const v of [0.9, 1, 2, 50, -0.9, -1, -2, -50]) {
    const out = softLimit(v, -1, 1, 0.2);
    assert.ok(Math.abs(out) <= 1 && Math.abs(out) <= Math.abs(v), `${v} → ${out}`);
  }
  // Same slope either side of where the bend starts.
  const slope = (v: number) =>
    (softLimit(v + 1e-6, -1, 1, 0.2) - softLimit(v - 1e-6, -1, 1, 0.2)) / 2e-6;
  assert.ok(Math.abs(slope(0.8) - 1) < 1e-3);
  // Rises all the way.
  for (let v = -3; v < 3; v += 0.01) {
    assert.ok(softLimit(v + 0.01, -1, 1, 0.2) >= softLimit(v, -1, 1, 0.2));
  }
});

test('the drifted view stays within the pan reach and zoom limits, wherever the user is', () => {
  const drift = createDrift('punjab');
  const centres = [
    { pan: { x: 0, y: 0 }, zoom: 1 },
    { pan: { x: 2 * CANVAS, y: -2 * CANVAS }, zoom: ZOOM.min },
    { pan: { x: -2 * CANVAS, y: 2 * CANVAS }, zoom: ZOOM.max },
  ];
  for (const centre of centres) {
    for (let i = 0; i < 400; i++) {
      const view = driftedView(
        centre,
        drift(i / 400),
        { panAmount: 1, zoomAmount: 0.5 },
        driftLimits,
      );
      assert.ok(view.zoom >= ZOOM.min && view.zoom <= ZOOM.max, `zoom ${view.zoom}`);
      assert.ok(Math.abs(view.pan.x) <= 2 * CANVAS && Math.abs(view.pan.y) <= 2 * CANVAS);
    }
  }
});

test('at zoom amount 1 the zoom swings between half and double, positive, inside the limits, and the loop closes', () => {
  assert.equal(DRIFT_RANGES.zoomAmount.max, 1);
  const params = { panAmount: 1, zoomAmount: DRIFT_RANGES.zoomAmount.max };
  for (const seed of ['punjab', 'malwa', 'doaba']) {
    const drift = createDrift(seed);
    for (const zoom of [ZOOM.min, 0.5, 1, 1.5, ZOOM.max]) {
      const centre = { pan: { x: 0, y: 0 }, zoom };
      for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
        const loops = loopsPerRun(loopSeconds);
        const at = (playhead: number) =>
          driftedView(centre, drift(playhead, loops), params, driftLimits);
        for (let i = 0; i <= 400; i++) {
          const view = at(i / 400);
          assert.ok(view.zoom > 0 && Number.isFinite(view.zoom), `${seed} ${zoom}: ${view.zoom}`);
          assert.ok(
            view.zoom >= ZOOM.min && view.zoom <= ZOOM.max,
            `${seed} ${zoom}: ${view.zoom}`,
          );
          // Never past half or double the user's zoom.
          assert.ok(view.zoom >= zoom / 2 - 1e-9 && view.zoom <= zoom * 2 + 1e-9);
          // The widest view built ahead is at least as wide as the one shown.
          const widest = widestView(centre, drift(i / 400, loops), params, driftLimits);
          assert.ok(widest.zoom <= view.zoom + 1e-12 && widest.zoom >= ZOOM.min);
          assert.deepEqual(widest.pan, view.pan);
        }
        const [start, end] = [at(0), at(1)];
        assert.ok(Math.abs(start.zoom - end.zoom) < 1e-9, `${seed} ${loopSeconds} s closes`);
        assert.ok(Math.abs(start.pan.x - end.pan.x) < 1e-6);
        assert.ok(Math.abs(start.pan.y - end.pan.y) < 1e-6);
      }
    }
    // From zoom 1 it reaches well out and well in.
    const zooms = Array.from(
      { length: 1000 },
      (_, i) =>
        driftedView({ pan: { x: 0, y: 0 }, zoom: 1 }, drift(i / 1000), params, driftLimits).zoom,
    );
    assert.ok(Math.min(...zooms) < 0.75 && Math.max(...zooms) > 1.4, `${seed} ${zooms.length}`);
  }
});

test("amounts up to 0.5 drift exactly as before: the zoom is the user's times (1 + amount) to the drift", () => {
  const drift = createDrift('punjab');
  for (const zoomAmount of [0.1, 0.2, 0.35, 0.5]) {
    for (let i = 0; i < 200; i++) {
      const offset = drift(i / 200);
      const view = driftedView(
        { pan: { x: 0, y: 0 }, zoom: 1 },
        offset,
        { panAmount: 0, zoomAmount },
        driftLimits,
      );
      // Well inside the limits at zoom 1, so nothing eases.
      assert.ok(Math.abs(view.zoom - (1 + zoomAmount) ** offset.zoom) < 1e-9);
    }
  }
});

test('at the defaults the middle wanders up to the pan amount (a whole canvas) and the zoom about ±20%', () => {
  const drift = createDrift('punjab');
  const centre = { pan: { x: 0, y: 0 }, zoom: 1 };
  const views = Array.from({ length: 1000 }, (_, i) =>
    driftedView(centre, drift(i / 1000), DRIFT_DEFAULTS, driftLimits),
  );
  const far = Math.max(...views.map(({ pan }) => Math.max(Math.abs(pan.x), Math.abs(pan.y))));
  const reach = DRIFT_DEFAULTS.panAmount * CANVAS;
  assert.ok(far > (reach * 3) / 5 && far <= reach + 1e-9, `wanders ${far}`);
  const zooms = views.map(({ zoom }) => zoom);
  assert.ok(Math.max(...zooms) <= 1.2 + 1e-9 && Math.min(...zooms) >= 1 / 1.2 - 1e-9);
  assert.ok(Math.max(...zooms) - Math.min(...zooms) > 0.2, 'breathes');
  // Zoomed in, the wander is as big on screen, so smaller on the land.
  const zoomedIn = driftedView(
    { pan: { x: 0, y: 0 }, zoom: 1 },
    drift(0.3),
    DRIFT_DEFAULTS,
    driftLimits,
  );
  const zoomedInMore = driftedView(
    { pan: { x: 0, y: 0 }, zoom: 1.5 },
    drift(0.3),
    DRIFT_DEFAULTS,
    driftLimits,
  );
  assert.ok(Math.abs(zoomedInMore.pan.x - (zoomedIn.pan.x * 1) / 1.5) < 1e-6);
});

test('no drift leaves the view as the user set it', () => {
  const centre = { pan: { x: 120, y: -40 }, zoom: 0.8 };
  const still = { x: 0, y: 0, zoom: 0 };
  assert.deepEqual(driftedView(centre, still, DRIFT_DEFAULTS, driftLimits), centre);
  const drift = createDrift('punjab');
  assert.deepEqual(
    driftedView(centre, drift(0.4), { panAmount: 0, zoomAmount: 0 }, driftLimits),
    centre,
  );
  assert.equal(DRIFT_DEFAULTS.drift, false);
});

test('the wander is unchanged by the glide: the same offsets as before for the same seed', () => {
  // Recorded from 60c925e, before the glide: (playhead, 3 loops, phase 0.2).
  const before: Record<string, number[][]> = {
    punjab: [
      [0.2323662648888563, -0.48500588499082453, 0.3392459127621964],
      [0.42438854387597064, -0.8936012743305386, 0.6097220658701099],
      [-0.08942012654252023, 0.8873008022423903, -0.4300031281237713],
      [-0.6952380173024961, 0.7348855434396985, -0.22315078073195121],
    ],
    malwa: [
      [0.160067467200316, 0.4356307958883524, -0.3219685679189794],
      [0.4209145021958379, 0.8926038095628724, -0.37421623747120497],
      [-0.29002683964896314, -0.5436653560931454, 0.3150038113353426],
      [-0.3575651103453448, -0.4279065240875714, 0.28103634980073977],
    ],
  };
  for (const [seed, values] of Object.entries(before)) {
    const drift = createDrift(seed);
    [0, 0.1234, 0.5, 0.77].forEach((playhead, i) => {
      const { x, y, zoom } = drift(playhead, 3, 0.2);
      assert.deepEqual([x, y, zoom], values[i], `${seed} at ${playhead}`);
    });
  }
});

/**
 * Glide
 */

const PATHS = Object.values(DRIFT_RANGES.zoomPath);
const glideSteps = 4000;
const origin = { pan: { x: 0, y: 0 }, zoom: 1 };
/** The glide's views over one loop at `loops` loops a run, from playhead 0 to just short of the loop's end. */
const glideViews = (
  path: (typeof PATHS)[number],
  centre = origin,
  panAmount = 1 / 3,
  loops = 1,
) => {
  const glide = createGlide(path);
  return Array.from({ length: glideSteps }, (_, i) =>
    driftedView(
      centre,
      glide(i / glideSteps / loops, loops),
      { panAmount, zoomAmount: 0.2 },
      driftLimits,
    ),
  );
};

test("the glide flies straight up the screen at a constant speed, x held at the user's centre", () => {
  for (const path of PATHS) {
    for (const centre of [origin, { pan: { x: 300, y: -500 }, zoom: 0.7 }]) {
      const views = glideViews(path, centre);
      const steps = views.slice(1).map((b, i) => b.pan.y - views[i].pan.y);
      assert.ok(
        steps.every((d) => d < 0),
        `${path}: always toward the top`,
      );
      const [least, most] = [Math.min(...steps), Math.max(...steps)];
      assert.ok(Math.abs(most - least) < 1e-9, `${path}: constant speed`);
      assert.ok(
        views.every(({ pan }) => pan.x === centre.pan.x),
        `${path}: x fixed`,
      );
      // Through the user's centre half-way, a third of the whole vertical span long.
      assert.ok(Math.abs(views[glideSteps / 2].pan.y - centre.pan.y) < 1e-9);
      const flown = views[0].pan.y - views[glideSteps - 1].pan.y - least;
      assert.ok(Math.abs(flown - (1 / 3) * 4 * CANVAS) < 1e-6, `${path}: flies ${flown}`);
    }
  }
});

test('the glide stays inside the pan reach at pan amount 1, sliding the flight back inside, still straight', () => {
  const centres = [
    origin,
    { pan: { x: 2 * CANVAS, y: -2 * CANVAS }, zoom: ZOOM.min },
    { pan: { x: -2 * CANVAS, y: 1.5 * CANVAS }, zoom: ZOOM.max },
  ];
  for (const path of PATHS) {
    for (const centre of centres) {
      for (const panAmount of [0.5, 1]) {
        const views = glideViews(path, centre, panAmount);
        views.forEach(({ pan, zoom }) => {
          assert.ok(Math.abs(pan.x) <= 2 * CANVAS && Math.abs(pan.y) <= 2 * CANVAS + 1e-9);
          assert.ok(zoom >= ZOOM.min && zoom <= ZOOM.max);
        });
        const steps = views.slice(1).map((b, i) => b.pan.y - views[i].pan.y);
        assert.ok(Math.max(...steps) - Math.min(...steps) < 1e-9, 'still constant speed');
      }
    }
    // At 1, from the bottom limit to the top.
    const full = glideViews(path, origin, 1);
    assert.ok(Math.abs(full[0].pan.y - 2 * CANVAS) < 1e-9);
    assert.ok(Math.abs(full[glideSteps - 1].pan.y + 2 * CANVAS) < (4 * CANVAS) / glideSteps + 1e-9);
  }
});

test('at the end of the loop the glide cuts back to the bottom and its first zoom', () => {
  for (const path of PATHS) {
    const glide = createGlide(path);
    const [first, last] = [GLIDE_ZOOM[path][0].zoom, GLIDE_ZOOM[path].at(-1)!.zoom];
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      const loops = loopsPerRun(loopSeconds);
      const [start, end] = [glide(0, loops), glide(1 / loops - 1e-9, loops)];
      assert.ok(
        Math.abs(start.y - 1) < 1e-9 && Math.abs(end.y + 1) < 1e-6,
        `${path} bottom to top`,
      );
      assert.ok(Math.abs(start.fixedZoom! - first) < 1e-9, `${path} starts at ${first}`);
      assert.ok(Math.abs(end.fixedZoom! - last) < 1e-6, `${path} ends at ${last}`);
      const again = glide(1 / loops, loops);
      assert.ok(Math.abs(again.y - 1) < 1e-9 && Math.abs(again.fixedZoom! - first) < 1e-9);
    }
  }
  assert.ok(
    !('glideFade' in driftModule) && !('GLIDE_PERIOD' in driftModule),
    'no fade, no repeat',
  );
});

test('the zoom paths, two moves each: push in 0.25 → 2 → 1, pull out 2 → 0.25 → 1, out and in 1 → 0.25 → 2', () => {
  assert.deepEqual(DRIFT_RANGES.zoomPath, {
    'push in': 'pushIn',
    'pull out': 'pullOut',
    'out and in': 'outAndIn',
  });
  assert.equal(DRIFT_DEFAULTS.zoomPath, 'pushIn');
  const table = (path: (typeof PATHS)[number]) =>
    GLIDE_ZOOM[path].map(({ at, zoom }) => [at, zoom]);
  assert.deepEqual(table('pushIn'), [
    [0, 0.25],
    [0.65, 2],
    [1, 1],
  ]);
  assert.deepEqual(table('pullOut'), [
    [0, 2],
    [0.65, 0.25],
    [1, 1],
  ]);
  assert.deepEqual(table('outAndIn'), [
    [0, 1],
    [0.65, 0.25],
    [1, 2],
  ]);
  for (const path of PATHS) {
    const points = GLIDE_ZOOM[path];
    // Its first two waypoints exactly, and the last as the loop ends (at 1 it has cut back).
    assert.ok(Math.abs(glideZoom(path, 0) - points[0].zoom) < 1e-12);
    assert.ok(Math.abs(glideZoom(path, points[1].at) - points[1].zoom) < 1e-12);
    assert.ok(Math.abs(glideZoom(path, 1 - 1e-12) - points[2].zoom) < 1e-9, `${path} ends`);
    const n = 12000;
    const zooms = Array.from({ length: n }, (_, i) => glideZoom(path, i / n));
    zooms.forEach((z) => assert.ok(z >= 0.25 - 1e-12 && z <= 2 + 1e-12, `${path} zoom ${z}`));
    // Never past a waypoint: between two it stays between their zooms, and only goes one way.
    points.slice(1).forEach((b, k) => {
      const a = points[k];
      const [lo, hi] = [Math.min(a.zoom, b.zoom), Math.max(a.zoom, b.zoom)];
      let before = a.zoom;
      for (let t = a.at + 0.001; t < b.at; t += 0.001) {
        const z = glideZoom(path, t);
        assert.ok(z >= lo - 1e-12 && z <= hi + 1e-12, `${path} overshoots at ${t}`);
        assert.ok(Math.sign(z - before) !== -Math.sign(b.zoom - a.zoom), `${path} turns at ${t}`);
        before = z;
      }
    });
    // The rate of change (in log zoom) has no jump inside the loop: at the middle
    // waypoint and everywhere between, and it comes to rest at the end.
    const rate = (t: number) =>
      (Math.log(glideZoom(path, t + 1e-7)) - Math.log(glideZoom(path, t - 1e-7))) / 2e-7;
    const [before, after] = [rate(points[1].at - 1e-5), rate(points[1].at + 1e-5)];
    assert.ok(Math.abs(before - after) < 2e-2, `${path} rate at the middle: ${before}, ${after}`);
    const rates = Array.from({ length: 999 }, (_, i) => rate((i + 1) / 1000));
    const steps = rates.slice(1).map((r, i) => Math.abs(r - rates[i]));
    assert.ok(Math.max(...steps) < 0.5, `${path} rate steps at most ${Math.max(...steps)}`);
    assert.ok(Math.abs(rate(1 - 1e-6)) < 1e-2, `${path} comes to rest`);
  }
});

test("the glide's zoom is the same however the user zooms and whatever the zoom amount", () => {
  for (const path of PATHS) {
    const glide = createGlide(path);
    for (let i = 0; i <= 200; i++) {
      const offset = glide(i / 200);
      for (const zoom of [ZOOM.min, 1, ZOOM.max]) {
        for (const zoomAmount of [0, 0.2, 1]) {
          const shown = driftedView(
            { pan: { x: 0, y: 0 }, zoom },
            offset,
            { panAmount: 1 / 3, zoomAmount },
            driftLimits,
          );
          assert.ok(Math.abs(shown.zoom - glideZoom(path, i / 200)) < 1e-9);
        }
      }
    }
  }
});

test('the glide builds lines for the nearest of 0.25, 0.5, 1 and 2', () => {
  assert.deepEqual(GLIDE_STAGES, [0.25, 0.5, 1, 2]);
  assert.equal(glideStage(0.25), 0.25);
  assert.equal(glideStage(0.34), 0.25);
  assert.equal(glideStage(0.36), 0.5);
  assert.equal(glideStage(1.3), 1);
  assert.equal(glideStage(1.5), 2);
  // Never more than half a rung off, so the spacing is within 2^(1/4) of the zoom's.
  for (let z = 0.25; z <= 2; z *= 1.01) {
    assert.ok(Math.abs(Math.log2(glideStage(z) / z)) <= 0.5 + 1e-9);
    const [want, built] = [lineFit(z).spacing, lineFit(glideStage(z)).spacing];
    assert.ok(Math.max(want / built, built / want) <= 2 ** 0.25 + 1e-9);
  }
  // Drawn at the zoom shown, no line is under 0.8 canvas units, whatever it was built for.
  for (let z = 0.25; z <= 2; z *= 1.05) assert.ok(lineFit(z).leastWidth * 4 * z >= 0.8 - 1e-9);
});

test('lines built ahead for another zoom are kept spare and swapped in when that zoom comes', () => {
  Object.assign(globalThis, { Path2D: RecordedPath });
  const tile = createLand({ seed: 'punjab', cols: COLS, rows: ROWS, plantingDensity: 0.06 })
    .tilesIn(WIDE)
    .find((t) => t.x === 0 && t.y === 0)!;
  const patches = plotPatches(tile, lattice.toWorld, fieldsPalette()).slice(0, 12);
  const [near, far] = [lineFit(1).spacing, lineFit(0.25).spacing];
  buildNow(patchesToBuild(patches, near));
  assert.equal(patchesToBuild(patches, near).length, 0);
  // Ahead for 0.25: each wants a job; build it as a worker would, then it is held spare.
  const jobs = patchesToPrepare(patches, far);
  assert.equal(jobs.length, patches.length);
  const drawn = patches.map((p) => p.fill);
  buildNow(patchesToBuild(patches, far));
  assert.ok(patches.every((p, i) => p.fill !== drawn[i] && p.spare?.[0] === drawn[i]));
  assert.equal(patchesToPrepare(patches, near).length, 0, 'the old lines are kept');
  // Back at 1: swapped in at once, nothing to build, and the 0.25 lines kept in turn.
  const farFills = patches.map((p) => p.fill);
  assert.equal(patchesToBuild(patches, near).length, 0);
  assert.ok(patches.every((p, i) => p.fill === drawn[i] && p.spare?.includes(farFills[i]!)));
  assert.equal(patchesToPrepare(patches, far).length, 0);
  assert.ok(patches.every((p) => (p.spare?.length ?? 0) <= 2));
});

test('changing the loop length part way keeps the glide where it is', () => {
  const glide = createGlide('pushIn');
  for (const from of DRIFT_RANGES.loopSeconds) {
    for (const to of DRIFT_RANGES.loopSeconds) {
      for (const playhead of [0.013, 0.37, 0.999]) {
        const [a, b] = [loopsPerRun(from), loopsPerRun(to)];
        const phase = phaseAfterChange(playhead, a, 0.1, b);
        assert.ok(offsetGap(glide(playhead, a, 0.1), glide(playhead, b, phase)) < 1e-9);
      }
    }
  }
});

test('a change of move or zoom path eases from one view to the other with no jump', () => {
  const wander = createDrift('punjab');
  const viewOf = (offset: ReturnType<typeof wander>) =>
    driftedView(origin, offset, DRIFT_DEFAULTS, driftLimits);
  const gap = (a: { pan: { x: number; y: number }; zoom: number }, b: typeof a) =>
    Math.max(
      Math.abs(a.pan.x - b.pan.x),
      Math.abs(a.pan.y - b.pan.y),
      Math.abs(Math.log(a.zoom / b.zoom)) * 100,
    );
  for (const [from, to] of [
    [wander, createGlide('pushIn')],
    [createGlide('pushIn'), createGlide('pullOut')],
  ]) {
    for (const playhead of [0.1, 0.6]) {
      const [f, t] = [viewOf(from(playhead)), viewOf(to(playhead))];
      assert.ok(gap(blendViews(f, t, 0), f) < 1e-9);
      assert.ok(gap(blendViews(f, t, 1), t) < 1e-9);
    }
    // Over 3 s (a thousand steps) no step is more than a few canvas units or a few % of zoom.
    let most = 0;
    const at = (i: number) => {
      const p = 0.3 + (i / 1000) * (3 / RUN_SECONDS);
      return blendViews(viewOf(from(p)), viewOf(to(p)), i / 1000);
    };
    for (let i = 1; i <= 1000; i++) most = Math.max(most, gap(at(i), at(i - 1)));
    assert.ok(most < 3, `most step ${most}`);
  }
});

console.log('title');

const titleLit = (row: number, col: number) => TITLE_ROWS[row]?.[col] === '#';
const TITLE_ON: TitleSwitch = { drift: true, move: 'glide', zoomPath: 'pushIn', title: true };

test('the title is exactly ਪਿੰਡ ਦਾ ਨਕਸ਼ਾ, and ਸ਼ as one code point is the same text', () => {
  assert.deepEqual(
    [...TITLE_TEXT].map((ch) => ch.codePointAt(0)),
    [0xa2a, 0xa3f, 0xa70, 0xa21, 0x20, 0xa26, 0xa3e, 0x20, 0xa28, 0xa15, 0xa38, 0xa3c, 0xa3e],
  );
  assert.equal(TITLE_TEXT, 'ਪਿੰਡ ਦਾ ਨਕਸ਼ਾ');
  const precomposed = '\u0a2a\u0a3f\u0a70\u0a21 \u0a26\u0a3e \u0a28\u0a15\u0a36\u0a3e';
  assert.equal(TITLE_TEXT.normalize('NFD'), precomposed.normalize('NFD'));
});

test('the bitmap is a rectangle of # and ., 18 rows tall', () => {
  assert.equal(TITLE_ROWS.length, 18);
  TITLE_ROWS.forEach((row) => {
    assert.equal(row.length, TITLE_ROWS[0].length);
    assert.match(row, /^[#.]+$/);
  });
});

test('three headline bars, one per word, apart across the spaces; only ਪ leaves its top open', () => {
  const cols = TITLE_ROWS[0].length;
  const barCols = Array.from({ length: cols }, (_, c) => HEADLINE_ROWS.some((r) => titleLit(r, c)));
  const runs: [number, number][] = [];
  barCols.forEach((on, c) => {
    if (!on) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === c - 1) last[1] = c;
    else runs.push([c, c]);
  });
  // Word by word: ਪਿੰਡ's bar breaks once, above ਪ between its arms; the others are whole.
  const inWord = TITLE_WORDS.map(({ cols: [a, b] }) => runs.filter(([s, e]) => s >= a && e <= b));
  assert.equal(runs.length, inWord.flat().length, 'no bar crosses a space');
  assert.deepEqual(
    inWord.map((r) => r.length),
    [2, 1, 1],
  );
  const pa = TITLE_WORDS[0].letters[1];
  const [gapFrom, gapTo] = [inWord[0][0][1] + 1, inWord[0][1][0] - 1];
  assert.ok(gapTo - gapFrom < 8 && inLetter(pa, { row: 8, col: gapFrom }));
  assert.ok(inLetter(pa, { row: 8, col: gapTo }));
  // Each word's bar spans its letters: from its first lit column to its last.
  TITLE_WORDS.forEach(({ cols: [a, b] }, w) => {
    const litCols = [];
    for (let c = a; c <= b; c++) if (TITLE_ROWS.some((_, r) => titleLit(r, c))) litCols.push(c);
    const bars = inWord[w];
    assert.ok(bars[0][0] <= litCols[0] + 2 && bars[bars.length - 1][1] >= litCols.at(-1)! - 2);
  });
  // The spaces between words are at least three dark columns wide.
  for (const [left, right] of [
    [TITLE_WORDS[0], TITLE_WORDS[1]],
    [TITLE_WORDS[1], TITLE_WORDS[2]],
  ]) {
    const lastLit = Math.max(...TITLE_LIT.filter((c) => c.col <= left.cols[1]).map((c) => c.col));
    const firstLit = Math.min(...TITLE_LIT.filter((c) => c.col >= right.cols[0]).map((c) => c.col));
    assert.ok(firstLit - lastLit - 1 >= 3, `gap ${firstLit - lastLit - 1}`);
  }
});

test('the small marks survive: the tippi above ਪਿੰਡ and the nukta under ਸ, each apart', () => {
  const [tippi, nukta] = [TITLE_WORDS[0].letters[2], TITLE_WORDS[2].letters[3]];
  assert.equal(tippi.sign, '\u0a70');
  assert.equal(nukta.sign, '\u0a3c');
  const cells = TITLE_LIT;
  for (const mark of [tippi, nukta]) {
    const own = cells.filter((c) => inLetter(mark, c));
    assert.ok(own.length >= 4, `${own.length} cells`);
    // No lit cell of another letter touches it, even at a corner.
    for (const { row, col } of own) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!titleLit(row + dr, col + dc)) continue;
          assert.ok(inLetter(mark, { row: row + dr, col: col + dc }), `${row + dr},${col + dc}`);
        }
      }
    }
  }
  assert.ok(
    Math.max(...cells.filter((c) => inLetter(tippi, c)).map((c) => c.row)) < HEADLINE_ROWS[0],
  );
  const sa = TITLE_WORDS[2].letters[2];
  const saBowl = Math.max(...cells.filter((c) => inLetter(sa, c) && c.col < 97).map((c) => c.row));
  assert.ok(Math.min(...cells.filter((c) => inLetter(nukta, c)).map((c) => c.row)) > saBowl);
});

test('every lit cell once; each outside the headline is in exactly one letter', () => {
  assert.equal(TITLE_LIT.length, TITLE_CELLS);
  const all = TITLE_ROWS.flatMap((row, r) =>
    [...row].flatMap((ch, c) => (ch === '#' ? [`${r},${c}`] : [])),
  );
  assert.deepEqual(TITLE_LIT.map(({ row, col }) => `${row},${col}`).sort(), all.sort());
  TITLE_LIT.filter(({ row }) => !HEADLINE_ROWS.includes(row)).forEach((cell) => {
    const letters = TITLE_WORDS.flatMap((w) => w.letters).filter((l) => inLetter(l, cell));
    assert.equal(letters.length, 1, `${cell.row},${cell.col}`);
  });
});

test('opacity 0 before the last move, eased up to 1 exactly a second later, 1 to the end', () => {
  assert.equal(FADE_SECONDS, 1);
  for (const zoomPath of Object.keys(GLIDE_ZOOM) as (keyof typeof GLIDE_ZOOM)[]) {
    const at = lastMoveAt(zoomPath);
    assert.equal(at, GLIDE_ZOOM[zoomPath][1].at);
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      const loops = loopsPerRun(loopSeconds);
      // The fade always ends before the loop does.
      assert.ok(at * loopSeconds + FADE_SECONDS < loopSeconds);
      const fps = 60;
      const frames = RUN_SECONDS * fps;
      let previous = 0;
      for (let f = 0; f < frames; f++) {
        const turn = (loops * f) / frames;
        const intoLoop = (turn - Math.floor(turn)) * loopSeconds;
        const since = intoLoop - at * loopSeconds;
        const opacity = titleOpacityAt({ ...TITLE_ON, zoomPath }, turn, loopSeconds);
        const where = `${zoomPath} ${loopSeconds}s at ${intoLoop.toFixed(3)}`;
        assert.ok(opacity >= 0 && opacity <= 1, where);
        if (since < -1e-9) assert.equal(opacity, 0, where);
        // On the frame the move starts, off by no more than rounding.
        else if (since <= 1e-9) assert.ok(opacity < 1e-12, where);
        else if (since >= FADE_SECONDS - 1e-9) assert.equal(opacity, 1, where);
        else assert.ok(opacity > previous && opacity < 1, `${where}: ${opacity} after ${previous}`);
        previous = since <= 1e-9 ? 0 : opacity;
      }
      // Exactly at the start and a second on, by the clock rather than the frame.
      const turnAt = (seconds: number) => seconds / loopSeconds;
      const atStart = titleOpacityAt(
        { ...TITLE_ON, zoomPath },
        turnAt(at * loopSeconds),
        loopSeconds,
      );
      assert.equal(atStart, 0);
      const done = at * loopSeconds + FADE_SECONDS;
      assert.equal(titleOpacityAt({ ...TITLE_ON, zoomPath }, turnAt(done), loopSeconds), 1);
      // Eased: slow at both ends, half way at half the time.
      const half = titleOpacityAt(
        { ...TITLE_ON, zoomPath },
        turnAt(at * loopSeconds + FADE_SECONDS / 2),
        loopSeconds,
      );
      assert.ok(Math.abs(half - 0.5) < 1e-9);
      const early = titleOpacityAt(
        { ...TITLE_ON, zoomPath },
        turnAt(at * loopSeconds + 0.1),
        loopSeconds,
      );
      assert.ok(early < 0.1, `${early}`);
    }
  }
});

test('the title is gone with drift off, in the wander, or with title off', () => {
  const finished = 0.99;
  assert.equal(titleOpacityAt(TITLE_ON, finished, 120), 1);
  for (const off of [{ drift: false }, { move: 'wander' as const }, { title: false }]) {
    assert.equal(titleOpacityAt({ ...TITLE_ON, ...off }, finished, 120), 0);
  }
  const calls: unknown[] = [];
  const stand = {
    fillStyle: '' as unknown,
    globalAlpha: 1,
    fillRect: (...args: number[]) => calls.push(args),
  };
  drawTitle(stand, titleLayout(1080, 1080, 2), 0);
  assert.equal(calls.length, 0);
});

/** The rectangles `drawTitle` fills, with the colour and opacity of each. */
const titleRects = (pixelRatio: number, opacity: number) => {
  const layout = titleLayout(1080, 1080, pixelRatio);
  const rects: { fill: unknown; alpha: number; r: number[] }[] = [];
  const stand = {
    fillStyle: '' as unknown,
    globalAlpha: 1,
    fillRect(...r: number[]) {
      rects.push({ fill: this.fillStyle, alpha: this.globalAlpha, r });
    },
  };
  drawTitle(stand, layout, opacity);
  return { layout, rects, alphaAfter: stand.globalAlpha };
};

test('drawn centred, about half as wide as the canvas (5-unit cells at ratio 1 and 2), white squares on whole device pixels over one-cell dark shadows', () => {
  for (const pixelRatio of [1, 2, 3]) {
    const layout = titleLayout(1080, 1080, pixelRatio);
    const cols = TITLE_ROWS[0].length;
    if (pixelRatio <= 2) assert.equal(layout.cell, 5, `cell ${layout.cell}`);
    assert.ok(Math.abs((cols * layout.cell) / 1080 - TITLE_WIDTH) < 0.025);
    assert.ok(Math.abs(layout.x + (cols * layout.cell) / 2 - 540) <= 1);
    assert.ok(Math.abs(layout.y + (TITLE_ROWS.length * layout.cell) / 2 - 540) <= 1);
    const { rects } = titleRects(pixelRatio, 1);
    const whole = (v: number) => Math.abs(v * pixelRatio - Math.round(v * pixelRatio)) < 1e-6;
    rects.forEach(({ r }) => assert.ok(r.every(whole)));
    const key = ([x, y]: number[]) =>
      `${Math.round((y - layout.y) / layout.cell)},${Math.round((x - layout.x) / layout.cell)}`;
    const whites = rects.filter(({ fill }) => fill === '#FFFFFF').map(({ r }) => key(r));
    const shadows = rects.filter(({ fill }) => fill === '#031114').map(({ r }) => key(r));
    assert.equal(whites.length + shadows.length, rects.length);
    assert.deepEqual(whites.sort(), TITLE_LIT.map(({ row, col }) => `${row},${col}`).sort());
    // A shadow under every white cell, one down and to the right: drawn where
    // no white cell covers it, so the two together look as they always have.
    const white = new Set(whites);
    const wanted = TITLE_LIT.map(({ row, col }) => `${row + 1},${col + 1}`).filter(
      (k) => !white.has(k),
    );
    assert.deepEqual([...shadows].sort(), [...new Set(wanted)].sort());
    assert.ok(rects.every(({ r }) => r[2] === layout.cell && r[3] === layout.cell));
  }
});

test('every cell is drawn at any opacity above 0, all at that one opacity, no pixel twice', () => {
  const full = titleRects(2, 1).rects;
  for (const opacity of [0.001, 0.25, 0.5, 0.999, 1]) {
    const { rects, alphaAfter } = titleRects(2, opacity);
    assert.deepEqual(
      rects.map(({ fill, r }) => [fill, ...r]),
      full.map(({ fill, r }) => [fill, ...r]),
    );
    assert.ok(rects.every(({ alpha }) => alpha === opacity));
    assert.equal(alphaAfter, 1, 'the context is left as it was');
    const seen = new Set(rects.map(({ r }) => `${r[0]},${r[1]}`));
    assert.equal(seen.size, rects.length);
  }
});

/** One frame of the `font` style on stand-in contexts: what it set and drew. */
const fontTitleFrame = (pixelRatio: number, opacity: number, frame = { x: 1080, y: 1080 }) => {
  const layout = titleLayout(frame.x, frame.y, pixelRatio);
  const texts: { text: string; x: number; y: number; font: string; fill: unknown }[] = [];
  const images: { alpha: number; r: number[] }[] = [];
  // Ink as wide as the font size times 5, as far above the baseline as below,
  // and as far left of the point as right, so its centre is the point itself.
  const scratchContext = {
    font: '',
    textAlign: 'start' as CanvasTextAlign,
    textBaseline: 'alphabetic' as CanvasTextBaseline,
    fillStyle: '' as unknown,
    shadowColor: '',
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    shadowBlur: 0,
    measureText(text: string) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1]);
      const half = (size * 5) / 2;
      assert.equal(text, TITLE_TEXT);
      return {
        actualBoundingBoxLeft: half,
        actualBoundingBoxRight: half,
        actualBoundingBoxAscent: size / 2,
        actualBoundingBoxDescent: size / 2,
      } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      texts.push({ text, x, y, font: this.font, fill: this.fillStyle });
    },
    clearRect: () => {},
    setTransform: () => {},
  };
  const scratch = { canvas: { width: 0, height: 0 }, context: scratchContext };
  const context = {
    globalAlpha: 1,
    drawImage(...args: unknown[]) {
      images.push({ alpha: this.globalAlpha, r: args.slice(1) as number[] });
    },
  };
  drawFontTitle(context, scratch as unknown as TitleScratch, layout, pixelRatio, opacity);
  return { layout, texts, images, scratch, alphaAfter: context.globalAlpha };
};

test('title styles: font is the default, pixel and font both selectable, the font stack as asked', () => {
  assert.equal(DEFAULT_TITLE_STYLE, 'font');
  assert.deepEqual(TITLE_STYLES, ['pixel', 'font']);
  assert.ok(TITLE_STYLES.includes(DEFAULT_TITLE_STYLE));
  assert.equal(
    TITLE_FONT,
    "'Gurmukhi Sangam MN', 'Gurmukhi MN', 'Mukta Mahee', 'Noto Sans Gurmukhi', sans-serif",
  );
});

test('the font style sets the exact phrase once a frame, bold white, centred where the pixel title is, as wide', () => {
  for (const pixelRatio of [1, 2]) {
    for (const opacity of [0.001, 0.4, 1]) {
      const { layout, texts, images, scratch, alphaAfter } = fontTitleFrame(pixelRatio, opacity);
      assert.equal(texts.length, 1);
      const [{ text, x, y, font, fill }] = texts;
      assert.equal(text, TITLE_TEXT);
      assert.equal(fill, '#FFFFFF');
      assert.ok(font.startsWith('bold ') && font.endsWith(TITLE_FONT), font);
      const cols = TITLE_ROWS[0].length;
      const cx = layout.x + (cols * layout.cell) / 2;
      const cy = layout.y + (TITLE_ROWS.length * layout.cell) / 2;
      assert.ok(Math.abs(x - cx) < 1e-6 && Math.abs(y - cy) < 1e-6, `${x},${y}`);
      // The stand-in's ink is 5 × the size across: sized to the pixel title's width.
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]);
      assert.ok(Math.abs(size * 5 - cols * layout.cell) < 1e-6);
      // Laid on once, at the opacity the pixel style is drawn at, on whole device pixels.
      assert.equal(images.length, 1);
      assert.equal(images[0].alpha, opacity);
      assert.equal(alphaAfter, 1, 'the context is left as it was');
      const [bx, by, bw, bh] = images[0].r;
      const whole = (v: number) => Math.abs(v * pixelRatio - Math.round(v * pixelRatio)) < 1e-6;
      assert.ok([bx, by, bw, bh].every(whole));
      assert.equal(scratch.canvas.width, Math.round(bw * pixelRatio));
      assert.equal(scratch.canvas.height, Math.round(bh * pixelRatio));
      // The box holds the ink and its shadow, one cell down and right.
      assert.ok(bx <= cx - (cols * layout.cell) / 2 && by <= cy - size / 2);
      assert.ok(bx + bw >= cx + (cols * layout.cell) / 2 + layout.cell);
      assert.ok(by + bh >= cy + size / 2 + layout.cell);
      const shadow = scratch.context;
      assert.equal(shadow.shadowColor, '#031114');
      assert.equal(shadow.shadowBlur, 0);
      assert.equal(shadow.shadowOffsetX, layout.cell * pixelRatio);
      assert.equal(shadow.shadowOffsetY, layout.cell * pixelRatio);
      assert.equal(layout.cell, 5);
    }
  }
});

test('the font style draws nothing at opacity 0, and so nothing with the title off', () => {
  const { texts, images } = fontTitleFrame(2, 0);
  assert.equal(texts.length + images.length, 0);
  const off = titleOpacityAt({ ...TITLE_ON, title: false }, 0.99, 120);
  assert.equal(fontTitleFrame(2, off).images.length, 0);
});

console.log('video take');

// ssam's record hotkey sets `time` to 0 and steps it one export frame at a time;
// the sketch clears the drift's phase, and for a glide makes `duration` one loop.
const EXPORT_FPS = 60;
/** The run's playhead and the loop's turn at a take frame's `time`, phase cleared. */
const takeClock = (ms: number, loopSeconds: number) => {
  const playhead = runPlayheadAt(ms);
  return { playhead, turn: loopsPerRun(loopSeconds) * playhead };
};

test('a glide take is one loop, from the glide start to its last frame', () => {
  for (const zoomPath of Object.values(DRIFT_RANGES.zoomPath)) {
    const glide = createGlide(zoomPath);
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      const seconds = takeSeconds({ drift: true, move: 'glide', loopSeconds });
      assert.equal(seconds, loopSeconds);
      const times = takeFrameTimes(seconds, EXPORT_FPS);
      assert.equal(times.length, EXPORT_FPS * loopSeconds);
      const loops = loopsPerRun(loopSeconds);
      const at = (ms: number) => glide(runPlayheadAt(ms), loops, 0);
      // First frame: the bottom of the flight at the path's first zoom.
      const first = at(times[0]);
      assert.equal(first.y, 1);
      assert.ok(Math.abs(first.fixedZoom! - GLIDE_ZOOM[zoomPath][0].zoom) < 1e-9);
      // Last frame: one frame short of the top, at the path's last zoom, before the cut.
      const last = at(times[times.length - 1]);
      const step = 2 / times.length;
      assert.ok(Math.abs(last.y - (-1 + step)) < 1e-9, `last y ${last.y}`);
      const end = GLIDE_ZOOM[zoomPath][GLIDE_ZOOM[zoomPath].length - 1].zoom;
      assert.ok(Math.abs(Math.log(last.fixedZoom! / end)) < 0.01);
      // Every frame stays inside the one loop: the turn never wraps.
      assert.ok(times.every((ms) => takeClock(ms, loopSeconds).turn < 1));
    }
  }
});

test('in a glide take the title fades in at the last zoom move over a second, and holds', () => {
  for (const zoomPath of Object.values(DRIFT_RANGES.zoomPath)) {
    const camera = { ...TITLE_ON, zoomPath };
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      const times = takeFrameTimes(takeSeconds({ ...camera, loopSeconds }), EXPORT_FPS);
      const opacity = (ms: number) =>
        titleOpacityAt(camera, takeClock(ms, loopSeconds).turn, loopSeconds);
      const moveMs = lastMoveAt(zoomPath) * loopSeconds * 1000;
      assert.equal(opacity(0), 0);
      assert.equal(opacity(moveMs - 1000 / EXPORT_FPS), 0);
      assert.ok(opacity(moveMs) < 1e-6);
      const mid = opacity(moveMs + (FADE_SECONDS * 1000) / 2);
      assert.ok(mid > 0 && mid < 1, `mid fade ${mid}`);
      assert.equal(opacity(moveMs + FADE_SECONDS * 1000), 1);
      assert.equal(opacity(times[times.length - 1]), 1);
      // Rising, never falling, from the move to the take's end.
      const after = times.filter((ms) => ms >= moveMs).map(opacity);
      assert.ok(after.every((o, i) => i === 0 || o >= after[i - 1]));
      // Title off: none in the take.
      assert.ok(
        times.every(
          (ms) =>
            titleOpacityAt(
              { ...camera, title: false },
              takeClock(ms, loopSeconds).turn,
              loopSeconds,
            ) === 0,
        ),
      );
    }
  }
});

test('with the drift off a take records the glide; the wander keeps the whole run', () => {
  for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
    for (const move of DRIFT_RANGES.move) {
      const off = {
        ...DRIFT_DEFAULTS,
        drift: false,
        move,
        loopSeconds,
        zoomPath: 'pullOut' as const,
      };
      const take = takeCamera(off);
      assert.deepEqual(take, { ...off, drift: true, move: 'glide' });
      assert.equal(off.drift, false, 'the panel settings are left alone');
      assert.equal(takeSeconds(take), loopSeconds);
    }
    const wander = { ...DRIFT_DEFAULTS, drift: true, move: 'wander' as const, loopSeconds };
    assert.equal(takeCamera(wander), wander);
    assert.equal(takeSeconds(wander), RUN_SECONDS);
    const glide = { ...DRIFT_DEFAULTS, drift: true, loopSeconds };
    assert.equal(takeCamera(glide), glide);
    assert.equal(takeSeconds(glide), loopSeconds);
  }
  assert.equal(takeFrameTimes(RUN_SECONDS, EXPORT_FPS).length, EXPORT_FPS * RUN_SECONDS);
});

test("the run's playhead off ssam's time is ssam's playhead live, and stays on the run in a take", () => {
  const runMs = RUN_SECONDS * 1000;
  for (const ms of [0, 1, 6500, 7500, 9983.33, 59_999, 119_999]) {
    assert.ok(Math.abs(runPlayheadAt(ms) - ms / runMs) < 1e-12);
  }
  assert.equal(runPlayheadAt(runMs), 0);
  // Tractors, harvest and grow-in read that playhead: at a take frame they are
  // where the live run has them at the same playhead.
  const tractor = { from: 0.3, to: 0.97 };
  for (const ms of takeFrameTimes(10, EXPORT_FPS).filter((_, i) => i % 97 === 0)) {
    const playhead = ms / runMs;
    assert.equal(tractorShare(tractor, runPlayheadAt(ms)), tractorShare(tractor, playhead));
    assert.equal(growthAt(runPlayheadAt(ms)), growthAt(playhead));
  }
  assert.equal(tractorShare(tractor, runPlayheadAt(0)), 0.3);
});

console.log('export options');

test('the export folder offers 30 or 60 fps and 1080 or 2160, starting at 60 and 2160', () => {
  assert.deepEqual(EXPORT_FPS_CHOICES, [30, 60]);
  assert.deepEqual(EXPORT_SIZES, [1080, 2160]);
  assert.deepEqual(EXPORT_DEFAULTS, { fps: 60, size: 2160 });
});

test('a take has fps × seconds frames, as ssam counts them, and 30 fps has half of 60', () => {
  for (const seconds of [...DRIFT_RANGES.loopSeconds, RUN_SECONDS]) {
    for (const fps of EXPORT_FPS_CHOICES) {
      const count = takeFrameCount(seconds, fps);
      assert.equal(count, fps * seconds);
      // ssam: floor(exportFps * duration * numLoops / 1000), duration in ms, one loop.
      assert.equal(count, Math.floor((fps * (seconds * 1000) * 1) / 1e3));
      const times = takeFrameTimes(seconds, fps);
      assert.equal(times.length, count);
      // ssam steps time as frame * (1000 / exportFps).
      times.forEach((ms, i) => assert.equal(ms, i * (1000 / fps)));
      assert.ok(times[times.length - 1] < seconds * 1000);
    }
    assert.equal(takeFrameCount(seconds, 30) * 2, takeFrameCount(seconds, 60));
  }
});

test('frame i at 30 fps is frame 2i at 60 fps: the same time, so camera, title, tractor and harvest agree', () => {
  const tractor = { from: 0.3, to: 0.97 };
  for (const zoomPath of Object.values(DRIFT_RANGES.zoomPath)) {
    const glide = createGlide(zoomPath);
    const camera = { ...TITLE_ON, zoomPath };
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      const loops = loopsPerRun(loopSeconds);
      const slow = takeFrameTimes(loopSeconds, 30);
      const fast = takeFrameTimes(loopSeconds, 60);
      slow.forEach((ms, i) => {
        assert.equal(ms, fast[2 * i]);
        const [a, b] = [runPlayheadAt(ms), runPlayheadAt(fast[2 * i])];
        assert.deepEqual(glide(a, loops, 0), glide(b, loops, 0));
        assert.equal(
          titleOpacityAt(camera, takeClock(ms, loopSeconds).turn, loopSeconds),
          titleOpacityAt(camera, takeClock(fast[2 * i], loopSeconds).turn, loopSeconds),
        );
        assert.equal(tractorShare(tractor, a), tractorShare(tractor, b));
        assert.equal(growthAt(a), growthAt(b));
      });
      // Each whole second falls on a frame at both rates, at that second (to
      // ssam's rounding: 30 * (1000 / 30) is a hair over 1000).
      for (let second = 0; second < loopSeconds; second++) {
        assert.ok(Math.abs(slow[30 * second] - second * 1000) < 1e-6);
        assert.ok(Math.abs(fast[60 * second] - second * 1000) < 1e-6);
      }
      // The title starts its fade at the last zoom move at both rates: on its frame or the next.
      const moveMs = lastMoveAt(zoomPath) * loopSeconds * 1000;
      const firstLit = (times: number[]) =>
        times.find(
          (ms) => titleOpacityAt(camera, takeClock(ms, loopSeconds).turn, loopSeconds) > 0,
        )!;
      assert.ok(firstLit(slow) - moveMs <= 1000 / 30 + 1e-6 && firstLit(slow) >= moveMs);
      assert.ok(firstLit(fast) - moveMs <= 1000 / 60 + 1e-6 && firstLit(fast) >= moveMs);
    }
  }
});

test('a size is that many device pixels across, whatever the screen; title and bars keep their share', () => {
  const [width, height] = [1080, 1080];
  const cols = TITLE_ROWS[0].length;
  const whole = (v: number, ratio: number) => Math.abs(v * ratio - Math.round(v * ratio)) < 1e-9;
  const shares: number[] = [];
  for (const size of EXPORT_SIZES) {
    const ratio = takePixelRatio(size, width);
    assert.equal(width * ratio, size);
    assert.equal(height * ratio, size);
    const title = titleLayout(width, height, ratio);
    assert.ok(whole(title.cell, ratio) && whole(title.x, ratio) && whole(title.y, ratio));
    shares.push((cols * title.cell) / width);
    assert.ok(whole(widescreenBar(width, height, ratio), ratio));
  }
  assert.deepEqual(
    EXPORT_SIZES.map((size) => takePixelRatio(size, width)),
    [1, 2],
  );
  // The title is the same share of the frame at both sizes.
  assert.equal(shares[0], shares[1]);
  assert.equal(shares[0] * width, 545);
});

console.log('widescreen');

/** The rectangles `drawWidescreen` fills, with the colour of each. */
const barRects = (width: number, height: number, pixelRatio: number, on: boolean) => {
  const rects: { fill: unknown; r: number[] }[] = [];
  const stand = {
    fillStyle: '' as unknown,
    fillRect(...r: number[]) {
      rects.push({ fill: this.fillStyle, r });
    },
  };
  drawWidescreen(stand, width, height, pixelRatio, on);
  return rects;
};

test('bars leave a centred 2.39:1 opening, on whole device pixels, in Black Stallion', () => {
  for (const [width, height] of [
    [1080, 1080],
    [1920, 1080],
    [1080, 1920],
  ]) {
    for (const pixelRatio of [1, 2, 3]) {
      const bar = widescreenBar(width, height, pixelRatio);
      const opening = height - 2 * bar;
      // Within a device pixel of the exact ratio.
      assert.ok(
        Math.abs(opening - width / WIDESCREEN_RATIO) <= 1 / pixelRatio,
        `${width}x${height}@${pixelRatio}: opening ${opening}`,
      );
      assert.ok(Math.abs(bar * pixelRatio - Math.round(bar * pixelRatio)) < 1e-9);
      const rects = barRects(width, height, pixelRatio, true);
      assert.deepEqual(
        rects.map(({ r }) => r),
        [
          [0, 0, width, bar],
          [0, height - bar, width, bar],
        ],
      );
      assert.ok(rects.every(({ fill }) => fill === '#031114'));
    }
  }
  assert.equal(widescreenBar(1080, 1080, 1), 314);
});

test('off, or on a canvas already 2.39:1 or wider, draws nothing', () => {
  assert.equal(barRects(1080, 1080, 2, false).length, 0);
  assert.equal(barRects(2390, 1000, 1, true).length, 0);
  assert.equal(barRects(3000, 1000, 2, true).length, 0);
  assert.equal(widescreenBar(3000, 1000, 2), 0);
});

test('the title, with its shadow, sits wholly inside the opening', () => {
  for (const pixelRatio of [1, 2, 3]) {
    const { y, cell } = titleLayout(1080, 1080, pixelRatio);
    const bar = widescreenBar(1080, 1080, pixelRatio);
    assert.ok(y >= bar, `top ${y} under bar ${bar}`);
    assert.ok(y + (TITLE_ROWS.length + 1) * cell <= 1080 - bar);
  }
});

console.log('tractors');

const TRACTOR_SEEDS = ['punjab', ...Array.from({ length: 24 }, (_, i) => `tractor-${i}`)];
/** The canvas middle on the land's lattice, as `fields.ts` finds it. */
const latticeMiddle = (): [number, number] => {
  const [originX, originY] = lattice.toWorld(0, 0);
  const [u, v] = [(CANVAS / 2 - originX) / 4, (CANVAS / 2 - originY) / 4];
  return [u * Math.cos(TILT) + v * Math.sin(TILT), v * Math.cos(TILT) - u * Math.sin(TILT)];
};
/** A scene's tractors and the patches they work, gathered as `fields.ts` does. */
function sceneTractors(seed: string) {
  const land = createLand({ seed, cols: COLS, rows: ROWS, plantingDensity: 0.06 });
  const palette = fieldsPalette();
  const sources = land.tilesIn(siteArea(latticeMiddle(), 4)).map((tile) => ({
    tile,
    plots: plotPatches(tile, lattice.toWorld, palette),
    farmsteads: chooseFarmsteads(tile.seed, tile.layout, palette).map(({ plot }) => plot),
  }));
  const sites = tractorSites(sources, lattice.toWorld, [CANVAS / 2, CANVAS / 2]);
  const tractors = placeTractors(seed, sites);
  const patchOf = (tractor: Tractor) =>
    sites.find(({ patch }) => plotKey(patch) === tractor.key)!.patch;
  return { sources, sites, tractors, patchOf };
}
const scenes = new Map(TRACTOR_SEEDS.map((seed) => [seed, sceneTractors(seed)]));
/** A tractor's plot filled with straight rows at a zoom, as the scene builds it. */
const rowsAt = (patch: Patch, zoom = 1) =>
  buildFill({ ...patch.fitAt(lineFit(zoom).spacing).spec, straight: true } as FillSpec);
/** Share of a fill's line length harvested. */
const harvestedShare = (route: Route, s: number, fill: Fill) =>
  harvestOf(route, s, fill.lines).length / sum(fill.lines.map(({ length }) => length));
/** Every tractor of every scene, with its plot. */
const everyTractor = () =>
  [...scenes].flatMap(([seed, { tractors, patchOf }]) =>
    tractors.map((tractor) => ({ seed, tractor, patch: patchOf(tractor) })),
  );
const ZOOM_STAGES = [ZOOM.min, 0.5, 1, 2];
/** How far a point is from a polyline. */
const distanceToLine = ([px, py]: [number, number], points: number[]) => {
  let best = Math.hypot(px - points[0], py - points[1]);
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const [dx, dy] = [bx - ax, by - ay];
    const t =
      dx || dy
        ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        : 0;
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return best;
};

test('a scene has one or two tractors, on the default seed one, every seed at most two', () => {
  scenes.forEach(({ tractors }, seed) => {
    assert.ok(tractors.length <= MOST_TRACTORS, seed);
  });
  assert.equal(scenes.get('punjab')!.tractors.length, 1);
  const counts = [...scenes.values()].map(({ tractors }) => tractors.length);
  assert.ok(counts.filter((count) => count >= 1).length >= 0.8 * counts.length, `${counts}`);
});

test('at most two tractors are in view at any zoom and pan; the first view has its tractors', () => {
  const zooms = [ZOOM.min, 0.5, 1, 1.5, ZOOM.max];
  const pans = [-2, -1, -0.5, 0, 0.5, 1, 2].map((share) => share * CANVAS);
  scenes.forEach(({ tractors, patchOf }, seed) => {
    const middles = tractors.map((tractor) => {
      const patch = patchOf(tractor);
      return lattice.toWorld(patch.x + patch.w / 2, patch.y + patch.h / 2);
    });
    for (const zoom of zooms) {
      for (const px of pans) {
        for (const py of pans) {
          const [halfW, halfH] = [CANVAS / 2 / zoom, CANVAS / 2 / zoom];
          const [cx, cy] = [CANVAS / 2 + px, CANVAS / 2 + py];
          const seen = middles.filter(
            ([x, y]) => Math.abs(x - cx) <= halfW + 50 && Math.abs(y - cy) <= halfH + 50,
          );
          assert.ok(seen.length <= 2, `${seed} zoom ${zoom} pan ${px},${py}`);
        }
      }
    }
    // Every tractor's plot middle is inside the first view at zoom 1.
    middles.forEach(([x, y]) =>
      assert.ok(Math.hypot(x - CANVAS / 2, y - CANVAS / 2) <= TRACTOR_REACH, seed),
    );
  });
});

test('tractors work only the larger fields: both sides at least the least side', () => {
  let worked = 0;
  scenes.forEach(({ tractors, patchOf }, seed) => {
    tractors.forEach((tractor) => {
      const patch = patchOf(tractor);
      assert.ok(Math.min(patch.w, patch.h) >= LEAST_SIDE, `${seed}: ${patch.w}×${patch.h}`);
      worked++;
    });
  });
  assert.ok(LEAST_SIDE >= 24);
  assert.ok(worked > 0);
});

test('tractors work crop plots only, never a farmstead or a plot with a plant on its edge, and never two close', () => {
  scenes.forEach(({ sources, tractors, patchOf }, seed) => {
    tractors.forEach((tractor) => {
      const patch = patchOf(tractor);
      assert.equal(patch.kind, 'crop', seed);
      assert.ok(
        !sources.some(({ tile, farmsteads }) =>
          farmsteads.some((plot) => tile.x + plot.x === patch.x && tile.y + plot.y === patch.y),
        ),
      );
      sources.forEach(({ tile }) =>
        tile.layout.plantings.forEach(({ x, y }) => {
          const [px, py] = [tile.x + x, tile.y + y];
          const on =
            px >= patch.x && px <= patch.x + patch.w && py >= patch.y && py <= patch.y + patch.h;
          assert.ok(!on, `${seed}: plant at ${px},${py} on ${tractor.key}`);
        }),
      );
    });
    if (tractors.length === 2) {
      const [a, b] = tractors;
      const gap = Math.max(
        a.x - (b.x + b.w),
        b.x - (a.x + a.w),
        a.y - (b.y + b.h),
        b.y - (a.y + a.h),
      );
      assert.ok(gap >= 12, seed);
    }
  });
});

test('the same seed places the same tractors; other seeds place others', () => {
  const again = sceneTractors('punjab');
  assert.deepEqual(again.tractors, scenes.get('punjab')!.tractors);
  const keys = new Set(
    [...scenes.values()].map(({ tractors }) => tractors.map(({ key }) => key).join('|')),
  );
  assert.ok(keys.size > TRACTOR_SEEDS.length / 2);
});

test("a tractor's plot is straight rows along its long side, at the spacing, width and colours it would have", () => {
  everyTractor().forEach(({ seed, patch }) => {
    for (const zoom of ZOOM_STAGES) {
      const { spec } = patch.fitAt(lineFit(zoom).spacing);
      if (spec.kind === 'road') throw new Error('a plot');
      const [nalee, rows] = [buildFill(spec), rowsAt(patch, zoom)];
      assert.equal(rows.weight, nalee.weight, seed);
      assert.equal(rows.step, nalee.step, seed);
      const alongX = patch.w >= patch.h;
      const [alongCount, acrossCount] = alongX
        ? [spec.columns, spec.rows]
        : [spec.rows, spec.columns];
      const [alongStep, acrossStep] = alongX
        ? [spec.w / spec.columns, spec.h / spec.rows]
        : [spec.h / spec.rows, spec.w / spec.columns];
      assert.equal(rows.lines.length, acrossCount - 1, `${seed} zoom ${zoom}`);
      const acrosses = rows.lines.map(({ points }) => {
        assert.equal(points.length, 4);
        const [a0, c0, a1, c1] = alongX ? points : [points[1], points[0], points[3], points[2]];
        // Straight, along the long side, from the first inside node to the last.
        assert.equal(c0, c1);
        assert.ok(Math.abs(Math.min(a0, a1) - alongStep) < 1e-9);
        assert.ok(Math.abs(Math.max(a0, a1) - (alongCount - 1) * alongStep) < 1e-9);
        return c0;
      });
      const sorted = [...acrosses].sort((a, b) => a - b);
      sorted.forEach((c, i) => assert.ok(Math.abs(c - (i + 1) * acrossStep) < 1e-9));
      // The colours of the plot's own lines, and its blossoms if it has them.
      const colors = new Set(spec.colors);
      rows.lines.forEach(({ color }) => assert.ok(colors.has(color)));
      assert.equal(!!rows.blossoms?.length, !!spec.blossoms);
    }
  });
});

test('the route drives every row in order, the whole length, turning only at the row ends', () => {
  everyTractor().forEach(({ seed, tractor, patch }) => {
    const { route } = tractor;
    const rows = rowsAt(patch).lines.length;
    const runs = route.legs.filter(({ line }) => line >= 0);
    const turns = route.legs.filter(({ line }) => line < 0);
    assert.equal(runs.length, rows, seed);
    assert.equal(turns.length, rows - 1, seed);
    const alongX = patch.w >= patch.h;
    const [long, short] = alongX ? [patch.w, patch.h] : [patch.h, patch.w];
    let start = 0;
    route.legs.forEach((leg, i) => {
      assert.ok(Math.abs(leg.start - start) < 1e-9);
      start += leg.length;
      // Rows and turns take turns; a row first, in order.
      assert.equal(leg.line, i % 2 === 0 ? i / 2 : -1);
      const [a0, c0, a1, c1] = alongX
        ? leg.points
        : [leg.points[1], leg.points[0], leg.points[3], leg.points[2]];
      if (leg.line >= 0) {
        assert.equal(c0, c1);
        assert.ok(Math.abs(a1 - a0) > long - 2 * (long / Math.round(long)) - 1e-9);
        // Kept in from the edges, so the body is on the plot.
        assert.ok(c0 >= RIG_HALF_WIDTH - 1e-9 && c0 <= short - RIG_HALF_WIDTH + 1e-9);
      } else {
        // A turn is straight across at a row end, from one row's end to the next's start.
        assert.equal(a0, a1);
        const [before, after] = [route.legs[i - 1].points, route.legs[i + 1].points];
        assert.deepEqual(leg.points.slice(0, 2), before.slice(2));
        assert.deepEqual(leg.points.slice(2), after.slice(0, 2));
        assert.ok(Math.abs(c1 - c0) <= 1.5);
      }
    });
    assert.ok(Math.abs(start - route.length) < 1e-9);
  });
});

test('on its runs the tractor is wholly on its plot, the outer rows too', () => {
  everyTractor().forEach(({ seed, tractor, patch }) => {
    const { route } = tractor;
    for (let t = 0; t < 1; t += 1 / 400) {
      const s = tractorShare(tractor, t) * route.length;
      const back = pointAlong(route, s - RIG.body);
      // Only along a straight run: turning, its tail swings past the row's end.
      if (back.leg !== pointAlong(route, s).leg || back.leg % 2 !== 0) continue;
      const { middle, heading } = rigPose(route, s).tractor;
      [-1, 1].forEach((a) =>
        [-1, 1].forEach((b) => {
          const x = middle[0] + (heading[0] * a * RIG.body) / 2 - heading[1] * b * RIG_HALF_WIDTH;
          const y = middle[1] + (heading[1] * a * RIG.body) / 2 + heading[0] * b * RIG_HALF_WIDTH;
          const off = Math.max(-x, -y, x - patch.w, y - patch.h);
          assert.ok(off <= 1e-9, `${seed} at ${t}: ${off}`);
        }),
      );
    }
  });
});

test('the harvest grows steadily across the field from one long edge', () => {
  everyTractor().forEach(({ seed, tractor, patch }) => {
    const fill = rowsAt(patch);
    const alongX = patch.w >= patch.h;
    const acrossOf = ({ points }: { points: number[] }) => (alongX ? points[1] : points[0]);
    let before = -1;
    for (let t = 0; t < 1; t += 1 / 60) {
      const s = tractorShare(tractor, t) * tractor.route.length;
      const harvest = harvestOf(tractor.route, s, fill.lines);
      assert.ok(harvest.length >= before - 1e-9, `${seed} at ${t}`);
      before = harvest.length;
      // Every whole row harvested is nearer the starting edge than every row untouched.
      const whole = fill.lines.filter((_, i) => harvest.spans.get(i)?.[0].join() === '0,1');
      const untouched = fill.lines.filter((_, i) => !harvest.spans.has(i));
      if (whole.length && untouched.length) {
        const [w, u] = [whole.map(acrossOf), untouched.map(acrossOf)];
        if (tractor.route.plan.fromFar) assert.ok(Math.min(...w) > Math.max(...u), seed);
        else assert.ok(Math.max(...w) < Math.min(...u), seed);
      }
      // At most one row is part harvested.
      const part = fill.lines.filter((_, i) => {
        const span = harvest.spans.get(i)?.[0];
        return span && span.join() !== '0,1';
      });
      assert.ok(part.length <= 1, `${seed} at ${t}`);
    }
  });
});

test('at every zoom the same share of the field is harvested, from the same edge, with the tractor in the same place', () => {
  everyTractor().forEach(({ seed, tractor, patch }) => {
    const { route } = tractor;
    const fills = ZOOM_STAGES.map((zoom) => rowsAt(patch, zoom));
    const canonical = rowsAt(patch, 1);
    for (let t = 0; t < 1; t += 1 / 13) {
      const s = tractorShare(tractor, t) * route.length;
      const share = harvestedShare(route, s, canonical);
      fills.forEach((fill, z) => {
        // Within a row of the field at this zoom, and one at the plan's own spacing.
        const rows = fill.lines.length + 1;
        const tolerance = 1 / rows + 1 / (canonical.lines.length + 1) + 1e-9;
        const at = harvestedShare(route, s, fill);
        assert.ok(
          Math.abs(at - share) <= tolerance,
          `${seed} zoom ${ZOOM_STAGES[z]} at ${t.toFixed(2)}: ${at.toFixed(3)} vs ${share.toFixed(3)}`,
        );
        // A part-harvested line ends at the nose, give or take a step. Zoomed out
        // the lines are further apart than the rows, so on some rows none is.
        const harvest = harvestOf(route, s, fill.lines);
        const nose = pointAlong(route, s).at;
        harvest.stretches
          .filter(({ line }) => harvest.spans.get(line)![0].join() !== '0,1')
          .forEach(({ points }) => {
            const ends = [0, points.length - 2].map((i) =>
              Math.hypot(points[i] - nose[0], points[i + 1] - nose[1]),
            );
            assert.ok(Math.min(...ends) <= 2.5, `${seed} zoom ${ZOOM_STAGES[z]} at ${t}`);
          });
      });
    }
  });
});

test('the harvest starts part done and starts again at the restart', () => {
  everyTractor().forEach(({ seed, tractor, patch }) => {
    const fill = rowsAt(patch);
    assert.ok(tractor.from >= STARTS[0] && tractor.from <= STARTS[1]);
    assert.ok(tractor.to > tractor.from && tractor.to <= LAST_SHARE);
    const at = (t: number) =>
      harvestedShare(tractor.route, tractorShare(tractor, t) * tractor.route.length, fill);
    assert.ok(at(0) > 0.15, `${seed}: ${at(0)} harvested at playhead 0`);
    assert.ok(at(0.999) > at(0));
    // The run's restart: playhead 1 is playhead 0 again.
    assert.equal(tractorShare(tractor, 1), tractorShare(tractor, 0));
    assert.equal(tractorShare(tractor, 2.25), tractorShare(tractor, 0.25));
  });
});

test('the harvest drives at about SPEED, slower only on a small plot', () => {
  everyTractor().forEach(({ seed, tractor }) => {
    const perSecond = ((tractor.to - tractor.from) * tractor.route.length) / RUN_SECONDS;
    assert.ok(perSecond <= SPEED + 1e-6, seed);
    if (tractor.to < LAST_SHARE) assert.ok(Math.abs(perSecond - SPEED) < 1e-6, seed);
  });
});

test('a harvest names the stretches driven, and the blossoms on them', () => {
  const { tractors, patchOf } = sceneTractors('punjab');
  const [tractor] = tractors;
  const { route } = tractor;
  const fill = rowsAt(patchOf(tractor));
  const s = route.legs[6].start + route.legs[6].length / 3;
  const harvest = harvestOf(route, s, fill.lines);
  const total = sum(
    [...harvest.spans].flatMap(([line, spans]) =>
      spans.map(([a, b]) => (b - a) * fill.lines[line].length),
    ),
  );
  assert.ok(Math.abs(total - harvest.length) < 1e-6);
  assert.equal(harvest.spans.size, 4);
  // The row it is on is harvested from the end it came in by, a third of the way.
  const part = [...harvest.spans].find(([, [[a, b]]]) => b - a < 1)!;
  const [[a, b]] = part[1];
  assert.ok(Math.abs(b - a - 1 / 3) < 0.05, `${a}, ${b}`);
  assert.ok(isHarvested(harvest, part[0], (a + b) / 2));
  assert.ok(!isHarvested(harvest, part[0], a > 0 ? a / 2 : (b + 1) / 2));
});

test('straightening a plot leaves every other plot as it was', () => {
  const tile = createLand({
    seed: 'punjab',
    cols: COLS,
    rows: ROWS,
    plantingDensity: 0.06,
  }).tilesIn(WIDE)[0];
  const [plain, changed] = [0, 1].map(() => plotPatches(tile, lattice.toWorld, fieldsPalette()));
  const crop = changed.findIndex(({ kind }) => kind === 'crop');
  straighten(changed[crop]);
  changed.forEach((patch, i) => {
    for (const spacing of [lineFit(ZOOM.min).spacing, 1, lineFit(2).spacing]) {
      const [before, after] = [plain[i].fitAt(spacing).spec, patch.fitAt(spacing).spec];
      if (i === crop) assert.deepEqual(after, { ...before, straight: true });
      else assert.deepEqual(after, before);
    }
  });
  // A plot without `straight` is filled by Nalee exactly as it was.
  const spec = plain[crop].fitAt(1).spec;
  assert.deepEqual(buildFill({ ...spec, straight: false } as FillSpec), buildFill(spec));
});

test('every blossom knows the line it is on', () => {
  const plot: Plot = { kind: 'crop', x: 3, y: 5, w: 30, h: 18 };
  const fill = buildFill(
    plotFillSpec(plot, 'punjab', canolaPlot.lines, 1, { blossoms: canolaPlot.blossoms }),
  );
  assert.ok(fill.blossoms!.length > 0);
  fill.blossoms!.forEach(({ points, opens, lines }) => {
    assert.equal(lines!.length, opens.length);
    lines!.forEach((line, i) => {
      // Nudged off its line by at most BLOSSOM_DRIFT each way.
      const at: [number, number] = [points[2 * i], points[2 * i + 1]];
      assert.ok(distanceToLine(at, fill.lines[line].points) <= 0.2 * Math.SQRT2 * fill.step + 1e-6);
    });
  });
});

test("the tractor is in Varun's colours: red body, white canopy, dark wheels", () => {
  const { body, canopy, tyres } = tractorTones;
  assert.equal(body.top, '#E13444');
  // The two other reds are his too, darker for the shaded side, lighter for the lit.
  assert.equal(body.shade, '#6A1C24');
  assert.equal(body.lit, '#E06267');
  assert.equal(canopy.top, '#F7F1ED');
  assert.equal(tyres.top, '#222422');
  // The mixed tones keep their part's look: the canopy pale, the wheels dark, lit over shade.
  const l = (hex: string) => oklch(hex)!.l;
  [canopy, tyres].forEach(({ top, lit, shade }) => {
    assert.ok(l(lit) > l(shade), `${lit} is lighter than ${shade}`);
    assert.notEqual(lit, top);
  });
  assert.ok(l(canopy.shade) > 0.7);
  assert.ok(l(tyres.lit) < 0.4);
});

test('the tractor eases round its turns: between frames its heading turns only a little', () => {
  // A frame at 60 fps over the 120 s run, and at most this far round in one.
  const frame = 1 / (120 * 60);
  const most = (10 * Math.PI) / 180;
  scenes.forEach(({ tractors, patchOf }, seed) => {
    tractors.forEach((tractor) => {
      const { route } = tractor;
      let last: [number, number] | undefined;
      for (let t = 0; t < 1; t += frame) {
        const { heading } = rigPose(route, tractorShare(tractor, t) * route.length).tractor;
        if (last) {
          const turn = Math.acos(Math.min(1, heading[0] * last[0] + heading[1] * last[1]));
          assert.ok(turn <= most, `${seed}: ${((turn * 180) / Math.PI).toFixed(1)}° at ${t}`);
        }
        last = heading;
      }
    });
  });
});

test('the tractor stands on its route, half its length behind the nose', () => {
  const { tractors, patchOf } = sceneTractors('punjab');
  tractors.forEach((tractor) => {
    const { route } = tractor;
    for (let t = 0; t < 1; t += 1 / 31) {
      const s = tractorShare(tractor, t) * route.length;
      const { middle } = rigPose(route, s).tractor;
      const on = pointAlong(route, s - RIG.body / 2).at;
      assert.ok(Math.hypot(middle[0] - on[0], middle[1] - on[1]) < 1e-9);
    }
  });
  // Straight across a corner: the heading there is halfway round.
  const square: Route = {
    legs: [{ line: 0, points: [0, 0, 10, 0, 10, 10], start: 0, length: 20 }],
    length: 20,
    plan: { alongX: true, short: 10, step: 1, rows: 1, fromFar: false },
  };
  const [hx, hy] = easedHeading(square, 10);
  assert.ok(Math.abs(Math.atan2(hy, hx) - Math.PI / 4) < 1e-9);
  assert.deepEqual(easedHeading(square, 5), [1, 0]);
});

test('the tractor tows nothing, and faces the way it drives', () => {
  const { tractors, patchOf } = sceneTractors('punjab');
  tractors.forEach((tractor) => {
    const { route } = tractor;
    for (let t = 0; t < 1; t += 1 / 31) {
      const s = tractorShare(tractor, t) * route.length;
      const pose = rigPose(route, s);
      assert.deepEqual(Object.keys(pose).sort(), ['nose', 'tractor']);
      const [hx, hy] = pose.tractor.heading;
      assert.ok(Math.abs(Math.hypot(hx, hy) - 1) < 1e-6);
      // Its middle is half its length back from the nose, or nearer where the route turns.
      const between = Math.hypot(
        pose.tractor.middle[0] - pose.nose.at[0],
        pose.tractor.middle[1] - pose.nose.at[1],
      );
      assert.ok(between <= RIG.body / 2 + 1e-6);
      // Where the route runs straight the tractor faces the way it drives.
      const back = pointAlong(route, s - RIG.body);
      if (back.leg === pose.nose.leg && route.legs[back.leg].points.length === 4) {
        assert.ok(hx * pose.nose.heading[0] + hy * pose.nose.heading[1] > 0.999);
      }
    }
  });
});

console.log('format');

/** The sketch's view maths before the formats (7034c32), for the square to be held to. */
const oldOrigin = ({ pan, zoom }: View) => ({
  x: (CANVAS / 2) * (1 - zoom) - pan.x * zoom,
  y: (CANVAS / 2) * (1 - zoom) - pan.y * zoom,
});
const FORMAT_VIEWS: View[] = [0.25, 0.37, 0.5, 1, 1.43, 2].flatMap((zoom) =>
  [
    { x: 0, y: 0 },
    { x: 123.25, y: -987.5 },
    { x: -2160, y: 2160 },
    { x: 0.1, y: 1.3 },
  ].map((pan) => ({ pan, zoom })),
);
const inside = (a: FrameBounds, b: FrameBounds) =>
  a.x >= b.x - 1e-9 &&
  a.y >= b.y - 1e-9 &&
  a.x + a.w <= b.x + b.w + 1e-9 &&
  a.y + a.h <= b.y + b.h + 1e-9;

test('formats: square by default at 1080 × 1080, reel 1080 × 1920; the land is the square', () => {
  assert.equal(DEFAULT_FORMAT, 'square');
  assert.deepEqual(FORMATS, ['square', 'reel']);
  assert.deepEqual(FRAME_SIZES.square, { x: 1080, y: 1080 });
  assert.deepEqual(FRAME_SIZES.reel, { x: 1080, y: 1920 });
  assert.equal(FRAME_SIZES.reel.y / FRAME_SIZES.reel.x, 16 / 9);
  assert.deepEqual(LAND, { x: CANVAS, y: CANVAS });
});

test('in the square the origin and the bounds drawn are exactly as before the formats', () => {
  for (const view of FORMAT_VIEWS) {
    const before = oldOrigin(view);
    assert.deepEqual(viewOrigin(view, FRAME_SIZES.square), before);
    for (const margin of [0, 400]) {
      assert.deepEqual(visibleBounds(view, FRAME_SIZES.square, margin), {
        x: -before.x / view.zoom - margin,
        y: -before.y / view.zoom - margin,
        w: CANVAS / view.zoom + 2 * margin,
        h: CANVAS / view.zoom + 2 * margin,
      });
    }
  }
});

test("the reel shows the square's land and more above and below, same centre, same scale", () => {
  for (const view of FORMAT_VIEWS) {
    for (const margin of [0, 400]) {
      const square = visibleBounds(view, FRAME_SIZES.square, margin);
      const reel = visibleBounds(view, FRAME_SIZES.reel, margin);
      assert.ok(inside(square, reel));
      // As wide: no letterbox, nothing stretched; taller by the extra 840 units at this zoom.
      assert.ok(Math.abs(reel.x - square.x) < 1e-9 && Math.abs(reel.w - square.w) < 1e-9);
      assert.ok(Math.abs(reel.h - square.h - 840 / view.zoom) < 1e-9);
      // Centred on the same land.
      const middle = (b: FrameBounds) => [b.x + b.w / 2, b.y + b.h / 2];
      const [a, b] = [middle(square), middle(reel)];
      assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9);
      assert.ok(Math.abs(b[0] - (CANVAS / 2 + view.pan.x)) < 1e-9);
      assert.ok(Math.abs(b[1] - (CANVAS / 2 + view.pan.y)) < 1e-9);
    }
    // A point of land lands on the reel's canvas 420 units lower than on the square's.
    const [o, r] = [viewOrigin(view, FRAME_SIZES.square), viewOrigin(view, FRAME_SIZES.reel)];
    assert.ok(Math.abs(o.x - r.x) < 1e-9 && Math.abs(r.y - o.y - 420) < 1e-9);
  }
});

test("the gestures' maths meets the frame's: the land under a point of the reel is the land drawn there", () => {
  const frame = FRAME_SIZES.reel;
  const middle = { x: frame.x / 2, y: frame.y / 2 };
  for (const view of FORMAT_VIEWS) {
    const origin = viewOrigin(view, frame);
    for (const at of [
      { x: 0, y: 0 },
      { x: 1080, y: 1920 },
      { x: 300, y: 1500 },
    ]) {
      const land = landAt(view, at, middle);
      // `landAt` measures as the pan does, from the land's middle.
      assert.ok(Math.abs(CANVAS / 2 + land.x - (at.x - origin.x) / view.zoom) < 1e-9);
      assert.ok(Math.abs(CANVAS / 2 + land.y - (at.y - origin.y) / view.zoom) < 1e-9);
    }
  }
});

/** Lattice for the land's tiles, as the sketch has it. */
const formatLattice = createTiltedLattice({ width: CANVAS, height: CANVAS, cell: 4, tilt: TILT });
/** Every tile a canvas rectangle reaches, plants' reach and all, as the sketch loads them. */
const tilesFor = (land: Land, { x, y, w, h }: FrameBounds) => {
  const [ox, oy] = formatLattice.toWorld(0, 0);
  const toLattice = (px: number, py: number) => {
    const [u, v] = [(px - ox) / 4, (py - oy) / 4];
    return [u * Math.cos(TILT) + v * Math.sin(TILT), v * Math.cos(TILT) - u * Math.sin(TILT)];
  };
  const corners = [
    toLattice(x, y),
    toLattice(x + w, y),
    toLattice(x, y + h),
    toLattice(x + w, y + h),
  ];
  const [us, vs] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
  const reach = 16;
  return land.tilesIn({
    x: Math.min(...us) - reach,
    y: Math.min(...vs) - reach,
    w: Math.max(...us) - Math.min(...us) + 2 * reach,
    h: Math.max(...vs) - Math.min(...vs) + 2 * reach,
  });
};

test('the land keeps every tile a reel zoomed all the way out takes in, with the land built ahead', () => {
  const land = createLand({
    seed: 'punjab',
    cols: formatLattice.cols,
    rows: formatLattice.rows,
    plantingDensity: 0.06,
  });
  let most = 0;
  for (const format of FORMATS) {
    for (const y of [0, -700, -1500, -2160, 2160]) {
      for (const x of [0, 2160]) {
        const view = { pan: { x, y }, zoom: ZOOM.min };
        const soon = { pan: { x, y: y - 800 }, zoom: ZOOM.min };
        const seeds = new Set(
          [view, soon].flatMap((v) =>
            tilesFor(land, visibleBounds(v, FRAME_SIZES[format], 400)).map((t) => t.seed),
          ),
        );
        most = Math.max(most, seeds.size);
      }
    }
  }
  assert.ok(most <= MAX_TILES * 0.6, `${most} tiles at once against ${MAX_TILES} kept`);
});

// The glide as `fields.ts` builds for it (`READY_MARGIN`, `GLIDE_AHEAD_SECONDS`):
// each frame asks for the lines of the land in its view and 400 units round
// it at its zoom's stage, and of the view 4 s on, at that view's stage (kept
// spare when it is another stage). Land that comes into the frame must have
// been asked for at its stage a second or more before.
const READY_MARGIN = 400;
const GLIDE_AHEAD = 4;

test('in both formats the glide never shows land whose lines were not asked for a second before', () => {
  const { createGlide: glideOn, driftedView: drifted, glideStage: stageOf } = driftModule;
  const perSecond = 8;
  for (const format of FORMATS) {
    const frame = FRAME_SIZES[format];
    for (const path of PATHS) {
      for (const loopSeconds of [120, 40, 10]) {
        const glide = glideOn(path);
        const loops = driftModule.loopsPerRun(loopSeconds);
        const at = (seconds: number) =>
          drifted(origin, glide(seconds / RUN_SECONDS, loops, 0), DRIFT_DEFAULTS, driftLimits);
        type Ask = { bounds: FrameBounds; stage: number; time: number };
        const asks: Ask[] = [];
        const steps = 2 * loopSeconds * perSecond;
        for (let i = 0; i < steps; i++) {
          const time = i / perSecond;
          const shown = at(time);
          const stage = stageOf(shown.zoom);
          const soon = at(time + GLIDE_AHEAD);
          asks.push({ bounds: visibleBounds(shown, frame, READY_MARGIN), stage, time });
          asks.push({
            bounds: visibleBounds(soon, frame, READY_MARGIN),
            stage: stageOf(soon.zoom),
            time,
          });
          // Checked over the second loop, once the first has built ahead into it.
          if (time < loopSeconds) continue;
          const bounds = visibleBounds(shown, frame);
          const earlier = asks.filter(
            (ask) => ask.stage === stage && ask.time <= time - 1 && ask.time >= time - 8,
          );
          for (let gx = 0; gx <= 8; gx++) {
            for (let gy = 0; gy <= 8; gy++) {
              const [px, py] = [bounds.x + (gx / 8) * bounds.w, bounds.y + (gy / 8) * bounds.h];
              const asked = earlier.some(
                ({ bounds: b }) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h,
              );
              assert.ok(asked, `${format} ${path} ${loopSeconds} s at ${time} s, ${gx},${gy}`);
            }
          }
        }
      }
    }
  }
});

test("in the reel the title is the square's size, centred in the tall frame, well inside its width", () => {
  for (const pixelRatio of [1, 2, 3.84 / 1.92, 2160 / 1080]) {
    const square = titleLayout(1080, 1080, pixelRatio);
    const reel = titleLayout(1080, 1920, pixelRatio);
    assert.equal(reel.cell, square.cell);
    assert.equal(reel.x, square.x);
    const [w, h] = [TITLE_ROWS[0].length * reel.cell, TITLE_ROWS.length * reel.cell];
    assert.ok(
      reel.x >= 0.2 * 1080 && reel.x + w <= 0.8 * 1080,
      'a fifth of the width clear each side',
    );
    assert.ok(Math.abs(reel.y + h / 2 - 960) <= 1 / pixelRatio);
    assert.ok(Math.abs(reel.y - square.y - 420) <= 1 / pixelRatio);
  }
  // The font style: as wide, centred on the same point, its ink and shadow inside the frame.
  for (const pixelRatio of [1, 2]) {
    const { layout, images } = fontTitleFrame(pixelRatio, 1, FRAME_SIZES.reel);
    const [x, y, w, h] = images[0].r;
    assert.ok(x >= 0.15 * 1080 && x + w <= 0.85 * 1080);
    assert.ok(y >= 0 && y + h <= 1920);
    // Its box runs a shadow's cell further down than up, round the frame's middle.
    assert.ok(Math.abs(y + (h - layout.cell) / 2 - 960) <= 1);
  }
});

test('export sizes follow the format, labelled in pixels, at the same take pixel ratio', () => {
  assert.deepEqual(exportPixels('square', 1080), [1080, 1080]);
  assert.deepEqual(exportPixels('square', 2160), [2160, 2160]);
  assert.deepEqual(exportPixels('reel', 1080), [1080, 1920]);
  assert.deepEqual(exportPixels('reel', 2160), [2160, 3840]);
  assert.deepEqual(
    EXPORT_SIZES.map((size) => sizeLabel('reel', size)),
    ['1080 × 1920', '2160 × 3840'],
  );
  assert.deepEqual(
    EXPORT_SIZES.map((size) => sizeLabel('square', size)),
    ['1080 × 1080', '2160 × 2160'],
  );
  // Short enough for the panel's list without wrapping.
  FORMATS.forEach((f) =>
    EXPORT_SIZES.forEach((size) => assert.ok(sizeLabel(f, size).length <= 11)),
  );
  // The take's pixel ratio is the size over the frame's width: the canvas is then that many pixels.
  for (const format of FORMATS) {
    const frame = FRAME_SIZES[format];
    for (const size of EXPORT_SIZES) {
      const ratio = takePixelRatio(size, frame.x);
      assert.deepEqual([frame.x * ratio, frame.y * ratio], exportPixels(format, size));
    }
  }
});

test("widescreen bars are the square's only; in the reel they would leave a thin strip", () => {
  assert.equal(hasWidescreen('square'), true);
  assert.equal(hasWidescreen('reel'), false);
  const bar = widescreenBar(1080, 1920, 1);
  assert.ok((1920 - 2 * bar) / 1920 < 0.25);
});

console.log('mist');

/** A frame of the land at a view, as the sketch hands it to the mist, in device pixels. */
const mistFrame = (
  zoom: number,
  pan: Pt,
  pixelRatio = 2,
  format: 'square' | 'reel' = 'square',
): MistFrame => {
  const frame = FRAME_SIZES[format];
  const origin = viewOrigin({ pan: { ...pan }, zoom }, frame);
  return {
    width: frame.x * pixelRatio,
    height: frame.y * pixelRatio,
    cell: mistCellPixels(zoom, pixelRatio),
    origin: {
      x: Math.round(origin.x * pixelRatio),
      y: Math.round(origin.y * pixelRatio),
    },
    scale: zoom * pixelRatio,
  };
};
const litShare = (seed: string, amount: number, turn: number, frame: MistFrame) => {
  const mist = createMist(seed);
  const { cols, rows, count } = mistCells(
    mist,
    mist.levelFor(coverageAt(amount, turn)),
    turn,
    frame,
  );
  return count / (cols * rows);
};

test('mist is on at the start, at amount 0.15', () => {
  assert.deepEqual(MIST_DEFAULTS, { mist: true, amount: 0.15 });
});

test('mist: with it off the paint steps are exactly as before; on, it lies after the shadows, its thin veil after all that stands', () => {
  const all = startingLayers();
  assert.deepEqual(paintSteps(all, { mist: false }), paintSteps(all));
  assert.deepEqual(paintSteps(all, {}), paintSteps(all));
  for (const name of layerNames()) {
    const shown = { ...all, [name]: false };
    assert.deepEqual(paintSteps(shown, { mist: false }), paintSteps(shown), name);
    // On, it is two steps more, the mist and its thin veil last, and nothing else moves.
    const withMist = paintSteps(shown, { mist: true });
    assert.deepEqual(
      withMist.filter((step) => step.draw !== 'mist' && step.draw !== 'mistThin'),
      paintSteps(shown),
      name,
    );
    assert.deepEqual(withMist.at(-1), { draw: 'mistThin' }, name);
  }
  const steps = paintSteps(all, { mist: true }).map((step) =>
    step.draw === 'overlay' ? step.layer : step.draw,
  );
  const at = (name: string) => steps.indexOf(name);
  for (const below of ['laneways', 'roads', 'roadLines', 'plots', 'shadows']) {
    assert.ok(at(below) < at('mist'), below);
  }
  for (const above of ['tractors', 'bushes', 'hayMounds', 'pind', 'trees']) {
    assert.ok(at(above) > at('mist') && at(above) < at('mistThin'), above);
  }
});

test('mist: the layer draws nothing when no square is lit', () => {
  const calls: string[] = [];
  const context = new Proxy({} as MistContext, {
    get: (_, key) => () => calls.push(String(key)),
    set: (_, key) => (calls.push(`set ${String(key)}`), true),
  });
  const draw = createMistLayer(mistTone.color, mistTone.alpha);
  draw(context, { cols: 4, rows: 4, lit: new Uint8Array(16), count: 0 }, 6);
  assert.deepEqual(calls, []);
});

test('mist burns off: the amount at the start, falling steadily, none from CLEAR_AT to the end', () => {
  for (const amount of [0, 0.3, 0.5, 0.7, 1]) {
    assert.equal(coverageAt(amount, 0), amount);
    let last = Infinity;
    for (let i = 0; i <= 1000; i++) {
      const turn = (i / 1000) * 0.999999;
      const share = coverageAt(amount, turn);
      assert.ok(share <= last, `${amount} at ${turn}`);
      assert.ok(share >= 0);
      last = share;
    }
    assert.equal(coverageAt(amount, CLEAR_AT), 0);
    assert.equal(coverageAt(amount, 0.999999), 0);
  }
  // Steadily: thinning all the way through, not a drop at one moment.
  const drops = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map(
    (t) => coverageAt(1, t - 0.1) - coverageAt(1, t),
  );
  drops.forEach((drop) => assert.ok(drop > 0.02 && drop < 0.3, `${drop}`));
});

test("mist: the land's covered share is the clock's, and the level only rises as it burns off", () => {
  const mist = createMist('punjab');
  for (const amount of [0.3, 0.7, 1]) {
    let lastLevel = -Infinity;
    // Up to the end of the turn: at 1 it is the next turn's start, thick again.
    for (let i = 0; i < 100; i++) {
      const target = coverageAt(amount, i / 100);
      const level = mist.levelFor(target);
      if (target > 0) assert.ok(Math.abs(mist.coverage(level) - target) < 1e-6, `${amount} ${i}`);
      else assert.equal(level, Infinity);
      assert.ok(level >= lastLevel);
      lastLevel = level;
    }
  }
});

test('mist: the lit share over the frame rises with the amount, near it, and is none at 0', () => {
  // Zoomed all the way out in the reel: a wide stretch of land, many patches.
  const frame = mistFrame(0.25, { x: 0, y: 0 }, 2, 'reel');
  const shares = [0, 0.2, 0.4, 0.6, 0.8, 1].map((amount) => litShare('punjab', amount, 0, frame));
  assert.equal(shares[0], 0);
  shares.slice(1).forEach((share, i) => assert.ok(share > shares[i], `${shares}`));
  // The amount is the land under mist; the cap lights only its share of that.
  [0, 0.2, 0.4, 0.6, 0.8, 1].forEach((amount, i) =>
    assert.ok(Math.abs(shares[i] - amount * FILL_CAP) < 0.1, `${amount}: ${shares[i]}`),
  );
  // And it burns off over the frame too.
  const turns = [0, 0.2, 0.4, 0.6, CLEAR_AT, 0.9];
  const burning = turns.map((turn) => litShare('punjab', 0.7, turn, frame));
  assert.ok(burning[0] > 0.5 * FILL_CAP, `${burning}`);
  assert.equal(burning[4], 0);
  assert.equal(burning[5], 0);
  assert.ok(burning[0] > burning[2] && burning[2] > burning[3], `${burning}`);
});

test('mist: in patches, thick in the middle and dithered at the edges', () => {
  const frame = mistFrame(1, { x: 0, y: 0 });
  const mist = createMist('punjab');
  const { cols, rows, lit } = mistCells(mist, mist.levelFor(0.5), 0, frame);
  // 8 × 8 blocks of squares: some as full as the cap lets them, some none, and
  // some between (the dither).
  const most = Math.round(64 * FILL_CAP);
  let [full, empty, between] = [0, 0, 0];
  for (let by = 0; by + 8 <= rows; by += 8) {
    for (let bx = 0; bx + 8 <= cols; bx += 8) {
      let n = 0;
      for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 8; x++) n += lit[y * cols + x];
      if (n === most) full++;
      else if (n === 0) empty++;
      else between++;
    }
  }
  const blocks = full + empty + between;
  assert.ok(full / blocks > 0.15, `full ${full}/${blocks}`);
  assert.ok(empty / blocks > 0.15, `empty ${empty}/${blocks}`);
  assert.ok(between / blocks > 0.1, `between ${between}/${blocks}`);
});

test('mist: never a solid sheet, at most the cap of any 8 × 8 tile lit at any density', () => {
  assert.ok(FILL_CAP > 0.5 && FILL_CAP < 0.8, `${FILL_CAP}`);
  const most = Math.round(64 * FILL_CAP);
  assert.equal(BAYER.filter((t) => t < FILL_CAP).length, most);
  const mist = createMist('punjab');
  for (const zoom of [0.25, 1, 2]) {
    const frame = mistFrame(zoom, { x: 0, y: 0 });
    // From all the land under mist (the density everywhere far over the level) to a little.
    for (const level of [-10, mist.levelFor(1), mist.levelFor(0.7), mist.levelFor(0.15)]) {
      const { cols, rows, lit } = mistCells(mist, level, 0.1, frame);
      let fullest = 0;
      for (let by = 0; by + 8 <= rows; by += 8) {
        for (let bx = 0; bx + 8 <= cols; bx += 8) {
          let n = 0;
          for (let y = by; y < by + 8; y++)
            for (let x = bx; x < bx + 8; x++) n += lit[y * cols + x];
          fullest = Math.max(fullest, n);
        }
      }
      assert.ok(fullest <= most, `zoom ${zoom} level ${level}: ${fullest}`);
      if (level === -10) assert.equal(fullest, most, `the thickest is the cap, zoom ${zoom}`);
    }
  }
});

test('mist over tall things: a thinner share than over the ground at every density, none where the ground has none', () => {
  assert.ok(THIN_CAP > 0 && THIN_CAP < FILL_CAP, `${THIN_CAP}`);
  const [most, thinMost] = [Math.round(64 * FILL_CAP), Math.round(64 * THIN_CAP) - 1];
  // At every density, held level over a frame: thinner over tall things, none where the ground has none.
  const frame1 = mistFrame(1, { x: 0, y: 0 });
  for (let d = 0; d <= 0.16; d += 0.0005) {
    const flat = { density: () => d } as unknown as ReturnType<typeof createMist>;
    const { cols, lit, thin } = mistCells(flat, 0, 0, frame1);
    let [n, t] = [0, 0];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        n += lit[y * cols + x];
        t += thin[y * cols + x];
      }
    }
    if (n === 0) assert.equal(t, 0, `${d}`);
    else assert.ok(t < n, `density ${d}: ${t} of ${n}`);
  }
  const mist = createMist('punjab');
  for (const zoom of [0.25, 1, 2]) {
    const frame = mistFrame(zoom, { x: 0, y: 0 });
    for (const level of [
      -10,
      mist.levelFor(1),
      mist.levelFor(0.7),
      mist.levelFor(0.15),
      Infinity,
    ]) {
      const { cols, rows, lit, thin } = mistCells(mist, level, 0.1, frame);
      // A square is thin only where it is lit.
      for (let i = 0; i < lit.length; i++) assert.ok(thin[i] <= lit[i], `${zoom} ${level} ${i}`);
      let [tiles, thinnest] = [0, 0];
      for (let by = 0; by + 8 <= rows; by += 8) {
        for (let bx = 0; bx + 8 <= cols; bx += 8) {
          let [n, t] = [0, 0];
          for (let y = by; y < by + 8; y++) {
            for (let x = bx; x < bx + 8; x++) {
              n += lit[y * cols + x];
              t += thin[y * cols + x];
            }
          }
          if (n === 0) assert.equal(t, 0);
          else assert.ok(t <= n, `zoom ${zoom} level ${level}: ${t} of ${n}`);
          assert.ok(t <= thinMost && n <= most);
          if (n > 0) tiles++;
          thinnest = Math.max(thinnest, t);
        }
      }
      // The thickest still shows a veil over the tall things, never none.
      if (level === -10) assert.equal(thinnest, thinMost, `zoom ${zoom}`);
      if (level === Infinity) assert.equal(tiles, 0);
    }
  }
});

test('mist in two passes: every lit square once, the thin ones last, none of them over the tractor', () => {
  const mist = createMist('punjab');
  const frame = mistFrame(1, { x: 0, y: 0 });
  const cells = mistCells(mist, mist.levelFor(0.7), 0.1, frame);
  const { cols, rows, lit, thin } = cells;
  const check = (clear: DeviceRect[]) => {
    const { low, high } = splitMist(cells, frame.cell, clear);
    let [l, h] = [0, 0];
    for (let i = 0; i < lit.length; i++) {
      assert.equal(low.lit[i] + high.lit[i], lit[i], `${i}`);
      assert.ok(high.lit[i] <= thin[i]);
      l += low.lit[i];
      h += high.lit[i];
    }
    assert.equal(low.count, l);
    assert.equal(high.count, h);
    return high;
  };
  // With nothing kept clear, the thin squares are the last pass.
  assert.deepEqual(check([]).lit, thin);
  // Over the tractor none: a rectangle not on the squares' grid, and one off the canvas's edge.
  const rects: DeviceRect[] = [
    { x: 101.5, y: 203.25, w: 37, h: 29 },
    { x: -10, y: frame.height - 12, w: 40, h: 40 },
  ];
  const high = check(rects);
  let overTractor = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const [x0, y0] = [col * frame.cell, row * frame.cell];
      const touches = rects.some(
        ({ x, y, w, h }) => x0 < x + w && x0 + frame.cell > x && y0 < y + h && y0 + frame.cell > y,
      );
      if (touches) overTractor += high.lit[row * cols + col];
    }
  }
  assert.equal(overTractor, 0);
});

test("mist: the tractor's reach holds every pixel it draws, at every heading", () => {
  const ratio = 2;
  const rigs = drawRigs({
    toWorld: (x, y) => [x * 9, y * 9],
    cell: 9,
    tones: tractorTones,
    shadow: '#000',
  });
  for (let k = 0; k < 16; k++) {
    const angle = (k / 16) * 2 * Math.PI;
    const pose = { tractor: { middle: [3, 4], heading: [Math.cos(angle), Math.sin(angle)] } };
    const rig = { pose: pose as unknown as RigPose, at: { x: 10, y: 20 }, grown: 1 };
    const points: [number, number][] = [];
    const transform = { a: ratio, b: 0, c: 0, d: ratio, e: 5, f: 7 };
    const context = {
      getTransform: () => transform,
      save() {},
      restore() {},
      setTransform() {},
      beginPath() {},
      closePath() {},
      fill() {},
      moveTo: (x: number, y: number) => points.push([x, y]),
      lineTo: (x: number, y: number) => points.push([x, y]),
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;
    for (const size of [0.5, 1, 2]) {
      points.length = 0;
      const [reach] = rigs.reach(context, [rig], size);
      rigs.body(context, [rig], size);
      assert.ok(points.length > 0);
      for (const [x, y] of points) {
        assert.ok(
          x >= reach.x && x <= reach.x + reach.w && y >= reach.y && y <= reach.y + reach.h,
          `${k} ${size}: ${x},${y} outside ${JSON.stringify(reach)}`,
        );
      }
    }
  }
  // Not risen yet, nothing to keep clear.
  assert.deepEqual(
    rigs.reach(
      {
        getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
      } as unknown as CanvasRenderingContext2D,
      [],
      1,
    ),
    [],
  );
});

test('mist: the same seed gives the same mist; another seed, another', () => {
  const frame = mistFrame(1, { x: 0, y: 0 });
  const cells = (seed: string) => {
    const mist = createMist(seed);
    return mistCells(mist, mist.levelFor(0.5), 0.2, frame).lit;
  };
  assert.deepEqual(cells('punjab'), cells('punjab'));
  assert.notDeepEqual(cells('punjab'), cells('malwa'));
  assert.equal(
    createMist('punjab').density(123, 456, 0.3),
    createMist('punjab').density(123, 456, 0.3),
  );
});

test('mist: a land point keeps its density under pan, and its squares move with it', () => {
  const mist = createMist('punjab');
  const level = mist.levelFor(0.5);
  const a = mistFrame(1, { x: 0, y: 0 });
  // A pan of a whole number of 8-square blocks: the dither and the samples line up again.
  const step = (8 * a.cell) / a.scale;
  const b = mistFrame(1, { x: 3 * step, y: -2 * step });
  assert.equal(b.cell, a.cell);
  const shift = { x: (a.origin.x - b.origin.x) / a.cell, y: (a.origin.y - b.origin.y) / a.cell };
  assert.deepEqual(shift, { x: 24, y: -16 });
  const [litA, litB] = [a, b].map((frame) => mistCells(mist, level, 0.1, frame));
  let compared = 0;
  for (let row = 0; row < litA.rows; row++) {
    for (let col = 0; col < litA.cols; col++) {
      const [colB, rowB] = [col - shift.x, row - shift.y];
      if (colB < 0 || rowB < 0 || colB >= litB.cols || rowB >= litB.rows) continue;
      // The same land under both.
      const [pa, pb] = [cellLand(a, col, row), cellLand(b, colB, rowB)];
      assert.ok(Math.hypot(pa.x - pb.x, pa.y - pb.y) < 1e-9);
      assert.equal(litB.lit[rowB * litB.cols + colB], litA.lit[row * litA.cols + col]);
      compared++;
    }
  }
  assert.ok(compared > litA.cols * litA.rows * 0.5);
  // Any pan: the density at a land point does not depend on the view.
  for (const pan of [
    { x: 17.3, y: -40.1 },
    { x: -800, y: 950 },
  ]) {
    const frame = mistFrame(1, pan);
    const { x, y } = cellLand(frame, 10, 20);
    assert.equal(mist.density(x, y, 0.4), createMist('punjab').density(x, y, 0.4));
  }
});

test('mist: the wind carries the density slowly through the fixed squares', () => {
  const mist = createMist('punjab');
  const frame = mistFrame(1, { x: 0, y: 0 });
  const level = mist.levelFor(0.5);
  // A second of the 120 s run moves it a little: most squares stay as they are.
  const [now, next] = [0.3, 0.3 + 1 / 120].map((turn) => mistCells(mist, level, turn, frame).lit);
  let changed = 0;
  now.forEach((v, i) => (changed += v === next[i] ? 0 : 1));
  assert.ok(changed > 0 && changed / now.length < 0.03, `${changed / now.length}`);
});

test('mist squares: whole device pixels, about 1 canvas unit at zoom 1, gently following the zoom', () => {
  assert.equal(mistCellPixels(1, 2), 2);
  assert.equal(mistCellPixels(0.25, 2), 1);
  assert.equal(mistCellPixels(2, 2), 3);
  // At 1× a square is one device pixel at every zoom the sketch has.
  for (const zoom of [0.25, 0.5, 1, 2]) assert.equal(mistCellPixels(zoom, 1), 1);
  for (const ratio of [1, 2, 4]) {
    let last = 0;
    for (const zoom of [0.25, 0.5, 1, 2]) {
      const cell = mistCellPixels(zoom, ratio);
      assert.ok(Number.isInteger(cell) && cell >= 1);
      assert.ok(cell >= last);
      last = cell;
    }
    // Far less than the land's change: zoom 0.25 to 2 is 8 times; the squares about 3.
    assert.ok(mistCellPixels(2, ratio) / mistCellPixels(0.25, ratio) < 4);
  }
});

test('mist dither: the 8 × 8 Bayer thresholds, each once', () => {
  const ranks = [...BAYER].map((v) => Math.round(v * 64 - 0.5)).sort((p, q) => p - q);
  assert.deepEqual(
    ranks,
    Array.from({ length: 64 }, (_, i) => i),
  );
  // Neighbours far apart: no two side by side within 8 ranks (the hallmark of ordered dither).
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 7; x++) {
      assert.ok(Math.abs(BAYER[y * 8 + x] - BAYER[y * 8 + x + 1]) * 64 >= 8);
    }
  }
});

test("mist colour: a pale cool grey from Tempest in a Teapot's hue, well short of white", () => {
  const color = oklch(mistTone.color)!;
  assert.equal(mistTone.color, '#c4d0d3');
  assert.ok(Math.abs(color.l - 0.85) < 0.01);
  assert.ok(color.c < 0.02);
  assert.ok(Math.abs((color.h ?? 0) - 211) < 10);
  assert.ok(mistTone.alpha > 0.5 && mistTone.alpha < 1);
});

test('mist: clear before the glide title shows, on every loop length', () => {
  for (const path of Object.values(DRIFT_RANGES.zoomPath)) {
    for (const loopSeconds of DRIFT_RANGES.loopSeconds) {
      // The title starts at its last move and is whole a second later.
      const starts = lastMoveAt(path);
      const whole = starts + FADE_SECONDS / loopSeconds;
      assert.ok(starts >= CLEAR_AT);
      assert.equal(coverageAt(1, starts), 0);
      assert.equal(coverageAt(1, whole), 0);
    }
  }
});

console.log(`\n${passed} tests passed`);
