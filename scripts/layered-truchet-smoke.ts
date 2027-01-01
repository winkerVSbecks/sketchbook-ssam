/**
 * Node smoke test for `src/sketches/layered-truchet/tracks-system.ts`: geometry only, no canvas.
 * Run: `npx tsx scripts/layered-truchet-smoke.ts` (exits non-zero on the first failure).
 */
import assert from 'node:assert/strict';

import {
  cut,
  makePattern,
  makeRides,
  placeWalkers,
  poseAt,
  rimsBetween,
} from '../src/sketches/layered-truchet/tracks-system';
import type { Body, Pattern, Track } from '../src/sketches/layered-truchet/tracks-system';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const SHAPES = [
  { size: 4, lanes: 6, maxTile: 2 },
  { size: 3, lanes: 4, maxTile: 1 },
  { size: 5, lanes: 8, maxTile: 3 },
];
const patterns = SHAPES.flatMap((shape) =>
  Array.from({ length: 10 }, (_, i) => makePattern({ ...shape, seed: i + 1, spiral: true })),
);
const near = (a: number, b: number, message: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${message}: ${a} and ${b}`);

test('the tiles cover the cluster once, whatever their sizes', () => {
  for (const { tiles } of patterns) {
    tiles.forEach((a, i) =>
      tiles.slice(i + 1).forEach((b) => {
        const apart = (p: number, q: number) => p + a.size <= q || q + b.size <= p;
        assert.ok(apart(a.x, b.x) || apart(a.y, b.y));
      }),
    );
  }
  const sizes = patterns.filter(({ tiles }) => new Set(tiles.map((tile) => tile.size)).size > 1);
  assert.ok(sizes.length > 10, 'most patterns mix sizes');
});

test('a track never jumps or kinks, and a closed one joins up', () => {
  for (const { tracks } of patterns) {
    for (const { legs, closed } of tracks) {
      legs.forEach(({ segment }, i) => {
        if (i === legs.length - 1 && !closed) return;
        const [here, next] = [
          poseAt(segment, true),
          poseAt(legs[(i + 1) % legs.length].segment, false),
        ];
        [0, 1].forEach((k) => {
          near(here.point[k], next.point[k], 'place');
          near(here.heading[k], next.heading[k], 'heading');
        });
      });
    }
  }
});

/** Points along the middle of a track, with the distance at which each one lies. */
const sample = (track: Track, gap: number) =>
  Array.from({ length: Math.floor(track.length / gap) }, (_, i) => {
    const at = i * gap;
    return { at, point: poseAt(cut(track, at, at + 1e-4)[0], false).point };
  });

test('lanes keep a whole lane apart everywhere: nothing overlaps', () => {
  const check = ({ tracks }: Pattern) => {
    const grid = new Map<string, { track: Track; at: number; point: number[] }[]>();
    const all = tracks.flatMap((track) => sample(track, 0.25).map((s) => ({ track, ...s })));
    const cell = ([x, y]: number[], dx = 0, dy = 0) =>
      `${Math.floor(x) + dx},${Math.floor(y) + dy}`;
    all.forEach((s) => grid.set(cell(s.point), [...(grid.get(cell(s.point)) ?? []), s]));
    // In the eye of a spiral the track stops square against its own first turn, half a lane off.
    const inEye = ({ track, at }: { track: Track; at: number }) =>
      !track.closed && Math.min(at, track.length - at) < 1.25;
    for (const a of all) {
      if (inEye(a)) continue;
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
          for (const b of grid.get(cell(a.point, dx, dy)) ?? []) {
            if (inEye(b)) continue;
            const along = Math.abs(a.at - b.at);
            const round = a.track.closed ? Math.min(along, a.track.length - along) : along;
            // Neighbours on the same bend are close because they are the same lane.
            if (a.track === b.track && round < 2) continue;
            const gap = Math.hypot(a.point[0] - b.point[0], a.point[1] - b.point[1]);
            assert.ok(gap > 0.95, `lanes ${gap.toFixed(3)} apart`);
          }
        }
      }
    }
  };
  patterns.slice(0, 15).forEach(check);
});

test('spirals open the rings, so most lanes run from one eye to another', () => {
  const share = (spiral: boolean) => {
    const tracks = SHAPES.flatMap((shape) =>
      [1, 2, 3, 4, 5, 6].flatMap((seed) => makePattern({ ...shape, seed, spiral }).tracks),
    );
    const sum = (list: Track[]) => list.reduce((total, track) => total + track.length, 0);
    return sum(tracks.filter((track) => !track.closed)) / sum(tracks);
  };
  const [without, withSpirals] = [share(false), share(true)];
  console.log(`    lanes with ends: ${without.toFixed(2)} without, ${withSpirals.toFixed(2)} with`);
  assert.equal(without, 0);
  assert.ok(withSpirals > 0.7);
});

test('the same seed gives the same pattern', () => {
  const options = { ...SHAPES[0], seed: 7, spiral: true };
  assert.deepEqual(makePattern(options), makePattern(options));
});

const options = { seed: 3, distance: 80, inks: 4 };
const byTrack = (bodies: Body[]) => {
  const map = new Map<Track, Body[]>();
  bodies.forEach((body) => map.set(body.track, [...(map.get(body.track) ?? []), body]));
  map.forEach((list) => list.sort((a, b) => a.from - b.from));
  return map;
};

test('walkers never overlap, and never leave a track that has ends', () => {
  for (const { tracks } of patterns) {
    for (const fill of [0.2, 0.55, 1]) {
      const rides = makeRides(tracks, { ...options, fill });
      for (const playhead of [0, 0.31, 0.77]) {
        byTrack(placeWalkers(rides, playhead)).forEach((bodies, { length, closed }) => {
          bodies.forEach((body, i) => {
            if (i > 0) assert.ok(body.from > bodies[i - 1].to - 1e-6, 'two walkers meet');
            if (!closed) assert.ok(body.from >= 0 && body.to <= length + 1e-6);
          });
          const last = bodies[bodies.length - 1];
          if (closed) assert.ok(last.to - length < bodies[0].from + 1e-6, 'meets at the join');
        });
      }
    }
  }
});

test('a cut is as long as it was asked to be, also over the join', () => {
  for (const { tracks } of patterns) {
    for (const track of tracks) {
      const from = track.length * 0.8;
      const to = track.closed ? track.length * 1.1 : track.length;
      const total = cut(track, from, to).reduce((sum, { length }) => sum + length, 0);
      near(total, to - from, 'cut');
    }
  }
});

test('the end of the loop is the start of it', () => {
  for (const { tracks } of patterns) {
    const rides = makeRides(tracks, { ...options, fill: 0.55 });
    const [first, last] = [0, 1].map((playhead) => byTrack(placeWalkers(rides, playhead)));
    // A walker may be listed under another of its places, so compare what is covered.
    const covered = (bodies: Body[] | undefined, { length }: Track) =>
      Array.from({ length: 200 }, (_, i) => ((i + 0.37) / 200) * length).map((at) =>
        (bodies ?? []).some(
          ({ from, to }) => (at > from && at < to) || (at + length > from && at + length < to),
        ),
      );
    tracks.forEach((track) =>
      assert.deepEqual(covered(first.get(track), track), covered(last.get(track), track)),
    );
  }
});

const packed = patterns.slice(0, 14).map(({ tiles, tracks }, i) => ({
  tiles,
  rides: makeRides(tracks, { seed: i, distance: 80, fill: 0, packed: true, inks: 5 }),
}));

test('packed walkers cover every track from end to end, nose to tail', () => {
  for (const { rides } of packed) {
    for (const playhead of [0, 0.29, 0.64, 1]) {
      const bodies = byTrack(placeWalkers(rides, playhead));
      for (const { track } of rides) {
        const row = bodies.get(track) ?? [];
        row.slice(1).forEach((body, i) => near(body.from, row[i].to, 'seam'));
        near(row[row.length - 1].to - row[0].from, track.length, 'cover');
      }
    }
  }
});

test('packed walkers that touch nose to tail never share a colour', () => {
  for (const { rides } of packed) {
    for (const { walkers } of rides) {
      assert.ok(walkers.length > 1);
      walkers.forEach((walker, i) =>
        assert.notEqual(walker.ink, walkers[(i + 1) % walkers.length].ink),
      );
    }
  }
});

test('the holes between the layers are filled as well', () => {
  const insidePolygon = (shape: number[][], x: number, y: number) =>
    shape.reduce((inside, [ax, ay], i) => {
      const [bx, by] = shape[(i + 1) % shape.length];
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
    }, false);
  let holes = 0;
  let missed = 0;
  for (const { tiles, rides } of packed.slice(0, 5)) {
    const middles = new Map<string, number[][]>();
    const cell = (x: number, y: number) => `${Math.floor(x)},${Math.floor(y)}`;
    rides.forEach(({ track }) =>
      sample(track, 0.2).forEach(({ point }) => {
        const at = cell(point[0], point[1]);
        middles.set(at, [...(middles.get(at) ?? []), point]);
      }),
    );
    const onLane = (x: number, y: number) =>
      [-1, 0, 1].some((dx) =>
        [-1, 0, 1].some((dy) =>
          (middles.get(cell(x + dx, y + dy)) ?? []).some(
            (m) => Math.hypot(m[0] - x, m[1] - y) < 0.52,
          ),
        ),
      );
    const shapes = rides
      .flatMap(({ track }) => rimsBetween(track, 0, track.length))
      .map((shape) => {
        const [xs, ys] = [shape.map((q) => q[0]), shape.map((q) => q[1])];
        return {
          shape,
          x0: Math.min(...xs),
          x1: Math.max(...xs),
          y0: Math.min(...ys),
          y1: Math.max(...ys),
        };
      });
    const covered = (x: number, y: number) =>
      shapes.some(
        ({ shape, x0, x1, y0, y1 }) =>
          x >= x0 && x <= x1 && y >= y0 && y <= y1 && insidePolygon(shape, x, y),
      );
    for (const { x, y, size } of tiles) {
      for (let px = x + 0.11; px < x + size; px += 0.23) {
        for (let py = y + 0.13; py < y + size; py += 0.23) {
          // Further than half a lane from the middle of every lane: a hole.
          if (onLane(px, py)) continue;
          holes++;
          if (!covered(px, py)) missed++;
        }
      }
    }
  }
  console.log(`    ${holes} points in holes, ${missed} left open`);
  assert.ok(holes > 200);
  assert.ok(missed / holes < 0.01);
});

console.log(`${passed} passed`);
