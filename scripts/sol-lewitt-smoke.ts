/** Checks the plans behind src/sketches/sol-lewitt: npx tsx scripts/sol-lewitt-smoke.ts */
import assert from 'node:assert/strict';
import Random from 'canvas-sketch-util/random';
import {
  COLOURS,
  contour,
  createWall,
  following,
  solution1113,
  steady,
} from '../src/sketches/sol-lewitt/wall';
import type { Band, Dice, Plan, Vec2 } from '../src/sketches/sol-lewitt/wall';

Random.setSeed('1113');
const dice: Dice = {
  range: (min, max) => Random.range(min, max),
  shuffle: (list) => Random.shuffle(list),
};
const size: Vec2 = [2048, 1774];

/** Every band of a plan, which has to run out by itself. */
const all = (plan: Plan, limit = 1000) => {
  const bands: Band[] = [];
  for (let next = plan.next(); !next.done; next = plan.next()) {
    bands.push(next.value);
    assert.ok(bands.length < limit, 'the plan never ends');
  }
  return bands;
};

const faithful = all(solution1113(...size, dice));
assert.equal(faithful.length, 38 + 3 * 24);
for (const band of faithful)
  assert.deepEqual(band.map(({ colour }) => colour).sort(), [...COLOURS].sort());

const drawn: Vec2[] = Array.from({ length: 60 }, (_, i) => [
  400 + i * 20,
  900 + Math.sin(i / 8) * 260,
]);
const hand = steady(drawn, 10);
for (const off of [20, 150, 600])
  for (const [x, y] of contour(hand, off, 10).flat()) {
    const nearest = Math.min(...hand.map((p) => Math.hypot(p[0] - x, p[1] - y)));
    assert.ok(Math.abs(nearest - off) < 6, `${nearest} from the line, not ${off}`);
  }

// A line, a tap and a loop all fill the wall and then stop, even when nearly all of it is holes.
const loop: Vec2[] = Array.from({ length: 50 }, (_, i) => [
  1000 + Math.cos(i / 7) * 300,
  900 + Math.sin(i / 7) * 300,
]);
for (const line of [drawn, [[300, 300]] as Vec2[], loop])
  for (const holes of [0, 0.95]) {
    const bands = all(following({ line, thickness: 50, colours: COLOURS, holes }, size, dice));
    assert.ok(bands.length > 15, `only ${bands.length} bands`);
  }

/** Stands in for a canvas, and counts what is painted on it. */
let strokes = 0;
const context = new Proxy({} as CanvasRenderingContext2D, {
  get: (_, key) => () => {
    if (key === 'stroke') strokes++;
  },
  set: () => true,
});
const wall = createWall(context);
wall.begin(solution1113(...size, dice));
wall.lay(5000);
assert.ok(strokes > 0 && wall.working);
wall.begin();
strokes = 0;
wall.lay(5000);
assert.equal(strokes, 0, 'an abandoned plan went on');

console.log('sol-lewitt: ok');
