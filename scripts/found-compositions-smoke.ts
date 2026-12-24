/**
 * Node smoke test for `found-compositions/` — detection, colour and naming on
 * synthetic images, no DOM.
 * Run: `npx tsx scripts/found-compositions-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import { flatten, resize, workingCopy } from '../found-compositions/flatten.js';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

type Pixels = { data: Uint8ClampedArray; width: number; height: number };
type Paint = (x: number, y: number) => number[];

/** An image painted by a function of x and y. Alpha defaults to opaque. */
function scene(width: number, height: number, paint: Paint): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

console.log('flatten');

test('the working copy caps the longest side at 1600 and never enlarges', () => {
  assert.equal(workingCopy(scene(3200, 1000, () => [9, 9, 9])).pixels.width, 1600);
  assert.equal(workingCopy(scene(400, 300, () => [9, 9, 9])).pixels.width, 400);
});

test('transparent pixels read as white', () => {
  const clear = scene(8, 8, () => [0, 0, 0, 0]);
  const p = resize(clear, { x: 0, y: 0, w: 8, h: 8 }, 4, 4);
  assert.deepEqual([...p.data.slice(0, 4)], [255, 255, 255, 255]);
});

test('a hard edge survives smoothing in place', () => {
  const f = flatten(scene(64, 64, (x) => (x < 32 ? [200, 30, 20] : [20, 40, 200])));
  for (let y = 0; y < 64; y++) assert.notEqual(f.labels[y * 64 + 31], f.labels[y * 64 + 32]);
});

test('dither reads as one tone', () => {
  const f = flatten(scene(128, 128, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])));
  const inner = new Set<number>();
  for (let y = 16; y < 112; y++) for (let x = 16; x < 112; x++) inner.add(f.labels[y * 128 + x]);
  assert.equal(inner.size, 1);
});

/** A coarse halftone: 5 px dots, dark at the left and light at the right. */
const halftone: Paint = (x, y) => {
  const d = Math.hypot((x % 5) - 2, (y % 5) - 2);
  const v = 255 * Math.min(1, Math.max(0, 1.2 + x / 320 - d * 0.6));
  return [v, v, v];
};
/** Letter-like marks in lines 14 px tall with 10 px between them. */
const paragraph: Paint = (x, y) =>
  y % 24 < 14 && x % 9 < 7 && (x % 9 < 2 || y % 24 < 2 || (y % 24 > 6 && y % 24 < 9))
    ? [0, 0, 0]
    : [255, 255, 255];

test('a coarse halftone is measured as texture, lines of text are not', () => {
  assert.ok(flatten(scene(320, 320, halftone)).texture > 0.8);
  assert.equal(flatten(scene(320, 320, paragraph)).texture, 0);
});

test('soft edges do not use up the colours that pale tints need', () => {
  // two pale tints on white, crossed by blurred strokes in strong colours
  const inks = [
    [0, 0, 0],
    [220, 0, 0],
    [0, 60, 220],
    [0, 140, 0],
    [200, 0, 200],
    [0, 160, 200],
  ];
  const s = scene(480, 160, (x, y) => {
    const ink = Math.max(0, 1 - Math.abs((x % 40) - 20) / 8);
    const tint = y < 80 ? [255, 255, 255] : x < 240 ? [255, 238, 236] : [236, 246, 255];
    const stroke = inks[((x / 40) | 0) % inks.length];
    return tint.map((c, k) => c * (1 - ink) + stroke[k] * ink);
  });
  const f = flatten(s);
  const at = (x: number, y: number) => f.labels[y * 480 + x];
  assert.equal(new Set([at(3, 40), at(3, 120), at(283, 120)]).size, 3);
});

test('flattening is repeatable and uses at most 12 colours', () => {
  const s = scene(200, 120, (x, y) => [x, y * 2, (x * y) % 256]);
  assert.deepEqual(flatten(s).labels, flatten(s).labels);
  assert.ok(flatten(s).palette.length <= 12);
});

console.log(`\n${passed} passed`);
