/**
 * Node smoke test for `src/sketches/layered-truchet/tracks-system.ts`: geometry only, no canvas.
 * Run: `npx tsx scripts/layered-truchet-smoke.ts` (exits non-zero on the first failure).
 */
import assert from 'node:assert/strict';

import Random from 'canvas-sketch-util/random';
import { wcagContrast } from 'culori';

import { FEWEST, randomInks } from '../src/sketches/layered-truchet/inks';
import { relax } from '../src/sketches/layered-truchet/relax';
import {
  TIP,
  closeBends,
  cutRibbon,
  findEyes,
  makePattern,
  makeRides,
  newSeed,
  placeWalkers,
  poseAt,
  ribbonOf,
  slice,
} from '../src/sketches/layered-truchet/tracks-system';
import type { Body, Pattern, Point, Track } from '../src/sketches/layered-truchet/tracks-system';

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
const sample = ({ legs }: Track, gap: number) =>
  legs.flatMap(({ segment, start }) =>
    Array.from({ length: Math.ceil(segment.length / gap) }, (_, i) => ({
      at: start + i * gap,
      point: poseAt(slice(segment, 0, i * gap), true).point,
    })),
  );

test('lanes keep close to a whole lane apart everywhere: nothing overlaps', () => {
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
            assert.ok(gap > 0.93, `lanes ${gap.toFixed(3)} apart`);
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

test('a new seed gives a pattern without closed rings, and not the one before', () => {
  const rng = Random.createRandom('new seeds');
  for (const shape of SHAPES) {
    let seed = 21;
    for (let i = 0; i < 6; i++) {
      const next = newSeed({ ...shape, seed, spiral: true }, () => rng.value());
      assert.notEqual(next, seed);
      assert.ok(
        makePattern({ ...shape, seed: next, spiral: true }).tracks.every(({ closed }) => !closed),
      );
      seed = next;
    }
  }
});

test('random colours are enough, apart, and readable under the outlines', () => {
  const palettes = new Set<string>();
  for (let seed = 1; seed <= 999; seed++) {
    for (const ground of ['#000000', '#ffffff']) {
      const inks = randomInks(seed, ground);
      assert.ok(inks.length >= FEWEST);
      assert.deepEqual(inks, randomInks(seed, ground));
      inks.forEach((ink) =>
        assert.ok(wcagContrast(ink, '#000000') >= 2 && wcagContrast(ink, ground) > 1.1),
      );
      palettes.add(String(inks));
    }
  }
  console.log(`    ${palettes.size} palettes, counting both grounds`);
  assert.ok(palettes.size > 20);
});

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

const packed = patterns.slice(0, 14).map(({ tracks }, i) => ({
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

const settled = [0, 1, 2, 10, 20, 21].map((i) => ({ ...patterns[i], shape: relax(patterns[i]) }));
const gapOf = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('settled lanes bend all the way: the steps of a spiral have no flat part', () => {
  const plain = {
    place: (segment: Parameters<typeof slice>[0], along: number) =>
      poseAt(slice(segment, 0, along), true).point,
  };
  /** The least that a third of a step turns, in degrees. Even bending would give 30. */
  const flattest = (place: (typeof plain)['place'], { tracks }: Pattern) =>
    Math.min(
      ...tracks.flatMap(({ legs }) =>
        legs.flatMap(({ segment }) => {
          // Lanes right at the eye turn too tightly to tell.
          if (segment.kind !== 'ellipse' || Math.min(segment.rx, segment.ry) < 1) return [];
          const heading = (t: number) => {
            const [a, b] = [t - 0.01, t + 0.01].map((u) => place(segment, u * segment.length));
            return Math.atan2(b[1] - a[1], b[0] - a[0]);
          };
          return [0, 1, 2].map((k) => {
            const turn = heading(0.02 + (k + 1) * 0.32) - heading(0.02 + k * 0.32);
            return (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180) / Math.PI;
          });
        }),
      ),
    );
  const before = Math.min(...settled.map((pattern) => flattest(plain.place, pattern)));
  const after = Math.min(
    ...settled.map((p) => flattest((segment, along) => p.shape.place(segment, along, 0), p)),
  );
  console.log(
    `    flattest third turns ${before.toFixed(1)} degrees before, ${after.toFixed(1)} after`,
  );
  assert.ok(after > 20 && after > before + 5);
});

test('settled lanes join up and stay close to one lane wide', () => {
  let [thin, wide] = [Infinity, 0];
  for (const { tracks, shape } of settled) {
    for (const track of tracks) {
      const { left, right, at } = ribbonOf(track, shape, 0.5);
      left.forEach((point, i) => {
        // Lanes end square against the cap of a spiral's eye, which makes them narrow there.
        if (!track.closed && Math.min(at[i], track.length - at[i]) < 2) return;
        const width = gapOf(point, right[i]);
        [thin, wide] = [Math.min(thin, width), Math.max(wide, width)];
        if (i > 0)
          assert.ok(gapOf(point, left[i - 1]) < 0.45 && gapOf(right[i], right[i - 1]) < 0.45);
      });
    }
  }
  console.log(`    lanes are ${thin.toFixed(2)} to ${wide.toFixed(2)} wide`);
  assert.ok(thin > 0.75 && wide < 1.4);
});

test('a track with ends stops in a half circle, clear of the outline beside it', () => {
  const clear: number[] = [];
  const close: number[] = [];
  for (const { tracks, shape } of settled) {
    const eyes = findEyes(tracks);
    const ribbons = closeBends(
      tracks.map((track) => ribbonOf(track, shape, 0.5, eyes)),
      shape,
    );
    const { place } = shape;
    // Every point that is drawn as an outline.
    const outline = ribbons.flatMap((ribbon) =>
      [ribbon.left, ribbon.right].flatMap((side, k) =>
        side.flatMap((point, i) =>
          ribbon.joined[i] === (k ? -1 : 1) ? [] : [{ ribbon, at: ribbon.at[i], point }],
        ),
      ),
    );
    for (const ribbon of ribbons.filter(({ track }) => !track.closed)) {
      const { length } = ribbon.track;
      for (const [foot, end] of [
        [TIP, 0],
        [length - TIP, length],
      ]) {
        const cap = cutRibbon(ribbon, Math.min(foot, end), Math.max(foot, end));
        const points = [...cap.left, ...cap.right];
        const k = end ? 0 : cap.left.length - 1;
        const middle = [0, 1].map((n) => (cap.left[k][n] + cap.right[k][n]) / 2) as Point;
        const radius = gapOf(cap.left[k], cap.right[k]) / 2;
        points.forEach((p) => assert.ok(Math.abs(gapOf(p, middle) - radius) < 1e-3, 'round'));
        // Ends on the outside of the cluster have no turn beside them to keep clear of.
        const { legs } = ribbon.track;
        const { segment } = legs[end ? legs.length - 1 : 0];
        if (segment.kind !== 'arc' || segment.r !== 0.5) continue;
        // The far part of the half circle, against every outline but that of this same end.
        const tip = points.filter(
          (p) => gapOf(p, cap.left[k]) > 0.6 && gapOf(p, cap.right[k]) > 0.6,
        );
        // The edge of the same lane is shared with the turn outside it, so that one is left out too.
        const own = outline.filter((o) => o.ribbon === ribbon && Math.abs(o.at - end) < 2.4);
        const others = outline.filter(
          (o) =>
            (o.ribbon !== ribbon || Math.abs(o.at - end) > 2.4) &&
            gapOf(o.point, middle) < 4 &&
            own.every((mine) => gapOf(mine.point, o.point) > 0.08),
        );
        // The same half circle set on the end of the lane would come this close.
        const [l, r] = [0.5, -0.5].map((off) => place(segment, end ? segment.length : 0, off));
        const way = end ? 1 : -1;
        const past = [-0.7, -0.35, 0, 0.35, 0.7].map((angle): Point => {
          const [hx, hy] = [(l[0] - r[0]) / 2, (l[1] - r[1]) / 2];
          const [out, across] = [Math.cos(angle) * way, Math.sin(angle)];
          return [
            (l[0] + r[0]) / 2 + hx * across + hy * out,
            (l[1] + r[1]) / 2 + hy * across - hx * out,
          ];
        });
        close.push(Math.min(...past.map((p) => Math.min(...others.map((o) => gapOf(o.point, p))))));
        clear.push(Math.min(...tip.map((p) => Math.min(...others.map((o) => gapOf(o.point, p))))));
      }
    }
  }
  const range = (list: number[]) =>
    `${Math.min(...list).toFixed(2)} to ${Math.max(...list).toFixed(2)}`;
  console.log(
    `    tips stay ${range(clear)} lanes clear, ${range(close)} if they ran past the end`,
  );
  assert.ok(Math.min(...clear) > 0.9 && Math.max(...clear) - Math.min(...clear) < 0.3);
  assert.ok(clear.length > 20);
});

test('a bend round the end of a lane closes up against its round tip', () => {
  // Both seeds have one such end: the last lane of a large corner, with another lane round it.
  for (const seed of [403, 830]) {
    const pattern = makePattern({ size: 4, lanes: 6, maxTile: 2, seed, spiral: true });
    const { tracks } = pattern;
    const shape = relax(pattern);
    const loose = tracks.map((track) => ribbonOf(track, shape, 0.5, findEyes(tracks)));
    /** From each tip that is not in the middle of a spiral to the nearest edge of any lane. */
    const room = (ribbons: typeof loose) =>
      tracks.flatMap((track) =>
        [0, track.length].flatMap((end) => {
          const { segment } = track.legs[end ? track.legs.length - 1 : 0];
          if (track.closed || (segment.kind === 'arc' && segment.r === 0.5)) return [];
          const tip = cutRibbon(loose[tracks.indexOf(track)], Math.max(0, end - 1e-6), end || 1e-6)
            .left[0];
          const edges = ribbons.flatMap((ribbon) =>
            [ribbon.left, ribbon.right].flatMap((side) =>
              side.filter((_, i) => ribbon.track !== track || Math.abs(ribbon.at[i] - end) > 2),
            ),
          );
          return [Math.min(...edges.map((point) => gapOf(point, tip)))];
        }),
      );
    const [before, after] = [loose, closeBends(loose, shape)].map((list) =>
      Math.min(...room(list)),
    );
    assert.ok(before > 0.1 && after < 0.03, `${before} then ${after}`);
  }
});

test('a cut runs over the join of a closed track', () => {
  const { tracks, shape } = settled[0];
  for (const track of tracks) {
    const ribbon = ribbonOf(track, shape, 0.5);
    const to = track.closed ? track.length * 1.1 : track.length;
    const { left } = cutRibbon(ribbon, track.length * 0.8, to);
    left.slice(1).forEach((point, i) => assert.ok(gapOf(point, left[i]) < 0.45));
  }
});

test('the lanes leave no gap but the holes', () => {
  const contains = (shape: Point[], x: number, y: number) =>
    shape.reduce((inside, [ax, ay], i) => {
      const [bx, by] = shape[(i + 1) % shape.length];
      return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
    }, false);
  let points = 0;
  let missed = 0;
  let twice = 0;
  for (const { tiles, tracks, shape } of settled) {
    // Every lane as a strip of small four-sided pieces, filed by the cells they touch.
    const filed = new Map<string, Point[][]>();
    const file = (piece: Point[]) => {
      const [xs, ys] = [piece.map(([x]) => x), piece.map(([, y]) => y)];
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
        for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
          const cell = `${x},${y}`;
          if (!filed.has(cell)) filed.set(cell, []);
          filed.get(cell)!.push(piece);
        }
      }
    };
    const eyes = findEyes(tracks);
    const tips = new Set<Point[]>();
    const ribbons = tracks.map((track) => ribbonOf(track, shape, 0.5, eyes));
    closeBends(ribbons, shape).forEach(({ track, left, right, at }) => {
      for (let i = 1; i < left.length; i++) {
        const piece = [left[i - 1], left[i], right[i], right[i - 1]];
        file(piece);
        // The round ends lie over the turn that fills the room beside them.
        if (!track.closed && (at[i] <= TIP || at[i - 1] >= track.length - TIP)) tips.add(piece);
      }
    });
    tiles.forEach((tile) => file(shape.holeOf(tile)));
    for (const { x, y, size } of tiles) {
      // Stay off the rim of the tiles: at the corners of the cluster the outline has moved a little.
      for (let px = x + 0.51; px < x + size - 0.5; px += 0.137) {
        for (let py = y + 0.53; py < y + size - 0.5; py += 0.131) {
          const cell = filed.get(`${Math.floor(px)},${Math.floor(py)}`) ?? [];
          const over = cell.filter((piece) => contains(piece, px, py));
          points++;
          if (over.length === 0) missed++;
          if (over.filter((piece) => !tips.has(piece)).length > 1) twice++;
        }
      }
    }
  }
  console.log(`    ${points} points, ${missed} left open, ${twice} covered twice`);
  // Edges drawn as short straight lines miss by a hair, which the sketch covers with its outline.
  assert.ok(missed / points < 0.002 && twice / points < 0.002);
});

console.log(`${passed} passed`);
