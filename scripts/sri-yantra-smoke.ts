/**
 * The Sri Yantra solver: every start has to close all its crossings and come out
 * with the 43 triangles, ring by ring, and different starts with different yantras.
 *
 * Run: npx tsx scripts/sri-yantra-smoke.ts
 */
import assert from 'node:assert/strict';
import {
  JOINTS,
  calibrate,
  edges,
  findCells,
  gaps,
  isTriangle,
  isTrue,
  loosen,
  readJoint,
  recipe,
  worstError,
  type Part,
} from '../src/sketches/sri-yantra/solver';

const settle = (start: Part[]) => {
  const steps = calibrate(start, 0.01);
  return steps[steps.length - 1].parts;
};

// a small fixed generator, so a failure can be repeated
let state = 7;
const uniform = () => (state = (state * 48271) % 2147483647) / 2147483647;
const normal = () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());

// the 48-part recipe misses on its own, and calibration fixes it
assert.ok(worstError(recipe()) > 0.02, 'the recipe should miss');
const solved = settle(recipe());
assert.ok(isTrue(solved), 'the calibrated recipe should be true');

const rings = new Map<number, number>();
for (const { cover } of findCells(solved).filter((c) => isTriangle(c.cover))) {
  const count = cover.toString(2).replaceAll('0', '').length;
  rings.set(count, (rings.get(count) ?? 0) + 1);
}
assert.deepEqual(
  [1, 3, 5, 7, 9].map((n) => rings.get(n)),
  [14, 10, 10, 8, 1],
);

const all = solved.map(edges);
for (const joint of JOINTS) assert.ok(readJoint(all, joint).miss < 1e-9, 'a joint is open');
// no closed gap may cover anything, whichever way rounding turns it
for (const gap of gaps(all)) {
  for (let i = 0; i < 400; i++) {
    const [x, y] = [uniform() * 2 - 1, uniform() * 2 - 1];
    assert.ok(!gap.every(([a, b, c]) => a * x + b * y + c > 0), 'a closed gap has area');
  }
}

const yantras = Array.from({ length: 12 }, () => settle(loosen(0.06, normal)));
for (const y of yantras) assert.ok(worstError(y) < 1e-9, 'a start did not close');
assert.ok(yantras.filter((y) => isTrue(y)).length >= 6, 'too few starts settle into a yantra');
const heights = yantras.map((y) => y[4].base);
assert.ok(Math.max(...heights) - Math.min(...heights) > 0.02, 'every start gave the same yantra');

console.log('sri-yantra smoke: ok');
