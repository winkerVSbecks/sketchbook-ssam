/**
 * Node smoke test for the shared Nalee library (`src/sketches/nalee/`): pure
 * simulation, no canvas.
 * Run: `npx tsx scripts/nalee-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import Random from 'canvas-sketch-util/random';

import { createNaleeSystem, makeDomain } from '../src/sketches/nalee';
import type { Config, DomainToWorld, Walker } from '../src/sketches/nalee';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

type Run = { walkers: Walker[]; tables: number; nextRandom: number };

const toWorld: DomainToWorld = (x, y) => [x * 10, y * 10];

/** Fills a lattice from a fixed seed, counting console tables instead of printing them. */
function run(seed: string, overrides: Partial<Config> = {}): Run {
  const config: Config = {
    resolution: [23, 17],
    size: 10,
    stepSize: 3,
    walkerCount: 6,
    flat: true,
    padding: 0,
    pathStyle: 'solidStyle',
    ...overrides,
  };
  const printTable = console.table;
  let tables = 0;
  console.table = () => {
    tables++;
  };
  try {
    Random.setSeed(seed);
    const system = createNaleeSystem(makeDomain(config.resolution, toWorld), config, toWorld);
    return { walkers: system.walkers, tables, nextRandom: Random.value() };
  } finally {
    console.table = printTable;
  }
}

/**
 * Everything random about a run. `nextRandom` is the generator's next value, so
 * one extra or missing draw changes the fingerprint even if the paths match.
 */
const fingerprint = ({ walkers, nextRandom }: Run) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        walkers.map((w) => [
          w.color,
          w.highlightColor,
          w.lengths,
          w.path.map(({ x, y }) => [x, y]),
        ]),
        nextRandom,
      ]),
    )
    .digest('hex')
    .slice(0, 16);

console.log('defaults');

/** Recorded at 1aafb22, before `quiet` and `walkerType` existed. Never re-record to make a change pass. */
const RECORDED: [seed: string, overrides: Partial<Config>, expected: string][] = [
  ['nalee', { flat: true }, '48aaed903b0562f5'],
  ['nalee', { flat: false }, 'eb0d698dd300bede'],
  ['punjab', { flat: true }, '8a001b9cbd9d708e'],
  ['punjab', { flat: false }, '14848f6a12855dcc'],
  ['nalee', { flat: true, spawnType: 'middle-out' }, '3282f85b19cd2468'],
  ['nalee', { flat: false, spawnType: 'mandala' }, 'e577f3f6f6b412b6'],
];

RECORDED.forEach(([seed, overrides, expected]) => {
  test(`seed ${seed} ${JSON.stringify(overrides)} walks as it did before the options`, () => {
    assert.equal(fingerprint(run(seed, overrides)), expected);
  });
});

test("naming the default, walkerType 'mixed', changes nothing", () => {
  const explicit = fingerprint(run('nalee', { flat: false, walkerType: 'mixed' }));
  assert.equal(explicit, fingerprint(run('nalee', { flat: false })));
});

console.log('quiet');

test('the console table prints once by default and never when quiet', () => {
  assert.equal(run('nalee').tables, 1);
  assert.equal(run('nalee', { quiet: false }).tables, 1);
  assert.equal(run('nalee', { quiet: true }).tables, 0);
});

test('quiet leaves the walk alone', () => {
  assert.equal(fingerprint(run('nalee', { quiet: true })), fingerprint(run('nalee')));
});

console.log('turning walker');

type StepCounts = { turns: number; forcedStraights: number; missedTurns: number };

/**
 * Replays a finished run in the order it was walked, rebuilding which cells were
 * taken at each step, and sorts every step after a walker's first by what it did.
 * Walkers spawned together step in rounds; later ones walk alone, one by one.
 */
function countSteps(walkers: Walker[], [cols, rows]: number[], together: number): StepCounts {
  const taken = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;
  const isOpen = (x: number, y: number) =>
    x >= 0 && x <= cols && y >= 0 && y <= rows && !taken.has(key(x, y));
  const counts: StepCounts = { turns: 0, forcedStraights: 0, missedTurns: 0 };

  const replay = (group: Walker[]) => {
    group.forEach(({ path: [start] }) => taken.add(key(start.x, start.y)));
    const longest = Math.max(...group.map(({ path }) => path.length));
    for (let i = 1; i < longest; i++) {
      group.forEach(({ path }) => {
        if (i >= path.length) return;
        const [from, to] = [path[i - 1], path[i]];
        assert.equal(Math.abs(to.x - from.x) + Math.abs(to.y - from.y), 1, 'one cell per step');
        assert.ok(isOpen(to.x, to.y), 'steps onto an open cell');
        if (i >= 2) {
          const wasHorizontal = path[i - 2].y === from.y;
          const isHorizontal = from.y === to.y;
          const couldTurn = wasHorizontal
            ? isOpen(from.x, from.y + 1) || isOpen(from.x, from.y - 1)
            : isOpen(from.x + 1, from.y) || isOpen(from.x - 1, from.y);
          if (wasHorizontal !== isHorizontal) counts.turns++;
          else if (couldTurn) counts.missedTurns++;
          else counts.forcedStraights++;
        }
        taken.add(key(to.x, to.y));
      });
    }
  };

  replay(walkers.slice(0, together));
  walkers.slice(together).forEach((walker) => replay([walker]));
  assert.equal(taken.size, (cols + 1) * (rows + 1), 'the lattice is filled');
  return counts;
}

const RESOLUTION = [23, 17];
/** `createNaleeSystem` spawns `walkerCount` twice before the first step. */
const TOGETHER = 12;

test('turns whenever a turn is open, and goes straight only when none is', () => {
  let forced = 0;
  ['nalee', 'punjab', 'a', 'b', 'c'].forEach((seed) => {
    [true, false].forEach((flat) => {
      const { walkers } = run(seed, { walkerType: 'turning', flat });
      const counts = countSteps(walkers, RESOLUTION, TOGETHER);
      assert.equal(counts.missedTurns, 0, `seed ${seed} missed a turn`);
      assert.ok(counts.turns > 0);
      forced += counts.forcedStraights;
    });
  });
  assert.ok(forced > 0, 'the straight-on fallback was exercised');
});

test('the check can fail: mixed walkers do miss turns', () => {
  const { walkers } = run('nalee', { flat: false });
  assert.ok(countSteps(walkers, RESOLUTION, TOGETHER).missedTurns > 0);
});

test('flat has no effect on it, and a seed repeats', () => {
  const flat = fingerprint(run('nalee', { walkerType: 'turning', flat: true }));
  assert.equal(fingerprint(run('nalee', { walkerType: 'turning', flat: false })), flat);
});

test('a corridor one cell wide is walked straight to its ends', () => {
  const { walkers } = run('nalee', { walkerType: 'turning', resolution: [30, 0], walkerCount: 1 });
  assert.equal(
    walkers.reduce((sum, { path }) => sum + path.length, 0),
    31,
  );
  assert.ok(walkers.some(({ path }) => path.length > 2));
});

console.log(`\n${passed} tests passed`);
