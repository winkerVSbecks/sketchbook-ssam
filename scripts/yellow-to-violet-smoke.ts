import assert from 'node:assert/strict';
import {
  CELLS,
  closedLoop,
  inkAt,
  stretch,
  turnOrder,
} from '../src/sketches/nalee-one-line/yellow-to-violet-system';

for (let seed = 1; seed <= 200; seed++) {
  const loop = closedLoop(seed);
  assert.equal(new Set(loop.map(String)).size, CELLS, `seed ${seed} covers every square once`);
  loop.forEach(([x, y], i) => {
    const [nx, ny] = loop[(i + 1) % CELLS];
    assert.equal(Math.abs(x - nx) + Math.abs(y - ny), 1, `seed ${seed} is one closed line`);
  });
}

for (const lines of [4, 8, 16]) {
  const order = turnOrder(lines);
  assert.equal(new Set(order).size, lines);
  const step = stretch(lines);
  assert.ok(Number.isInteger(step));
  const inks = (s: number) => order.map((rank) => inkAt(s * step, rank, lines));
  const count = (s: number, ink: string) => inks(s).filter((i) => i === ink).length;

  for (let s = 0; s < 3 * lines; s++) {
    const here = inks(s);
    const next = inks(s + 1);
    assert.equal(here.filter((ink, i) => ink !== next[i]).length, 1, 'one line changes at a time');
    assert.ok(new Set(here).size <= 2, 'never more than two colours');
  }
  assert.equal(count(0, 'yellow'), lines);
  assert.equal(count(lines, 'blue'), lines);
  assert.equal(count(2 * lines, 'red'), lines);
  // Opposite the yellow: as many blue lines as red, taking turns.
  const violet = inks(1.5 * lines);
  violet.forEach((ink, i) => assert.equal(ink, violet[i % 2]));
  assert.deepEqual([...new Set(violet)].sort(), ['blue', 'red']);
}

console.log('203 passed');
