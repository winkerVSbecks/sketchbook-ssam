/**
 * Node smoke test for the stepwells (`src/sketches/stepwell`): the geometry both share, the triangles
 * of the volumetric one and the drawing of the pixel one.
 * Run: `npx tsx scripts/stepwell-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';
import Random from 'canvas-sketch-util/random';

import { cuspPalette } from '../src/colors/cusphanger';
import { createTarget } from '../src/pixel-engine';
import { automaton, next } from '../src/sketches/stepwell/automaton';
import { meshOf, STRIDE } from '../src/sketches/stepwell/mesh';
import {
  chandBaori,
  climb,
  clip,
  edgeOf,
  flights,
  halfOf,
  isTop,
  lastOf,
  SIDES,
} from '../src/sketches/stepwell/well';
import { createWell, drawWell, rimOf, wellColors } from '../src/sketches/stepwell/well-iso';
import type { WellConfig } from '../src/sketches/stepwell/well-iso';

const shape = { ...chandBaori, tiers: 5 };

const half = halfOf(shape);
for (let tier = 0; tier < shape.tiers; tier++) {
  assert.ok(lastOf(shape, tier) >= 1, `tier ${tier} has no flight`);
  for (let j = -lastOf(shape, tier); j <= lastOf(shape, tier); j++) {
    // a top is level with the terrace above, and a V is one step over the terrace below
    const height = climb(shape, '-x', tier, j * half);
    assert.ok(Math.abs(height - (isTop(tier, j) ? shape.rise : shape.rise / shape.steps)) < 1e-9);
    // tiers are staggered: every V stands over a top
    assert.notEqual(isTop(tier, j), isTop(tier + 1, j));
  }
}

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

// rule 32 is on under 101 and nowhere else
const cells = [0, 1, 2, 3, 4, 5, 6, 7];
assert.deepEqual(
  cells.filter((n) => next(32, (n & 4) > 0, (n & 2) > 0, (n & 1) > 0)),
  [5],
);
// without a flaw it lays the stairs of Chand Baori
const woven = automaton(shape, { rule: 32, start: 'flawed', density: 0 }, Random.value);
const turned = isTop(0, 0) !== woven('-x', 0, 0);
for (const side of SIDES) {
  for (let tier = 0; tier < shape.tiers; tier++) {
    for (let j = -lastOf(shape, tier); j <= lastOf(shape, tier); j++) {
      assert.equal(woven(side, tier, j), isTop(tier, j) !== turned);
    }
  }
}
// whatever the rule, every tier has a flight, and two walls agree about the corner they share
for (const rule of [0, 30, 32, 90, 110, 255]) {
  Random.setSeed('4');
  const tops = automaton(shape, { rule, start: 'random', density: 0.5 }, Random.value);
  for (let tier = 0; tier < shape.tiers; tier++) {
    const last = lastOf(shape, tier);
    const row = SIDES.flatMap((side) =>
      Array.from({ length: last * 2 + 1 }, (_, i) => tops(side, tier, i - last)),
    );
    assert.ok(new Set(row).size === 2, `rule ${rule}: no way down tier ${tier}`);
    assert.equal(tops('-x', tier, -last), tops('-y', tier, -last));
    assert.equal(tops('+x', tier, last), tops('+y', tier, last));
  }
}

const cube = { min: [0, 0, 0], max: [1, 1, 1] } as Parameters<typeof clip>[1];
assert.equal(clip([cube], { min: [2, 0, 0], max: [3, 1, 1] }).length, 0);
assert.equal(meshOf([cube], []).length, 36 * STRIDE);

const SIZE = 200;
const base: WellConfig = {
  sun: -58,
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
