import assert from 'node:assert/strict';
import { COLS, ROWS, compose, journey } from '../src/sketches/construction-w/slip-system';

for (let seed = 1; seed <= 20; seed++) {
  const blocks = compose(seed);
  assert.deepEqual(compose(seed), blocks, `seed ${seed} repeats`);

  // The spine is its own twin and stays. Everything else has one, and they step apart.
  const [spine, ...rest] = blocks;
  assert.deepEqual([spine.x, spine.y, spine.sx, spine.sy], [-spine.w / 2, -spine.h / 2, 0, 0]);
  for (let i = 0; i < rest.length; i += 2) {
    const [a, b] = [rest[i], rest[i + 1]];
    assert.deepEqual([b.x, b.y, b.w, b.h], [-a.x - a.w, -a.y - a.h, a.w, a.h], `seed ${seed}`);
    assert.deepEqual([b.sx, b.sy, b.paint, b.pair], [-a.sx, -a.sy, a.paint, a.pair]);
    assert.ok(Math.abs(a.sx) === 1 && Math.abs(a.sy) === 1);
  }

  for (const b of blocks) {
    assert.ok([b.x, b.y, b.w, b.h].every(Number.isInteger), `seed ${seed} starts on the grid`);
    assert.ok(b.x >= -COLS && b.x + b.w <= COLS && b.y >= -ROWS && b.y + b.h <= ROWS);
  }
}
// Short numeric seeds used to repeat in the generator, 1 and 11 among them.
assert.notDeepEqual(compose(1), compose(11));

// Every stop of a journey stacks the same parts in the same order, so each one can be followed.
const stops = journey(18, 4);
assert.deepEqual(stops[0], compose(18));
for (const stop of stops) {
  assert.deepEqual(
    stop.map((b) => [b.part, b.paint, b.pair]),
    stops[0].map((b) => [b.part, b.paint, b.pair]),
  );
}
console.log('construction-w slipped: ok');
