/**
 * Node smoke test for Fields of Punjab's trailer mode (`trailer.ts`, and the
 * looped mist in `mist.ts`): the land that repeats along the flight, the
 * camera that flies one period a loop, the copies of the band a frame draws,
 * the mist that holds still in amount and comes back where it began, the
 * title, the take's length, and what turning the mode on and off keeps.
 * Run: `npx tsx scripts/punjab-trailer-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import {
  createGlide,
  glideView,
  growthAt,
  loopsPerRun,
  RUN_SECONDS,
} from '../src/sketches/punjab-fields/drift';
import { FRAME_SIZES, LAND, viewOrigin, visibleBounds } from '../src/sketches/punjab-fields/format';
import type { Format } from '../src/sketches/punjab-fields/format';
import { createLand, ROAD_WIDTH } from '../src/sketches/punjab-fields/land';
import { createTiltedLattice } from '../src/sketches/punjab-fields/layout';
import {
  coverageAt,
  createLoopedMist,
  createMist,
  mistCellPixels,
  mistCells,
  splitMist,
} from '../src/sketches/punjab-fields/mist';
import type { MistField } from '../src/sketches/punjab-fields/mist';
import { fieldsPalette, overlayPalette } from '../src/sketches/punjab-fields/palette';
import { isPlainGround, plotPatches, roadPatches } from '../src/sketches/punjab-fields/patches';
import { chooseFarmsteads } from '../src/sketches/punjab-fields/pind';
import {
  EXPORT_FPS,
  runPlayheadAt,
  takeFrameCount,
  takeFrameTimes,
} from '../src/sketches/punjab-fields/take';
import {
  bandCopies,
  bandRowsFor,
  createTrailerLand,
  DEFAULT_PACE,
  DIP_CLEAR,
  DIP_CUT,
  DIP_HOLD,
  DIP_RISE,
  DIP_START,
  dipAt,
  enterTrailer,
  GLIDE_PACE_SECONDS,
  latticeTilt,
  leaveTrailer,
  loopShare,
  paceIn,
  pacesFor,
  periodUnits,
  REPEAT_MARGIN,
  repeatFlight,
  SEAMLESS_LATTICE,
  SLOW_SPEED,
  slowAhead,
  slowClock,
  slowFrame,
  slowView,
  TRAILER_HYPOT,
  TRAILER_PACES,
  TRAILER_ROWS,
  TRAILER_SECONDS,
  TRAILER_STEP,
  TIGHT_LATTICE,
  TIGHT_ZOOM,
  TRAILER_TILT,
  trailerFlight,
  trailerTitleOpacity,
  trailerTurn,
} from '../src/sketches/punjab-fields/trailer';
import * as trailerModule from '../src/sketches/punjab-fields/trailer';
import { ZOOM } from '../src/sketches/punjab-fields/zoom';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

/** As in `fields.ts`. */
const CELL = 4;
const LAND_SIDE = 1080;
const lattice = createTiltedLattice({
  width: LAND_SIDE,
  height: LAND_SIDE,
  cell: CELL,
  tilt: TRAILER_TILT,
});
const SEEDS = ['punjab', 'trailer-1', 'trailer-2'];
const ZOOMS = [0.25, 0.5, 0.73, 1, 1.37, 2];
const FORMATS: Format[] = ['square', 'reel'];
const landOf = (seed: string, bandRows: number) =>
  createTrailerLand({ seed, cols: lattice.cols, bandRows, cell: CELL, plantingDensity: 0.06 });

console.log('period');

test('the step is a Pythagorean triple near 35°, a row deep plus its road', () => {
  const { x, y } = TRAILER_STEP;
  assert.equal(x * x + y * y, TRAILER_HYPOT * TRAILER_HYPOT);
  const degrees = (TRAILER_TILT * 180) / Math.PI;
  assert.ok(Math.abs(degrees - 35) < 0.6, `${degrees}`);
  assert.equal(TRAILER_ROWS + ROAD_WIDTH, y);
  // Rows meet at T-junctions: the shift is well away from a whole tile.
  const stepX = lattice.cols + ROAD_WIDTH;
  const shift = x % stepX;
  assert.ok(shift > 40 && shift < stepX - 40, `${shift} of ${stepX}`);
});

test('one period points straight down the screen, a whole number of canvas units long', () => {
  for (const bandRows of [1, 2, 3, 5]) {
    const { period } = landOf('punjab', bandRows);
    const [x0, y0] = lattice.toWorld(0, 0);
    const [x1, y1] = lattice.toWorld(period.x, period.y);
    assert.ok(Math.abs(x1 - x0) < 1e-9, `drift across ${x1 - x0}`);
    assert.ok(Math.abs(y1 - y0 - periodUnits(bandRows, CELL)) < 1e-9);
    assert.ok(Number.isInteger(periodUnits(bandRows, CELL)));
  }
  assert.equal(periodUnits(1, CELL), 1844);
});

test('a frame never shows the same land twice: rows a period by format and zoom', () => {
  for (const format of FORMATS) {
    for (const zoom of [...ZOOMS, ZOOM.min, ZOOM.max]) {
      const height = FRAME_SIZES[format].y;
      const rows = bandRowsFor(height, zoom, CELL);
      assert.ok(height / zoom + REPEAT_MARGIN <= periodUnits(rows, CELL));
      // And no more than that: the flight is as slow as it can be.
      if (rows > 1) assert.ok(height / zoom + REPEAT_MARGIN > periodUnits(rows - 1, CELL));
    }
  }
  assert.equal(bandRowsFor(1080, 1, CELL), 1);
  assert.equal(bandRowsFor(1920, 1, CELL), 2);
  assert.equal(bandRowsFor(1080, 0.25, CELL), 3);
  assert.equal(bandRowsFor(1920, 0.25, CELL), 5);
});

console.log('land');

test('the land one period on is the same land: plan, plantings, fills, farmsteads, hay', () => {
  const palette = fieldsPalette();
  for (const seed of SEEDS) {
    for (const bandRows of [1, 2, 3]) {
      const land = landOf(seed, bandRows);
      for (let row = -bandRows; row < bandRows; row++) {
        for (const column of [-2, -1, 0, 1, 2]) {
          const a = land.tileAt(column, row);
          const b = land.tileAt(column, row + bandRows);
          assert.equal(b.x - a.x, land.period.x);
          assert.equal(b.y - a.y, land.period.y);
          assert.equal(a.seed, b.seed);
          assert.deepEqual(a.layout, b.layout);
          const specs = (tile: typeof a) => [
            ...plotPatches(tile, lattice.toWorld, palette).map((patch) => patch.wanted.spec),
            ...roadPatches(tile, lattice.toWorld, overlayPalette).map((p) => p.wanted.spec),
          ];
          assert.deepEqual(specs(a), specs(b));
          const yards = (tile: typeof a) =>
            chooseFarmsteads(tile.seed, tile.layout, palette).map(({ plot }) => plot);
          assert.deepEqual(yards(a), yards(b));
          const hay = (tile: typeof a) =>
            tile.layout.plots.filter((plot) => isPlainGround(plot, tile.seed, palette));
          assert.deepEqual(hay(a), hay(b));
        }
      }
    }
  }
});

test('the rows of a period differ, and so do the columns', () => {
  const land = landOf('punjab', 3);
  const seeds = new Set(
    [0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => land.tileAt(column, row).seed)),
  );
  assert.equal(seeds.size, 9);
  assert.equal(land.tileAt(0, 0).seed, 'punjab');
});

test('tiles meet with a road between them and leave no gap', () => {
  const land = landOf('punjab', 2);
  const a = land.tileAt(0, 0);
  const right = land.tileAt(1, 0);
  const below = land.tileAt(0, 1);
  assert.equal(right.x - a.x, a.layout.cols + ROAD_WIDTH);
  assert.equal(below.y - a.y, a.layout.rows + ROAD_WIDTH);
  assert.equal(a.layout.rows, TRAILER_ROWS);
  // The road along a tile's bottom runs the whole step, so a shifted row meets it.
  const bottom = a.layout.ways.find((way) => way.along === 'x' && way.y === a.layout.rows);
  assert.equal(bottom?.w, a.layout.cols + ROAD_WIDTH);
});

test('tilesIn gives the band only, every tile in it that the bounds touch', () => {
  const land = landOf('punjab', 2);
  const found = land.tilesIn({ x: -500, y: -2000, w: 1500, h: 5000 });
  assert.ok(found.length > 0);
  assert.ok(found.every((tile) => tile.y === 0 || tile.y === TRAILER_STEP.y));
  const rows = new Set(found.map((tile) => tile.y));
  assert.equal(rows.size, 2);
  assert.deepEqual(land.tilesIn({ x: 0, y: 2 * TRAILER_STEP.y + 10, w: 100, h: 100 }), []);
});

test('the bare seed has the same tile at the origin whatever the period', () => {
  const one = landOf('punjab', 1).tileAt(0, 0);
  const three = landOf('punjab', 3).tileAt(0, 0);
  assert.deepEqual(one.layout, three.layout);
});

test('trailer off: the usual land is as it was (35°, the origin is the bare seed), rows as deep', () => {
  const usual = createTiltedLattice({
    width: LAND_SIDE,
    height: LAND_SIDE,
    cell: CELL,
    tilt: (35 * Math.PI) / 180,
  });
  assert.equal(usual.rows, TRAILER_ROWS);
  const land = createLand({ seed: 'punjab', cols: usual.cols, rows: usual.rows });
  const [tile] = land.tilesIn({ x: 0, y: 0, w: 1, h: 1 });
  assert.equal(tile.seed, 'punjab');
  assert.equal(tile.layout.rows, usual.rows);
});

console.log('flight');

test('one loop on the camera is exactly one period on, in whole device pixels', () => {
  for (const format of FORMATS) {
    const frame = FRAME_SIZES[format];
    for (const zoom of ZOOMS) {
      const rows = bandRowsFor(frame.y, zoom, CELL);
      const period = periodUnits(rows, CELL);
      for (const pixelRatio of [1, 2]) {
        for (const pan of [
          { x: 0, y: 0 },
          { x: 123.4, y: -987.65 },
        ]) {
          const view = { pan, zoom };
          for (const turn of [0, 0.3, 1, 5]) {
            const a = trailerFlight(view, frame, turn, period, pixelRatio);
            const b = trailerFlight(view, frame, turn + 1, period, pixelRatio);
            assert.equal(b.origin.x, a.origin.x);
            assert.equal(b.origin.y, a.origin.y + a.step);
            assert.ok(Number.isInteger(a.step * pixelRatio));
            assert.ok(Number.isInteger(a.origin.y * pixelRatio));
          }
          const { zoom: drawn, step } = trailerFlight(view, frame, 0, period, pixelRatio);
          assert.ok(Math.abs(drawn * period - step) < 1e-9);
          assert.ok(Math.abs(drawn - zoom) <= 0.5 / period + 1e-12, `${drawn} for ${zoom}`);
        }
      }
    }
  }
});

test('the flight goes straight up at a constant speed, over the user centre half-way', () => {
  const frame = FRAME_SIZES.square;
  const period = periodUnits(1, CELL);
  const view = { pan: { x: 40, y: 10 }, zoom: 1 };
  const ys = [0, 0.25, 0.5, 0.75].map((t) => trailerFlight(view, frame, t, period, 2).origin.y);
  const steps = ys.slice(1).map((y, i) => y - ys[i]);
  steps.forEach((d) => assert.ok(Math.abs(d - period / 4) <= 0.5));
  const xs = [0, 0.5, 0.9].map((t) => trailerFlight(view, frame, t, period, 2).origin.x);
  assert.equal(new Set(xs).size, 1);
  const half = trailerFlight(view, frame, 0.5, period, 2);
  const bounds = visibleBounds({ ...view, zoom: half.zoom }, frame, 0, half.origin);
  assert.ok(Math.abs(bounds.x + bounds.w / 2 - (LAND_SIDE / 2 + 40)) < 1);
  assert.ok(Math.abs(bounds.y + bounds.h / 2 - (LAND_SIDE / 2 + 10)) < 1);
});

test('the copies of the band drawn one loop on are the ones before, one period lower', () => {
  const band = 2 * TRAILER_STEP.y;
  const before = bandCopies(-300, 900, band, 20);
  const after = bandCopies(-300 - band, 900 - band, band, 20);
  assert.deepEqual(
    after,
    before.map((k) => k - 1),
  );
  // Every copy that reaches the rows is there, and none further off.
  for (let k = -5; k <= 5; k++) {
    const reaches = -300 - k * band <= band + 20 && 900 - k * band >= -20;
    assert.equal(before.includes(k), reaches, `copy ${k}`);
  }
});

console.log('clock, take and title');

test('the take is one loop: 10 × fps frames, and the next would be frame 0 again', () => {
  for (const fps of [...EXPORT_FPS, 24]) {
    assert.equal(takeFrameCount(TRAILER_SECONDS, fps), TRAILER_SECONDS * fps);
    const times = takeFrameTimes(TRAILER_SECONDS, fps);
    const turns = times.map((ms) => trailerTurn(runPlayheadAt(ms), RUN_SECONDS));
    assert.equal(turns[0], 0);
    turns.forEach((turn) => assert.ok(turn >= 0 && turn < 1));
    // The frame after the last is a whole loop on.
    const next = times[times.length - 1] + 1000 / fps;
    assert.ok(Math.abs(trailerTurn(runPlayheadAt(next), RUN_SECONDS) - 1) < 1e-9);
  }
});

test('the live run holds a whole number of loops', () => {
  assert.equal(RUN_SECONDS % TRAILER_SECONDS, 0);
  assert.equal(trailerTurn(1, RUN_SECONDS), RUN_SECONDS / TRAILER_SECONDS);
  assert.equal(loopShare(trailerTurn(0.5, RUN_SECONDS)), 0);
  assert.equal(growthAt(0), 0);
});

test('the title is on at full strength for the whole loop', () => {
  for (let i = 0; i <= 100; i++) assert.equal(trailerTitleOpacity(true), 1);
  assert.equal(trailerTitleOpacity(false), 0);
});

test('turning it on turns the title on; off puts back every camera and mist setting', () => {
  const camera = { drift: true, move: 'glide', title: false, titleStyle: 'pixel', loop: 40 };
  const mist = { mist: true, amount: 0.3 };
  const was = structuredClone({ camera, mist });
  const saved = enterTrailer(camera, mist);
  assert.equal(camera.title, true);
  camera.titleStyle = 'font';
  camera.drift = false;
  mist.amount = 0.9;
  leaveTrailer(camera, mist, saved);
  assert.deepEqual({ camera, mist }, was);
});

console.log('mist');

test('the looped mist repeats down the land with the period, and across a loop', () => {
  for (const rows of [1, 3]) {
    const period = periodUnits(rows, CELL);
    const mist = createLoopedMist('punjab', period);
    for (let i = 0; i < 200; i++) {
      const [x, y, t] = [i * 37.3 - 2000, i * 91.7 - 5000, (i % 10) / 10];
      const d = mist.density(x, y, t);
      assert.ok(Math.abs(mist.density(x, y + period, t) - d) < 1e-9);
      assert.ok(Math.abs(mist.density(x, y - 3 * period, t) - d) < 1e-9);
      assert.ok(Math.abs(mist.density(x, y, t + 1) - d) < 1e-9);
    }
    assert.equal(mist.density(10, 20, 1), mist.density(10, 20, 0));
  }
});

test('the looped mist drifts within the loop, and holds the amount set', () => {
  const mist = createLoopedMist('punjab', periodUnits(1, CELL));
  const moved = [0.25, 0.5].some((t) => mist.density(300, 400, t) !== mist.density(300, 400, 0));
  assert.ok(moved);
  for (const amount of [0.15, 0.4, 0.7]) {
    const covered = mist.coverage(mist.levelFor(amount));
    assert.ok(Math.abs(covered - amount) < 0.01, `${covered} for ${amount}`);
  }
  // The usual mist still burns off and is its own.
  assert.equal(coverageAt(0.5, 0.9), 0);
  assert.notEqual(createMist('punjab').density(0, 0, 0), mist.density(0, 0, 0));
});

test('the lit squares one loop on, a period lower, are the same squares', () => {
  for (const format of FORMATS) {
    const frame = FRAME_SIZES[format];
    for (const zoom of [0.25, 1, 2]) {
      const rows = bandRowsFor(frame.y, zoom, CELL);
      const period = periodUnits(rows, CELL);
      const mist = createLoopedMist('punjab', period);
      const level = mist.levelFor(0.4);
      for (const pixelRatio of [1, 2]) {
        const view = { pan: { x: 0, y: 0 }, zoom };
        const cell = mistCellPixels(zoom, pixelRatio);
        const cellsAt = (turn: number) => {
          const flight = trailerFlight(view, frame, turn, period, pixelRatio);
          return mistCells(mist, level, loopShare(turn), {
            width: frame.x * pixelRatio,
            height: frame.y * pixelRatio,
            cell,
            origin: { x: flight.origin.x * pixelRatio, y: flight.origin.y * pixelRatio },
            scale: flight.zoom * pixelRatio,
          });
        };
        const first = cellsAt(0);
        const next = cellsAt(1);
        assert.ok(first.count > 0);
        assert.equal(next.count, first.count);
        assert.deepEqual(next.lit, first.lit);
      }
    }
  }
});

// Slow pace: the 60 s glide's speed, looping by a dip through mist.

/** As in `fields.ts`: how far the pan reaches each way, in land sizes. */
const PAN_REACH = 2;

test('fields.ts reaches as far as the slow speed assumes', () => {
  const source = readFileSync(
    new URL('../src/sketches/punjab-fields/fields.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /^const PAN_REACH = 2;$/m);
  assert.equal(LAND.y, 1080);
});

test('the slow speed is the 60 s glide speed, measured off the glide itself', () => {
  const reach = { x: PAN_REACH * LAND.x, y: PAN_REACH * LAND.y };
  const loops = loopsPerRun(GLIDE_PACE_SECONDS);
  const centre = { pan: { x: 0, y: 0 }, zoom: 1 };
  for (const path of ['pushIn', 'pullOut', 'outAndIn'] as const) {
    const glide = createGlide(path);
    const panAt = (seconds: number) =>
      glideView(centre, glide(seconds / RUN_SECONDS, loops) as never, 1, {
        reach,
        zoomRange: ZOOM,
      }).pan.y;
    // Within one loop, away from its cut: land units a second, the pan falling as it flies up.
    for (const [a, b] of [
      [3, 8],
      [20, 50],
      [61, 119],
    ]) {
      const speed = (panAt(a) - panAt(b)) / (b - a);
      assert.ok(Math.abs(speed - SLOW_SPEED) < 1e-9, `${path} ${a}-${b}: ${speed}`);
    }
    // On the frame it is that times the zoom, which the path moves.
    const zoomAt = (seconds: number) =>
      glideView(centre, glide(seconds / RUN_SECONDS, loops) as never, 1, {
        reach,
        zoomRange: ZOOM,
      }).zoom;
    const frameSpeed = (seconds: number) => {
      const origin = (t: number) =>
        viewOrigin({ pan: { x: 0, y: panAt(t) }, zoom: zoomAt(seconds) }, FRAME_SIZES.square).y;
      return (origin(seconds + 1e-3) - origin(seconds)) / 1e-3;
    };
    assert.ok(Math.abs(frameSpeed(30) - SLOW_SPEED * zoomAt(30)) < 1e-3);
  }
  assert.equal(SLOW_SPEED, 72);
});

test('pace is slow by default, seamless and slow seamless still choices', () => {
  assert.equal(DEFAULT_PACE, 'slow');
  assert.deepEqual(TRAILER_PACES, ['slow', 'seamless', 'slow seamless']);
});

test('slow: the dip is rise, hold with the cut inside it, clear, done by the end of the loop', () => {
  assert.deepEqual([DIP_RISE, DIP_HOLD, DIP_CLEAR], [1, 0.25, 1]);
  assert.equal(DIP_START + DIP_RISE + DIP_HOLD + DIP_CLEAR, TRAILER_SECONDS);
  assert.ok(DIP_START > 0);
  // Strictly inside the hold, away from both its ends.
  assert.ok(DIP_CUT > DIP_START + DIP_RISE && DIP_CUT < DIP_START + DIP_RISE + DIP_HOLD);
  assert.equal(dipAt(DIP_CUT - 1e-9), 1);
  assert.equal(dipAt(DIP_CUT + 1e-9), 1);
});

test('slow: the dip is 0 outside its window, 1 through the hold, eased and continuous', () => {
  for (let s = 0; s <= DIP_START; s += 0.01) assert.equal(dipAt(s), 0);
  assert.equal(dipAt(DIP_START), 0);
  assert.equal(dipAt(TRAILER_SECONDS), 0);
  assert.equal(dipAt(0), 0);
  const full = DIP_START + DIP_RISE;
  for (let s = full; s <= full + DIP_HOLD; s += 0.01) assert.equal(dipAt(s), 1);
  let last = 0;
  for (let i = 1; i <= 100000; i++) {
    const s = DIP_START + (i / 100000) * (TRAILER_SECONDS - DIP_START);
    const d = dipAt(s);
    assert.ok(d >= 0 && d <= 1);
    assert.ok(Math.abs(d - last) < 1e-4, `step at ${s}`);
    // Up through the rise, down through the clear.
    if (s <= full) assert.ok(d >= last, `rise at ${s}`);
    if (s >= full + DIP_HOLD) assert.ok(d <= last, `clear at ${s}`);
    last = d;
  }
  // Eased: flat at all four corners, half way at half the time.
  assert.ok(dipAt(DIP_START + 0.001) < 1e-5);
  assert.ok(1 - dipAt(full - 0.001) < 1e-5);
  assert.ok(1 - dipAt(full + DIP_HOLD + 0.001) < 1e-5);
  assert.ok(dipAt(TRAILER_SECONDS - 0.001) < 1e-5);
  assert.equal(dipAt(DIP_START + DIP_RISE / 2), 0.5);
  assert.equal(dipAt(TRAILER_SECONDS - DIP_CLEAR / 2), 0.5);
});

test('slow: one picture a frame; the dissolve and its second picture are gone', () => {
  for (let s = 0; s < 10; s += 0.01) {
    const frame = slowFrame(s / TRAILER_SECONDS);
    assert.deepEqual(Object.keys(frame).sort(), ['at', 'dip']);
    assert.equal(typeof frame.at, 'number');
  }
  for (const gone of ['slowPictures', 'dissolveWeight', 'DISSOLVE_SECONDS']) {
    assert.ok(!(gone in trailerModule), gone);
  }
  const source = readFileSync(
    new URL('../src/sketches/punjab-fields/fields.ts', import.meta.url),
    'utf8',
  );
  for (const gone of [/OffscreenCanvas/, /transferToImageBitmap/, /dissolve/i, /target\?:/]) {
    assert.doesNotMatch(source, gone);
  }
  // The slow frame draws the scene once.
  const slow = source.slice(source.indexOf('const drawSlow = '));
  const body = slow.slice(0, slow.indexOf('\n  };\n'));
  assert.equal(body.match(/scene\.draw\(/g)?.length, 1);
});

test('slow: the frame at 10 s is the frame at 0 s, view, clock and dip', () => {
  const view = { pan: { x: 120, y: -340 }, zoom: 0.7 };
  const at = (seconds: number) => {
    const frame = slowFrame(trailerTurn(seconds / RUN_SECONDS, RUN_SECONDS));
    return { ...frame, view: slowView(view, frame.at), clock: slowClock(frame.at) };
  };
  assert.deepEqual(at(10), at(0));
  assert.deepEqual(at(20), at(0));
  assert.deepEqual(at(0), {
    at: 0,
    dip: 0,
    view: slowView(view, 0),
    clock: TRAILER_SECONDS - DIP_CUT,
  });
});

test('slow: the flight keeps its speed on both sides of the cut, and lands on frame 0', () => {
  const view = { pan: { x: 0, y: 0 }, zoom: 1 };
  for (const fps of [30, 60]) {
    const pan = (seconds: number) => slowView(view, slowFrame(seconds / TRAILER_SECONDS).at).pan.y;
    // A whole loop and the first second of the next, frame to frame.
    for (let i = 1; i <= 11 * fps; i++) {
      const [a, b] = [(i - 1) / fps, i / fps];
      const step = (pan(a) - pan(b)) * fps;
      const cut = a % 10 < DIP_CUT && b % 10 >= DIP_CUT;
      if (cut) {
        // Back a loop's flight, under the full mist: the only jump.
        assert.ok(Math.abs(step - SLOW_SPEED + SLOW_SPEED * TRAILER_SECONDS * fps) < 1e-4);
        assert.equal(slowFrame(a / TRAILER_SECONDS).dip, 1);
        assert.equal(slowFrame(b / TRAILER_SECONDS).dip, 1);
      } else assert.ok(Math.abs(step - SLOW_SPEED) < 1e-4, `${fps} fps at ${b}: ${step}`);
    }
  }
});

test("slow: the flight's clock never goes below 0, and the tractors' run never wraps", () => {
  for (let s = 0; s < 10; s += 0.01) {
    const { at } = slowFrame(s / TRAILER_SECONDS);
    assert.ok(slowClock(at) >= 0);
    assert.ok(slowClock(at) <= TRAILER_SECONDS);
  }
  const playhead = (at: number) => slowClock(at) / RUN_SECONDS;
  assert.ok(playhead(DIP_CUT - TRAILER_SECONDS) === 0 && playhead(DIP_CUT) < 1);
});

test('slow: the land built ahead is what shows next, the lead-in once the cut is near', () => {
  assert.equal(slowAhead(2, 4), 6);
  assert.equal(slowAhead(6, 4), 0);
  assert.equal(slowAhead(-0.5, 4), 3.5);
});

test('slow: a take is 10 × fps frames; its first frame is clear land, the frame after its last frame 0', () => {
  for (const fps of EXPORT_FPS) {
    const times = takeFrameTimes(TRAILER_SECONDS, fps);
    assert.equal(times.length, TRAILER_SECONDS * fps);
    assert.deepEqual(slowFrame(trailerTurn(runPlayheadAt(times[0]), RUN_SECONDS)), {
      at: 0,
      dip: 0,
    });
    const next = (times[times.length - 1] + 1000 / fps) / 1000;
    const turn = trailerTurn(runPlayheadAt(next * 1000), RUN_SECONDS);
    assert.deepEqual(slowFrame(turn), { at: 0, dip: 0 });
    // Its last frame is one frame before frame 0, the mist all but cleared.
    const last = slowFrame(trailerTurn(runPlayheadAt(times[times.length - 1]), RUN_SECONDS));
    assert.ok(Math.abs(last.at + 1 / fps) < 1e-6);
    assert.ok(last.dip < 0.01);
  }
});

// The mist's dip (`mist.ts`).

const dipFrame = { width: 360, height: 240, cell: 1, origin: { x: 180, y: 120 }, scale: 1 };
const same = (a: MistField, b: MistField) =>
  a.count === b.count &&
  a.lit.every((v, i) => v === b.lit[i]) &&
  a.thin.every((v, i) => v === b.thin[i]);

test('mist: a dip of 0 is the mist exactly as without one', () => {
  const mist = createMist('dip');
  for (const amount of [0.15, 0.5, 1]) {
    const level = mist.levelFor(amount);
    const plain = mistCells(mist, level, 0.3, dipFrame);
    assert.ok(plain.count > 0);
    assert.ok(same(mistCells(mist, level, 0.3, dipFrame, 0), plain));
    assert.equal(plain.solid, 0);
    assert.ok(plain.lit.every((v) => v <= 1));
  }
  assert.equal(mistCells(mist, Infinity, 0.3, dipFrame, 0).count, 0);
});

test('mist: the dip only adds, and at 1 every square is lit, solid, over the tall things too', () => {
  const mist = createMist('dip');
  const cells = dipFrame.width * dipFrame.height;
  for (const level of [Infinity, mist.levelFor(0.15), mist.levelFor(0.7)]) {
    let last = mistCells(mist, level, 0.3, dipFrame, 0);
    for (let i = 1; i <= 40; i++) {
      const next = mistCells(mist, level, 0.3, dipFrame, i / 40);
      // Every square lit stays lit, and a solid one stays solid: patches only spread and fill.
      for (let k = 0; k < cells; k++) {
        assert.ok(next.lit[k] >= last.lit[k], `lit ${level} ${i} ${k}`);
        assert.ok(next.thin[k] >= last.thin[k], `thin ${level} ${i} ${k}`);
      }
      assert.ok(next.count >= last.count);
      last = next;
    }
    assert.equal(last.count, cells);
    assert.equal(last.solid, cells);
    assert.ok(last.lit.every((v) => v === 2) && last.thin.every((v) => v === 2));
    // Half way, the clear land is filling in through the dither: not none, not all.
    const half = mistCells(mist, level, 0.3, dipFrame, 0.5);
    assert.ok(half.count > 0.2 * cells && half.count < cells, `${level}: ${half.count}`);
  }
});

test('mist: a full dip covers the tractors too; outside one they stay clear', () => {
  const mist = createMist('dip');
  const clear = [{ x: 40, y: 30, w: 50, h: 40 }];
  const inside = (k: number) => {
    const [col, row] = [k % dipFrame.width, Math.floor(k / dipFrame.width)];
    return col >= 40 && col < 90 && row >= 30 && row < 70;
  };
  const level = mist.levelFor(0.7);
  const plain = splitMist(mistCells(mist, level, 0.3, dipFrame), 1, clear);
  assert.ok(plain.high.lit.every((v, k) => !inside(k) || v === 0));
  assert.ok(same0(plain, splitMist(mistCells(mist, level, 0.3, dipFrame, 0), 1, clear, 0)));
  const full = splitMist(mistCells(mist, level, 0.3, dipFrame, 1), 1, clear, 1);
  assert.equal(full.high.count, dipFrame.width * dipFrame.height);
  assert.equal(full.low.count, 0);
});

function same0(a: ReturnType<typeof splitMist>, b: ReturnType<typeof splitMist>): boolean {
  return (
    a.low.count === b.low.count &&
    a.high.count === b.high.count &&
    a.low.lit.every((v, i) => v === b.low.lit[i]) &&
    a.high.lit.every((v, i) => v === b.high.lit[i])
  );
}

console.log('slow seamless');

const tightLattice = createTiltedLattice({
  width: LAND_SIDE,
  height: LAND_SIDE,
  cell: CELL,
  tilt: latticeTilt(TIGHT_LATTICE),
});
const tightLandOf = (seed: string) =>
  createTrailerLand({
    seed,
    cols: tightLattice.cols,
    bandRows: 1,
    cell: CELL,
    lattice: TIGHT_LATTICE,
    plantingDensity: 0.06,
  });
const TIGHT_PERIOD = periodUnits(1, CELL, TIGHT_LATTICE);
const SQUARE = FRAME_SIZES.square;

test('seamless keeps its lattice: the same step, tilt, period and land as before', () => {
  assert.deepEqual(SEAMLESS_LATTICE, { step: TRAILER_STEP, hypot: TRAILER_HYPOT });
  assert.equal(latticeTilt(SEAMLESS_LATTICE), TRAILER_TILT);
  for (const rows of [1, 2, 3]) {
    assert.equal(periodUnits(rows, CELL, SEAMLESS_LATTICE), periodUnits(rows, CELL));
    for (const zoom of ZOOMS) {
      assert.equal(bandRowsFor(1920, zoom, CELL, SEAMLESS_LATTICE), bandRowsFor(1920, zoom, CELL));
    }
    const plain = landOf('punjab', rows);
    const named = createTrailerLand({
      seed: 'punjab',
      cols: lattice.cols,
      bandRows: rows,
      cell: CELL,
      lattice: SEAMLESS_LATTICE,
      plantingDensity: 0.06,
    });
    assert.deepEqual(named.period, plain.period);
    assert.deepEqual(named.tileAt(1, 1), plain.tileAt(1, 1));
  }
});

test('the tight step is a Pythagorean triple near 35°, 740 units a period: 74 units a second', () => {
  const { step, hypot } = TIGHT_LATTICE;
  assert.deepEqual(step, { x: 104, y: 153 });
  assert.equal(step.x * step.x + step.y * step.y, hypot * hypot);
  const degrees = (latticeTilt(TIGHT_LATTICE) * 180) / Math.PI;
  assert.ok(Math.abs(degrees - 34.21) < 0.01, `${degrees}`);
  assert.ok(Math.abs(degrees - 35) < 1);
  assert.equal(TIGHT_PERIOD, 740);
  const speed = TIGHT_PERIOD / TRAILER_SECONDS;
  assert.equal(speed, 74);
  assert.ok(speed >= 65 && speed <= 80);
  assert.ok(Math.abs(speed - SLOW_SPEED) <= 2);
  // Rows meet at T-junctions: the shift is well away from a whole tile.
  const stepX = tightLattice.cols + ROAD_WIDTH;
  assert.ok(step.x > 40 && step.x < stepX - 40, `${step.x} of ${stepX}`);
});

test('the tight period points straight down the screen, a whole number of units long', () => {
  const { period } = tightLandOf('punjab');
  assert.deepEqual(period, TIGHT_LATTICE.step);
  const [x0, y0] = tightLattice.toWorld(0, 0);
  const [x1, y1] = tightLattice.toWorld(period.x, period.y);
  assert.ok(Math.abs(x1 - x0) < 1e-9, `drift across ${x1 - x0}`);
  assert.ok(Math.abs(y1 - y0 - TIGHT_PERIOD) < 1e-9);
});

test('at the tight zoom the square never shows a field twice: one row a period', () => {
  assert.equal(TIGHT_ZOOM, 2);
  assert.equal(bandRowsFor(SQUARE.y, TIGHT_ZOOM, CELL, TIGHT_LATTICE), 1);
  assert.ok(SQUARE.y / TIGHT_ZOOM + REPEAT_MARGIN <= TIGHT_PERIOD);
  // The lowest zoom that still would: 1080 / (740 - 160) = 1.862.
  const lowest = SQUARE.y / (TIGHT_PERIOD - REPEAT_MARGIN);
  assert.ok(Math.abs(lowest - 1.862) < 1e-3, `${lowest}`);
  assert.ok(TIGHT_ZOOM >= lowest);
  // The reel, a taller frame, would not: it is not offered there.
  assert.ok(FRAME_SIZES.reel.y / TIGHT_ZOOM + REPEAT_MARGIN > TIGHT_PERIOD);
});

test('the tight land one period on is the same land; its plots, ways and plants are the usual kind', () => {
  const palette = fieldsPalette();
  for (const seed of SEEDS) {
    const land = tightLandOf(seed);
    for (const row of [-1, 0, 1]) {
      for (const column of [-1, 0, 1, 2]) {
        const a = land.tileAt(column, row);
        const b = land.tileAt(column, row + 1);
        assert.equal(b.x - a.x, TIGHT_LATTICE.step.x);
        assert.equal(b.y - a.y, TIGHT_LATTICE.step.y);
        assert.equal(a.seed, b.seed);
        assert.deepEqual(a.layout, b.layout);
        const specs = (tile: typeof a) =>
          plotPatches(tile, tightLattice.toWorld, palette).map((patch) => patch.wanted.spec);
        assert.deepEqual(specs(a), specs(b));
      }
    }
    const tile = land.tileAt(0, 0);
    assert.equal(tile.layout.rows, TIGHT_LATTICE.step.y - ROAD_WIDTH);
    assert.ok(tile.layout.plots.length >= 25, `${tile.layout.plots.length} plots`);
    assert.ok(tile.layout.plots.some(({ kind }) => kind === 'crop'));
    assert.ok(tile.layout.ways.some(({ kind }) => kind === 'laneway'));
    // Columns differ: nothing repeats across the flight.
    assert.notEqual(land.tileAt(1, 0).seed, tile.seed);
  }
  // Big enough plots for a tractor (both sides 24 cells or more) on most tiles.
  const land = tightLandOf('punjab');
  const roomy = [-2, -1, 0, 1, 2].filter((column) =>
    land
      .tileAt(column, 0)
      .layout.plots.some(({ w, h, kind }) => kind === 'crop' && w >= 24 && h >= 24),
  );
  assert.ok(roomy.length >= 3, `${roomy.length} of 5`);
});

test('tight: one loop on the camera is exactly one period on, at zoom 2 whatever the slider', () => {
  for (const pixelRatio of [1, 2]) {
    for (const pan of [
      { x: 0, y: 0 },
      { x: 123.4, y: -987.65 },
    ]) {
      const view = { pan, zoom: TIGHT_ZOOM };
      for (const turn of [0, 0.25, 1, 5]) {
        const a = trailerFlight(view, SQUARE, turn, TIGHT_PERIOD, pixelRatio);
        const b = trailerFlight(view, SQUARE, turn + 1, TIGHT_PERIOD, pixelRatio);
        assert.equal(a.zoom, TIGHT_ZOOM);
        assert.equal(a.step, TIGHT_PERIOD * TIGHT_ZOOM);
        assert.equal(b.origin.x, a.origin.x);
        assert.equal(b.origin.y, a.origin.y + a.step);
        assert.ok(Number.isInteger(a.origin.y * pixelRatio));
      }
      // The frame at 10 s draws the band's copies one period lower: the frame at 0 s.
      const start = trailerFlight(view, SQUARE, 0, TIGHT_PERIOD, pixelRatio);
      const end = trailerFlight(view, SQUARE, 1, TIGHT_PERIOD, pixelRatio);
      const band = TIGHT_LATTICE.step.y;
      const at0 = bandCopies(-300, 300, band, 20).map((k) => start.origin.y + k * start.step);
      const at10 = bandCopies(-300 - band, 300 - band, band, 20).map(
        (k) => end.origin.y + k * end.step,
      );
      assert.deepEqual(at10, at0);
    }
  }
  // 74 land units a second: 148 on the frame.
  const view = { pan: { x: 0, y: 0 }, zoom: TIGHT_ZOOM };
  const ys = [0, 0.25, 0.5].map((t) => trailerFlight(view, SQUARE, t, TIGHT_PERIOD, 2).origin.y);
  ys.slice(1).forEach((y, i) => assert.ok(Math.abs(y - ys[i] - 2.5 * 74 * TIGHT_ZOOM) <= 0.5));
});

test('tight: a take is 10 × fps frames, and the frame after the last is frame 0', () => {
  for (const fps of [...EXPORT_FPS, 24, 30]) {
    const times = takeFrameTimes(TRAILER_SECONDS, fps);
    assert.equal(times.length, TRAILER_SECONDS * fps);
    assert.equal(takeFrameCount(TRAILER_SECONDS, fps), TRAILER_SECONDS * fps);
    const next = times[times.length - 1] + 1000 / fps;
    const turn = trailerTurn(runPlayheadAt(next), RUN_SECONDS);
    assert.ok(Math.abs(turn - 1) < 1e-9);
  }
});

test('paces by format: slow seamless in the square only, the reel falls back to slow', () => {
  assert.deepEqual(pacesFor('square'), ['slow', 'seamless', 'slow seamless']);
  assert.deepEqual(pacesFor('reel'), ['slow', 'seamless']);
  assert.equal(paceIn('slow seamless', 'square'), 'slow seamless');
  assert.equal(paceIn('slow seamless', 'reel'), 'slow');
  for (const pace of ['slow', 'seamless'] as const) {
    for (const format of FORMATS) assert.equal(paceIn(pace, format), pace);
  }
  assert.equal(repeatFlight('slow'), undefined);
  assert.deepEqual(repeatFlight('seamless'), { lattice: SEAMLESS_LATTICE });
  assert.deepEqual(repeatFlight('slow seamless'), { lattice: TIGHT_LATTICE, zoom: TIGHT_ZOOM });
});

test('fields.ts flies slow seamless at its own zoom and falls back to slow in the reel', () => {
  const source = readFileSync(
    new URL('../src/sketches/punjab-fields/fields.ts', import.meta.url),
    'utf8',
  );
  assert.match(source, /repeatFlight\(paceIn\(trailer\.pace, shape\.format\)\)/);
  assert.match(source, /zoom: repeat\.zoom \?\? view\.zoom/);
  assert.match(source, /trailer\.pace = paceIn\(trailer\.pace, shape\.format\)/);
});

console.log(`\n${passed} tests passed`);
