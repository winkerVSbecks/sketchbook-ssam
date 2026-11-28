/**
 * Node smoke test for `src/sketches/nalee/nalee-3d/` — the 3D Nalee walker
 * system, pure logic with no canvas.
 * Run: `npx tsx scripts/nalee-3d-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  DIRECTIONS,
  createLattice,
  createNalee3dSystem,
  indexAt,
  manhattan,
  pathsAtStep,
  simulateNalee3d,
  walkerSegments,
} from '../src/sketches/nalee/nalee-3d';
import type { Nalee3dSystem, Steer3 } from '../src/sketches/nalee/nalee-3d';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

/** Asserts the core invariants for any finished run. */
function checkInvariants(sys: Nalee3dSystem) {
  const { lattice, walkers } = sys;
  const seen = new Map<number, number>();
  for (const w of walkers) {
    assert.equal(w.path.length, w.steps.length, `walker ${w.id} path/steps length`);
    w.path.forEach((cell, i) => {
      assert.ok(cell >= 0 && cell < lattice.nodes.length, `walker ${w.id} cell in lattice`);
      const n = lattice.nodes[cell];
      assert.ok(n.x >= 0 && n.x < lattice.nx && n.y >= 0 && n.y < lattice.ny);
      assert.ok(n.z >= 0 && n.z < lattice.nz);
      assert.ok(!seen.has(cell), `cell ${cell} shared by walkers ${seen.get(cell)} and ${w.id}`);
      seen.set(cell, w.id);
      assert.equal(lattice.owner[cell], w.id, 'owner array agrees with paths');
      if (i > 0) {
        assert.equal(manhattan(lattice.nodes[w.path[i - 1]], n), 1, 'one cell along one axis');
        assert.ok(w.steps[i] > w.steps[i - 1], 'steps increase along a path');
      }
    });
  }
  assert.equal(seen.size, lattice.occupiedCount, 'every occupied cell is on a path');
  assert.equal(lattice.free.length, lattice.nodes.length - lattice.occupiedCount);
}

const fingerprint = (sys: Nalee3dSystem) =>
  JSON.stringify(sys.walkers.map((w) => [w.kind, w.axis, w.path, w.steps]));

console.log('lattice');

test('indexAt is constant-time by slot and -1 outside the box', () => {
  const l = createLattice(4, 3, 2);
  assert.equal(l.nodes.length, 24);
  const i = indexAt(l, 3, 2, 1);
  assert.deepEqual({ x: l.nodes[i].x, y: l.nodes[i].y, z: l.nodes[i].z }, { x: 3, y: 2, z: 1 });
  assert.equal(indexAt(l, 4, 0, 0), -1);
  assert.equal(indexAt(l, 0, -1, 0), -1);
  assert.equal(indexAt(l, 0, 0, 2), -1);
});

test('a mask leaves cells out of the lattice', () => {
  const l = createLattice(5, 5, 5, (x, y, z) => (x + y + z) % 2 === 0);
  assert.equal(l.nodes.length, 63);
  assert.equal(indexAt(l, 1, 0, 0), -1);
  assert.ok(indexAt(l, 1, 1, 0) >= 0);
});

console.log('walkers');

test('no two walkers share a cell, every step is one axis cell, paths stay inside', () => {
  for (const seed of [1, 2, 3, 'tangle', 99]) {
    checkInvariants(simulateNalee3d([12, 9, 7], { seed, walkerCount: 6 }));
  }
});

test('invariants hold on a masked lattice and at full fill', () => {
  const sphere = (x: number, y: number, z: number) =>
    (x - 7) ** 2 + (y - 7) ** 2 + (z - 7) ** 2 <= 49;
  checkInvariants(simulateNalee3d([15, 15, 15], { seed: 5 }, sphere));
  const full = simulateNalee3d([6, 6, 6], { seed: 7, fill: 1 });
  checkInvariants(full);
  assert.equal(full.lattice.occupiedCount, 216, 'fill 1 occupies every cell');
});

test('flat runs use only axis-preferring walkers', () => {
  const sys = simulateNalee3d([10, 10, 10], { seed: 3, flat: true, walkerCount: 20 });
  assert.ok(sys.walkers.every((w) => w.kind === 'axis' && w.axis !== null));
});

test('walkers respawn after the initial ones die', () => {
  const sys = simulateNalee3d([8, 8, 8], { seed: 11, walkerCount: 2, fill: 1 });
  assert.ok(sys.walkers.length > 2, `expected respawns, got ${sys.walkers.length}`);
  assert.ok(
    sys.walkers.slice(2).every((w) => w.steps[0] > 0),
    'respawns start mid-run',
  );
});

console.log('seeding');

test('the same seed gives the same result; a different seed does not', () => {
  const a = simulateNalee3d([14, 14, 14], { seed: 'nalee' });
  const b = simulateNalee3d([14, 14, 14], { seed: 'nalee' });
  const c = simulateNalee3d([14, 14, 14], { seed: 'other' });
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint(c));
});

test('reset clears the lattice and reruns cleanly', () => {
  const sys = createNalee3dSystem(createLattice(8, 8, 8), { seed: 4 }).run();
  checkInvariants(sys);
  sys.reset();
  assert.equal(sys.totalSteps, 0);
  sys.run();
  checkInvariants(sys);
});

console.log('fill');

test('the default fill stops at roughly a third of the lattice', () => {
  const sys = simulateNalee3d([16, 16, 16], { seed: 21 });
  assert.equal(sys.lattice.occupiedCount, Math.ceil(0.3 * 4096));
  assert.ok(sys.complete);
});

test('the fill target is honoured exactly across fractions', () => {
  for (const fill of [0.1, 0.25, 1 / 3, 0.5]) {
    const sys = simulateNalee3d([12, 12, 12], { seed: 8, fill });
    assert.equal(sys.lattice.occupiedCount, Math.ceil(fill * 1728), `fill ${fill}`);
    assert.ok(Math.abs(sys.fill - fill) < 1 / 1728 + 1e-9);
  }
});

console.log('growth records');

test('segments carry the global step they were laid at', () => {
  const sys = simulateNalee3d([10, 10, 10], { seed: 13 });
  const segs = sys.walkers.flatMap((w) => walkerSegments(w, sys.lattice));
  assert.equal(
    segs.length,
    sys.walkers.reduce((n, w) => n + w.path.length - 1, 0),
  );
  assert.ok(segs.every((s) => s.step >= 1 && s.step <= sys.totalSteps));
  assert.ok(
    segs.some((s) => s.step === sys.totalSteps),
    'last step lays a segment',
  );
  // Each walker lays at most one segment per global step.
  const keys = new Set(segs.map((s) => `${s.walker}:${s.step}`));
  assert.equal(keys.size, segs.length);
});

test('pathsAtStep grows monotonically to the full paths', () => {
  const sys = simulateNalee3d([10, 10, 10], { seed: 17 });
  let prev = 0;
  for (let s = 0; s <= sys.totalSteps; s += Math.max(1, Math.floor(sys.totalSteps / 20))) {
    const cells = pathsAtStep(sys.walkers, s).reduce((n, p) => n + p.length, 0);
    assert.ok(cells >= prev);
    prev = cells;
  }
  const end = pathsAtStep(sys.walkers, sys.totalSteps);
  assert.deepEqual(
    end,
    sys.walkers.map((w) => w.path),
  );
});

console.log('steering');

/** Full-state hash of a run, so a recorded value pins the exact output. */
const runHash = (sys: Nalee3dSystem) =>
  createHash('sha256')
    .update(
      JSON.stringify(sys.walkers.map((w) => [w.kind, w.axis, w.sign, w.state, w.path, w.steps])),
    )
    .digest('hex')
    .slice(0, 16);

test('unsteered runs match the output recorded before steering existed', () => {
  // Recorded at ee355cf, before `steer` was added. The 16³ case is pipes-3d's config.
  const cases: [[number, number, number], Parameters<typeof simulateNalee3d>[1], string][] = [
    [[12, 9, 7], { seed: 'tangle', walkerCount: 6 }, '58443cb777de35f6'],
    [[16, 16, 16], { seed: 424242, walkerCount: 150, fill: 1 }, '79281b03aa8fcc3f'],
    [[10, 10, 10], { seed: 3, flat: true, walkerCount: 20 }, '7c60501193f446b4'],
  ];
  for (const [size, config, hash] of cases) {
    assert.equal(runHash(simulateNalee3d(size, config)), hash, JSON.stringify(config));
  }
});

const preferPlusX: Steer3 = () => [1, 0, 0, 0, 0, 0];

test('a +x preference moves +x whenever that cell is free', () => {
  for (const seed of [1, 'steer', 42]) {
    const sys = simulateNalee3d([10, 8, 6], { seed, walkerCount: 12, fill: 1, steer: preferPlusX });
    checkInvariants(sys);
    // Replay every step against the occupancy at that moment: the +x cell was
    // free iff nobody had laid it by the step before.
    const laidAt = new Map<number, number>();
    for (const w of sys.walkers) w.path.forEach((cell, i) => laidAt.set(cell, w.steps[i]));
    let checked = 0;
    for (const w of sys.walkers) {
      for (let i = 1; i < w.path.length; i++) {
        const from = sys.lattice.nodes[w.path[i - 1]];
        const plusX = indexAt(sys.lattice, from.x + 1, from.y, from.z);
        if (plusX < 0) continue;
        const freeThen = (laidAt.get(plusX) ?? Infinity) >= w.steps[i];
        if (!freeThen) continue;
        // Free then, so it must be the cell taken (unless another walker took
        // it earlier in the same step — then it was not free for this walker).
        const takenSameStepByOther =
          laidAt.get(plusX) === w.steps[i] && sys.lattice.owner[plusX] !== w.id;
        if (!takenSameStepByOther) {
          assert.equal(w.path[i], plusX, `walker ${w.id} step ${w.steps[i]} skipped a free +x`);
          checked++;
        }
      }
    }
    assert.ok(checked > 20, `exercised the +x rule (${checked})`);
  }
});

test('steering sees the current and previous cell and the global step', () => {
  let calls = 0;
  const steer: Steer3 = ({ walker, node, previous, step }) => {
    calls++;
    assert.equal(node.index, walker.path[walker.path.length - 1]);
    if (walker.path.length > 1) assert.equal(previous?.index, walker.path[walker.path.length - 2]);
    else assert.equal(previous, null);
    assert.ok(step >= 1);
    return [0, 0, 0, 0, 0, 0];
  };
  simulateNalee3d([6, 6, 6], { seed: 9, steer });
  assert.ok(calls > 0);
});

test('steered runs never share a cell, stay in bounds and repeat by seed', () => {
  // A jittered slope-ish field using the system's own stream.
  const steer: Steer3 = ({ node, random }) =>
    DIRECTIONS.map((d) => d.z * Math.sin(node.x * 0.7) + d.y * 0.3 + random.value() * 0.5);
  for (const seed of [1, 'field', 77]) {
    const a = simulateNalee3d([12, 10, 8], { seed, walkerCount: 10, fill: 0.8, steer });
    const b = simulateNalee3d([12, 10, 8], { seed, walkerCount: 10, fill: 0.8, steer });
    checkInvariants(a);
    assert.equal(runHash(a), runHash(b), `seed ${seed} repeats`);
  }
  const masked = simulateNalee3d(
    [15, 15, 15],
    { seed: 5, fill: 1, steer },
    (x, y, z) => (x - 7) ** 2 + (y - 7) ** 2 + (z - 7) ** 2 <= 49,
  );
  checkInvariants(masked);
  assert.equal(masked.lattice.free.length, 0, 'steered walkers still fill via respawn');
  assert.notEqual(
    runHash(simulateNalee3d([12, 10, 8], { seed: 1, steer })),
    runHash(simulateNalee3d([12, 10, 8], { seed: 2, steer })),
  );
});

test('NaN weights rank last but never forbid a move', () => {
  const sys = simulateNalee3d([5, 5, 5], {
    seed: 3,
    fill: 1,
    walkerCount: 1,
    respawnCount: 1,
    steer: () => [NaN, NaN, NaN, NaN, NaN, NaN],
  });
  checkInvariants(sys);
  assert.equal(sys.lattice.occupiedCount, 125);
});

console.log('performance');

test('a 24×24×24 lattice simulates in well under a second', () => {
  const t0 = performance.now();
  const sys = simulateNalee3d([24, 24, 24], { seed: 'perf' });
  const ms = performance.now() - t0;
  checkInvariants(sys);
  console.log(
    `    ${ms.toFixed(1)} ms · ${sys.walkers.length} walkers · ${sys.totalSteps} steps · fill ${sys.fill.toFixed(3)}`,
  );
  assert.ok(ms < 250, `took ${ms.toFixed(1)} ms`);
  const full = performance.now();
  simulateNalee3d([24, 24, 24], { seed: 'perf', fill: 1 });
  assert.ok(performance.now() - full < 1000, 'even a full 24³ fill stays under a second');
});

console.log(`\n${passed} tests passed`);
