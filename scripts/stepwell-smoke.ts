/**
 * Node smoke test for the stepwells (`src/sketches/stepwell`): the geometry both share, the triangles
 * of the volumetric one and the drawing of the pixel one.
 * Run: `npx tsx scripts/stepwell-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';
import Random from 'canvas-sketch-util/random';

import { cuspPalette } from '../src/colors/cusphanger';
import { createTarget } from '../src/pixel-engine';
import { meshOf, STRIDE } from '../src/sketches/stepwell/mesh';
import {
  chandBaori,
  climb,
  clip,
  edgeOf,
  flights,
  reachOf,
  SIDES,
  unitOf,
} from '../src/sketches/stepwell/well';
import { createWell, drawWell, rimOf, wellColors } from '../src/sketches/stepwell/well-iso';
import type { WellConfig } from '../src/sketches/stepwell/well-iso';

const shape = { ...chandBaori, tiers: 5 };

// a landing is level with the next terrace, and the foot of a flight with its own
assert.equal(climb(shape, 0), shape.rise);
assert.equal(climb(shape, unitOf(shape)), shape.rise);
assert.equal(climb(shape, unitOf(shape) / 2), 0);

for (const side of SIDES) {
  const boxes = flights(shape, side);
  assert.ok(boxes.length > 0);
  const out = side[1] === 'x' ? 0 : 1;
  for (const { min, max } of boxes) {
    assert.ok(min.every((v, i) => v < max[i]));
    // flights stand behind the edge of the lowest terrace and never past the rim
    const [near, far] = [min[out], max[out]].map(Math.abs).sort((a, b) => a - b);
    assert.ok(near >= shape.pool && far <= edgeOf(shape, shape.tiers) + 1e-9);
  }
}
for (let tier = 0; tier < shape.tiers; tier++) {
  assert.ok(reachOf(shape, tier) <= edgeOf(shape, tier) + shape.ledge, `tier ${tier} runs over`);
}

const cube = { min: [0, 0, 0], max: [1, 1, 1] } as Parameters<typeof clip>[1];
assert.equal(clip([cube], { min: [2, 0, 0], max: [3, 1, 1] }).length, 0);
assert.equal(meshOf([cube], []).length, 36 * STRIDE);

const SIZE = 200;
const base: WellConfig = {
  sun: -88,
  height: 46,
  swing: 20,
  water: -0.3,
  ripple: 1.4,
  spacing: 5,
  weather: 0.5,
};

function render(seed: string, playheads: number[], overrides: Partial<WellConfig> = {}) {
  Random.setSeed(seed);
  const colors = wellColors(cuspPalette({ count: 4 }), 'display-p3');
  const scale = (SIZE * 0.86) / ((rimOf(shape) + shape.pool) * Math.SQRT2);
  const target = createTarget({ width: SIZE, height: SIZE, scale, originY: SIZE * 0.7 });
  const config = { ...base, ...overrides };
  const well = createWell(target, shape, config, Random.value);
  return playheads.map((playhead) => {
    drawWell(target, well, config, colors, playhead);
    return target.pix.slice();
  });
}

const changed = (a: Uint32Array, b: Uint32Array): number =>
  a.reduce((n, p, i) => n + (p === b[i] ? 0 : 1), 0) / a.length;

for (const seed of ['1', '2', '3']) {
  const [start, middle, end] = render(seed, [0, 0.3, 1]);
  assert.ok(changed(start, middle) > 0.02, `seed ${seed}: nothing moves`);
  assert.ok(changed(start, end) < 0.001, `seed ${seed}: the loop does not close`);
  assert.ok(new Set(start).size > 20, `seed ${seed}: hardly any colours`);
  assert.ok(changed(start, render(seed, [0])[0]) === 0, `seed ${seed}: not repeatable`);
}
const [dry] = render('1', [0]);
const [flooded] = render('1', [0], { water: 3 });
const [empty] = render('1', [0], { spacing: 0 });
assert.ok(changed(dry, flooded) > 0.05, 'the water does not rise');
assert.ok(changed(dry, empty) > 0.002, 'nobody is on the stairs');

console.log('stepwell smoke: ok');
