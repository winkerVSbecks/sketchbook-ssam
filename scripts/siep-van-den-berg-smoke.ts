/**
 * Smoke suite for the system behind siep-van-den-berg/colour-by-colour: no. 250 comes back from
 * its measured blocks, and new compositions keep the rules read off the painting.
 */
import assert from 'node:assert/strict';
import {
  LAYERS,
  NO_250,
  RULES,
  balance,
  compose,
  judge,
  paint,
} from '../src/sketches/siep-van-den-berg/system.ts';

const near = (a: number, b: number, by: number) => assert.ok(Math.abs(a - b) <= by, `${a} vs ${b}`);

// The painting: colours read off the photo at a point in each kind of piece.
{
  const { xs, ys, cells } = paint(NO_250);
  const at = (px: number, py: number) => {
    const i = xs.findIndex((x) => x * 1599 > px) - 1;
    const j = ys.findIndex((y) => y * 1599 > py) - 1;
    return cells[j][i];
  };
  const seen: [number, number, string][] = [
    [100, 200, 'red'],
    [780, 60, 'yellow'],
    [800, 600, 'yellow'],
    [265, 1100, 'yellow'],
    [450, 780, 'red'],
    [1120, 1200, 'red'],
    [1150, 500, 'blue'],
    [900, 600, 'slate'],
    [690, 500, 'black'],
    [200, 700, 'white'], // black on blue
    [1020, 700, 'white'], // slate on blue
    [640, 1000, 'white'], // black on black
    [550, 300, 'grey'], // black on slate
    [880, 1050, 'grey'],
  ];
  for (const [x, y, colour] of seen) assert.equal(at(x, y), colour, `at ${x}, ${y}`);
  const { bare, balance: layers } = judge(NO_250, RULES);
  assert.equal(bare, 0);
  for (const layer of LAYERS) assert.ok(layers[layer].off <= RULES.maxOff, layer);
}

// Where two blocks of a colour cross, the crossing counts once.
{
  const cross = balance([
    { layer: 'black', x0: 0.2, x1: 0.8, y0: 0.3, y1: 0.5 },
    { layer: 'black', x0: 0.4, x1: 0.6, y0: 0.1, y1: 0.7 },
  ]);
  near(cross.area * (1326 / 1599), 0.12 + 0.12 - 0.04, 1e-9);
  near(cross.dx, 0, 1e-9);
}

// New ones: each colour balances as laid and still does once settled, and no rule is left broken.
for (const seed of [1, 2, 4]) {
  const { laid, blocks, report } = compose(seed);
  assert.equal(blocks.length, NO_250.length);
  near(report.faults, 0, 0.003);
  assert.ok(judge(laid, RULES).faults > 1, 'laying alone does not finish the picture');
  for (const layer of LAYERS) {
    const { off } = balance(laid.filter((b) => b.layer === layer));
    assert.ok(off <= RULES.maxOff + 0.001, `${layer} as laid, seed ${seed}`);
    assert.ok(report.balance[layer].off <= RULES.maxOff + 0.001, `${layer} settled, seed ${seed}`);
  }
  if (seed === 4) assert.deepEqual(compose(seed), { laid, blocks, report });
}

console.log('siep-van-den-berg: pass');
