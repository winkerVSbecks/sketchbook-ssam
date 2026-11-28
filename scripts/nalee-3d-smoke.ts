/**
 * Node smoke test for `src/sketches/nalee/nalee-3d/` — the 3D Nalee walker
 * system, pure logic with no canvas.
 * Run: `npx tsx scripts/nalee-3d-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import {
  createLattice,
  createNalee3dSystem,
  indexAt,
  manhattan,
  pathsAtStep,
  simulateNalee3d,
  walkerSegments,
} from '../src/sketches/nalee/nalee-3d';
import type { Nalee3dSystem } from '../src/sketches/nalee/nalee-3d';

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
