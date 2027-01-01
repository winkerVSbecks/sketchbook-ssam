/**
 * Node smoke test for `src/sketches/layered-truchet/tracks-system.ts`: geometry only, no canvas.
 * Run: `npx tsx scripts/layered-truchet-smoke.ts` (exits non-zero on the first failure).
 */
import assert from 'node:assert/strict';

import {
  makePattern,
  makeRides,
  placeWalkers,
} from '../src/sketches/layered-truchet/tracks-system';
import type { Arc, Leg, Piece } from '../src/sketches/layered-truchet/tracks-system';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const SHAPES = [
  { size: 5, lanes: 4, maxTile: 2 },
  { size: 3, lanes: 2, maxTile: 1 },
  { size: 6, lanes: 6, maxTile: 4 },
];
const patterns = SHAPES.flatMap((shape) =>
  Array.from({ length: 12 }, (_, i) => makePattern({ ...shape, seed: i + 1 })),
);
const near = (a: number, b: number, message: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} and ${b}`);

/** Place and heading where a leg starts or ends, in the direction of travel. */
const edgeOf = ({ arc, reversed }: Leg, end: boolean) => {
  const angle = end === reversed ? arc.from : arc.to;
  const way = reversed ? -1 : 1;
  return [
    arc.cx + arc.r * Math.cos(angle),
    arc.cy + arc.r * Math.sin(angle),
    -Math.sin(angle) * way,
    Math.cos(angle) * way,
  ];
};

test('every arc is on exactly one track, and tracks close', () => {
  for (const { fans, tracks } of patterns) {
    const arcs = fans.flatMap((fan) => fan.arcs);
    const used = tracks.flatMap((track) => track.legs.map((leg) => leg.arc));
    assert.equal(used.length, arcs.length);
    assert.equal(new Set(used).size, arcs.length);
  }
});

test('a track never jumps or kinks, also from its last leg to its first', () => {
  for (const { tracks } of patterns) {
    for (const { legs } of tracks) {
      legs.forEach((leg, i) => {
        const next = edgeOf(legs[(i + 1) % legs.length], false);
        edgeOf(leg, true).forEach((v, k) => near(v, next[k], 'join'));
      });
    }
  }
});

test('the same seed gives the same pattern', () => {
  const options = { ...SHAPES[0], seed: 7 };
  assert.deepEqual(makePattern(options), makePattern(options));
});

const options = { seed: 3, distance: 40, inks: 4 };
const sorted = (pieces: Piece[] | undefined) => [...(pieces ?? [])].sort((a, b) => a.from - b.from);

test('walkers stay on their arcs and never overlap, at any fill', () => {
  for (const { tracks } of patterns) {
    for (const fill of [0.2, 0.45, 1]) {
      const rides = makeRides(tracks, { ...options, fill });
      for (const playhead of [0, 0.31, 0.77]) {
        placeWalkers(rides, playhead).forEach((pieces, arc) => {
          sorted(pieces).forEach((piece, i, all) => {
            assert.ok(piece.from >= arc.from - 1e-6 && piece.to <= arc.to + 1e-6);
            if (i > 0) assert.ok(piece.from > all[i - 1].to - 1e-6, 'two walkers meet');
            piece.sleepers.forEach((a) => assert.ok(a > piece.from - 1e-6 && a < piece.to + 1e-6));
          });
        });
      }
    }
  }
});

test('the end of the loop is the start of it', () => {
  for (const { tracks } of patterns) {
    const rides = makeRides(tracks, { ...options, fill: 0.45 });
    const [first, last] = [placeWalkers(rides, 0), placeWalkers(rides, 1)];
    const cover = (pieces: Map<Arc, Piece[]>, arc: Arc) =>
      sorted(pieces.get(arc)).reduce((sum, { from, to }) => sum + (to - from) * (from + to), 0);
    tracks.forEach(({ legs }) =>
      legs.forEach(({ arc }) => near(cover(first, arc), cover(last, arc), 'loop')),
    );
  }
});

test('fill 0 is empty, and more fill covers more', () => {
  const { tracks } = patterns[0];
  const covered = (fill: number) =>
    makeRides(tracks, { ...options, fill }).reduce(
      (sum, { track, period, walkers }) =>
        sum + walkers.reduce((s, w) => s + w.head - w.tail, 0) * (track.length / period),
      0,
    );
  const total = tracks.reduce((sum, track) => sum + track.length, 0);
  const shares = [0, 0.25, 0.5, 1].map((fill) => covered(fill) / total);
  console.log(`    covered: ${shares.map((s) => s.toFixed(2)).join(', ')}`);
  assert.equal(shares[0], 0);
  shares.slice(1).forEach((share, i) => assert.ok(share > shares[i]));
  assert.ok(shares[3] > 0.7);
});

console.log(`${passed} passed`);
