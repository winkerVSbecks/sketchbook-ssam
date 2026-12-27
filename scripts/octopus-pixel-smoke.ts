/**
 * Node smoke test for the isometric octopus (`src/sketches/tentacle/octopus-iso.ts`).
 * Run: `npx tsx scripts/octopus-pixel-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';
import Random from 'canvas-sketch-util/random';

import { cuspPalette } from '../src/colors/cusphanger';
import { createTarget } from '../src/pixel-engine';
import {
  createOctopus,
  createScratch,
  drawOctopus,
  octopusColors,
  type OctopusConfig,
} from '../src/sketches/tentacle/octopus-iso';

const SIZE = 180;
const base: OctopusConfig = {
  armLength: 10.5,
  curl: 1.25,
  curlTightness: 2.6,
  lift: 1,
  rootWidth: 1.7,
  tipWidth: 0.16,
  wobble: 0.3,
  mantleHeight: 5.4,
  mantleWidth: 2.05,
  slump: 0.45,
  bob: 0.04,
  eyeSize: 0.5,
  cupSize: 0.36,
  cupSpacing: 1.35,
  cupRowGap: 0.5,
  cupStart: 0.1,
  cupEnd: 0.97,
  mottle: 0.36,
  shadow: 1,
};

function render(seed: string, playhead: number, overrides: Partial<OctopusConfig> = {}) {
  Random.setSeed(seed);
  const colors = octopusColors(cuspPalette({ count: 4 }), 'display-p3');
  const octopus = createOctopus(Random.range);
  const target = createTarget({
    width: SIZE,
    height: SIZE,
    scale: SIZE / 15,
    originY: SIZE * 0.67,
  });
  drawOctopus(target, createScratch(target), octopus, { ...base, ...overrides }, colors, playhead);
  const drawn = target.zb.reduce((n, d, i) => n + (d === target.groundZ[i] ? 0 : 1), 0);
  return { pix: target.pix, coverage: drawn / target.pix.length };
}

const changed = (a: Uint32Array, b: Uint32Array): number =>
  a.reduce((n, p, i) => n + (p === b[i] ? 0 : 1), 0) / a.length;

for (const seed of ['1', '2', '3', '4', '5']) {
  const start = render(seed, 0);
  assert.ok(start.coverage > 0.15 && start.coverage < 0.6, `seed ${seed}: octopus fills the frame`);
  assert.ok(changed(start.pix, render(seed, 1).pix) < 0.002, `seed ${seed}: loop closes`);
  assert.ok(changed(start.pix, render(seed, 0.3).pix) > 0.02, `seed ${seed}: it moves`);
  assert.deepEqual(start.pix, render(seed, 0).pix, `seed ${seed}: same seed, same picture`);
}

// the pane's extremes
render('1', 0.5, { cupSize: 0, eyeSize: 0, curl: 0, bob: 0, shadow: 0 });
render('1', 0.5, { cupStart: 1, cupEnd: 0, armLength: 16, curlTightness: 1, tipWidth: 0.05 });

console.log('octopus-pixel smoke: ok');
