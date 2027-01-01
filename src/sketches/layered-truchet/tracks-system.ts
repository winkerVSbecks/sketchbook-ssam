import Random from 'canvas-sketch-util/random';

/**
 * Layered truchet, and nalee walkers that ride its lanes. Pure geometry, no canvas.
 *
 * Every length here is counted in lanes: one lane is 1 wide, and lanes cross the side of any tile
 * at 0.5, 1.5, 2.5... Because that spacing never changes, tiles of any size meet lane to lane.
 *
 * A tile is two fans of quarter circles round opposite corners. Each fan is as wide as the tile, so
 * the two overlap in the middle and one has to lie over the other: that is the layering.
 * Round the outside, half circles and single fans turn every lane back in, so no lane has a
 * loose end and every track is a closed loop.
 */

export type Arc = {
  cx: number;
  cy: number;
  r: number;
  /** Radians, always from < to. */
  from: number;
  to: number;
  length: number;
};

/** Concentric arcs laid down together. Fans are in painting order: later ones lie on top. */
export type Fan = { cx: number; cy: number; radius: number; from: number; to: number; arcs: Arc[] };

/** One arc as a track passes through it. `start` is how far along the track it begins. */
export type Leg = { arc: Arc; start: number; reversed: boolean };
export type Track = { legs: Leg[]; length: number };

export type Pattern = { fans: Fan[]; tracks: Track[]; bounds: [number, number, number, number] };

export type PatternOptions = {
  seed: number;
  /** Units across the widest the cluster can be, before its lobes. */
  size: number;
  /** Lanes per unit. Even, so that every half circle can pair its lanes off. */
  lanes: number;
  /** Largest tile, in units. */
  maxTile: number;
};

type Rng = typeof Random;
type Cell = [number, number];

const QUARTER = Math.PI / 2;
const TRIES = 400;
const key = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;

const makeFan = (cx: number, cy: number, radius: number, from: number, to: number): Fan => ({
  cx,
  cy,
  radius,
  from,
  to,
  arcs: Array.from({ length: radius }, (_, i) => {
    const r = i + 0.5;
    return { cx, cy, r, from, to, length: r * (to - from) };
  }),
});

/** Rectangles that all cover the middle cell: a cluster with steps in its edge but no hollows. */
function makeRegion(rng: Rng, size: number) {
  const cells = new Set<string>();
  const middle = Math.floor(size / 2);
  const count = rng.rangeFloor(3, 5);
  for (let n = 0; n < count; n++) {
    const x0 = rng.rangeFloor(0, middle + 1);
    const y0 = rng.rangeFloor(0, middle + 1);
    const x1 = rng.rangeFloor(middle + 1, size + 1);
    const y1 = rng.rangeFloor(middle + 1, size + 1);
    for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) cells.add(`${x},${y}`);
  }
  return cells;
}

/** Cuts the cluster into square tiles, larger ones where they fit. */
function makeTiles(rng: Rng, region: Set<string>, size: number, maxTile: number) {
  const free = new Set(region);
  const tiles: { x: number; y: number; size: number }[] = [];
  for (const cell of rng.shuffle([...region]) as string[]) {
    if (!free.has(cell)) continue;
    const [x, y] = cell.split(',').map(Number);
    const covers = (s: number): string[] =>
      Array.from({ length: s * s }, (_, i) => `${x + (i % s)},${y + Math.floor(i / s)}`);
    let s = rng.rangeFloor(1, Math.min(maxTile, size) + 1);
    while (!covers(s).every((c) => free.has(c))) s--;
    covers(s).forEach((c) => free.delete(c));
    tiles.push({ x, y, size: s });
  }
  return tiles;
}

type Side = {
  /** Ends in units, in order along the side. */
  a: Cell;
  b: Cell;
  /** Outward normal. */
  normal: Cell;
  /** Units already taken by a corner fan at either end. */
  takenA: number;
  takenB: number;
};

/** The straight runs of the cluster's edge. */
function makeSides(region: Set<string>, size: number): Side[] {
  const sides: Side[] = [];
  const has = (x: number, y: number) => region.has(`${x},${y}`);
  const normals: Cell[] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  for (const [nx, ny] of normals) {
    for (let line = 0; line < size; line++) {
      let start = -1;
      for (let i = 0; i <= size; i++) {
        const [x, y] = ny ? [i, line] : [line, i];
        const open = has(x, y) && !has(x + nx, y + ny);
        if (open && start < 0) start = i;
        if (!open && start >= 0) {
          const edge = line + (nx + ny > 0 ? 1 : 0);
          const at = (k: number): Cell => (ny ? [k, edge] : [edge, k]);
          sides.push({ a: at(start), b: at(i), normal: [nx, ny], takenA: 0, takenB: 0 });
          start = -1;
        }
      }
    }
  }
  return sides;
}

const same = (p: Cell, q: Cell) => p[0] === q[0] && p[1] === q[1];
const lengthOf = (s: Side) => s.b[0] - s.a[0] + s.b[1] - s.a[1];
const freeOf = (s: Side) => lengthOf(s) - s.takenA - s.takenB;

/** Closes the edge: a fan in every inward corner, then a half circle on what is left of each side. */
function makeEdge(rng: Rng, region: Set<string>, options: PatternOptions): Fan[] | null {
  const { size, lanes, maxTile } = options;
  const sides = makeSides(region, size);
  const fans: Fan[] = [];

  for (const level of sides.filter((s) => s.normal[1])) {
    for (const upright of sides.filter((s) => s.normal[0])) {
      for (const corner of [level.a, level.b]) {
        if (!same(corner, upright.a) && !same(corner, upright.b)) continue;
        // Inward when the empty side of each run faces along the other one.
        const along = same(corner, level.a) ? 1 : -1;
        const down = same(corner, upright.a) ? 1 : -1;
        if (upright.normal[0] !== along || level.normal[1] !== down) continue;

        const room = Math.min(freeOf(level), freeOf(upright), maxTile);
        if (room < 1) return null;
        const s = rng.rangeFloor(1, room + 1);
        level[along > 0 ? 'takenA' : 'takenB'] += s;
        upright[down > 0 ? 'takenA' : 'takenB'] += s;
        const from = quadrant(along, down);
        fans.push(makeFan(corner[0] * lanes, corner[1] * lanes, s * lanes, from, from + QUARTER));
      }
    }
  }

  for (const side of sides) {
    const free = freeOf(side);
    if (free === 0) continue;
    const [dx, dy] = side.normal[1] ? [1, 0] : [0, 1];
    const middle = side.takenA + free / 2;
    const facing = Math.atan2(side.normal[1], side.normal[0]);
    fans.push(
      makeFan(
        (side.a[0] + dx * middle) * lanes,
        (side.a[1] + dy * middle) * lanes,
        (free * lanes) / 2,
        facing - QUARTER,
        facing + QUARTER
      )
    );
  }
  return clear(fans, region, lanes) ? fans : null;
}

/** Where the quarter turn that opens towards (sx, sy) begins. */
const quadrant = (sx: number, sy: number) =>
  sx > 0 ? (sy > 0 ? 0 : -QUARTER) : sy > 0 ? QUARTER : Math.PI;

const inside = (fan: Fan, x: number, y: number) => {
  const [dx, dy] = [x - fan.cx, y - fan.cy];
  if (Math.hypot(dx, dy) > fan.radius) return false;
  const turn = Math.PI * 2;
  const angle = (((Math.atan2(dy, dx) - fan.from) % turn) + turn) % turn;
  return angle < fan.to - fan.from;
};

/** True when nothing on the edge runs over anything else there, or back over the cluster. */
function clear(fans: Fan[], region: Set<string>, lanes: number) {
  return fans.every((fan, i) => {
    for (let x = fan.cx - fan.radius + 0.37; x < fan.cx + fan.radius; x++) {
      for (let y = fan.cy - fan.radius + 0.41; y < fan.cy + fan.radius; y++) {
        if (!inside(fan, x, y)) continue;
        if (region.has(`${Math.floor(x / lanes)},${Math.floor(y / lanes)}`)) return false;
        if (fans.some((other, j) => j > i && inside(other, x, y))) return false;
      }
    }
    return true;
  });
}

const endsOf = ({ cx, cy, r, from, to }: Arc) =>
  [from, to].map((a) => key(cx + r * Math.cos(a), cy + r * Math.sin(a)));

/** Follows each lane from arc to arc until it is back where it began. */
export function traceTracks(fans: Fan[]): Track[] {
  const arcs = fans.flatMap((fan) => fan.arcs);
  const meeting = new Map<string, Arc[]>();
  arcs.forEach((arc) =>
    endsOf(arc).forEach((end) => meeting.set(end, [...(meeting.get(end) ?? []), arc]))
  );

  const seen = new Set<Arc>();
  return arcs.flatMap((first) => {
    if (seen.has(first)) return [];
    const legs: Leg[] = [];
    let length = 0;
    let arc = first;
    let entry = endsOf(first)[0];
    while (!seen.has(arc)) {
      seen.add(arc);
      const [head, tail] = endsOf(arc);
      const reversed = entry !== head;
      legs.push({ arc, start: length, reversed });
      length += arc.length;
      entry = reversed ? head : tail;
      const here = meeting.get(entry) ?? [];
      const next = here.find((other) => other !== arc);
      if (here.length !== 2 || !next) throw new Error(`Loose end at ${entry}`);
      arc = next;
    }
    return [{ legs, length }];
  });
}

export function makePattern(options: PatternOptions): Pattern {
  const { seed, size, lanes, maxTile } = options;
  const rng = Random.createRandom(seed) as Rng;

  let region = new Set<string>();
  let edge: Fan[] | null = null;
  for (let i = 0; i < TRIES && !edge; i++) {
    region = makeRegion(rng, size);
    edge = makeEdge(rng, region, options);
  }
  if (!edge) {
    // A plain square always closes.
    region = new Set(
      Array.from({ length: size * size }, (_, i) => `${i % size},${Math.floor(i / size)}`)
    );
    edge = makeEdge(rng, region, options)!;
  }

  const tiles = makeTiles(rng, region, size, maxTile).flatMap((tile) => {
    const [x, y, s] = [tile.x * lanes, tile.y * lanes, tile.size * lanes];
    const falling = [
      makeFan(x, y, s, 0, QUARTER),
      makeFan(x + s, y + s, s, Math.PI, Math.PI + QUARTER),
    ];
    const rising = [
      makeFan(x + s, y, s, QUARTER, Math.PI),
      makeFan(x, y + s, s, -QUARTER, 0),
    ];
    return rng.shuffle(rng.boolean() ? falling : rising) as Fan[];
  });

  const fans = [...edge, ...tiles];
  const points = fans.flatMap((fan) => {
    const angles = [fan.from, (fan.from + fan.to) / 2, fan.to];
    return angles.map((a) => [fan.cx + fan.radius * Math.cos(a), fan.cy + fan.radius * Math.sin(a)]);
  });
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    fans,
    tracks: traceTracks(fans),
    bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
  };
}

/* ---------------------------------------------------------------------------------------------- */

export type Walker = {
  /** Tail and head along the track, in lanes, when the loop starts. Head is always ahead. */
  tail: number;
  head: number;
  /** How much of it draws in and lets out again, 0 to 1 of its length, and where it starts. */
  draw: number;
  phase: number;
  /** Picks its colour. */
  ink: number;
};

export type Ride = {
  track: Track;
  /** The walkers repeat every `period` along the track. */
  period: number;
  /** How far everything moves in one loop: whole periods, so the end meets the start. */
  travel: number;
  direction: 1 | -1;
  walkers: Walker[];
};

export type RideOptions = {
  seed: number;
  /** Lanes a walker covers in one loop, as near as its track allows. */
  distance: number;
  /** Share of each track the walkers claim, 0 to 1. */
  fill: number;
  inks: number;
};

const LONGEST = 34;
/** Bodies boxed in before this many cells are let go: on the lanes they only read as chips. */
const SHORTEST = 3;

/**
 * Nalee on a line. A track is a row of cells. Walkers start on cells of their own and take turns to
 * step forward into the next one, and a walker stops for good when that cell, or the one after it,
 * is claimed. Then the whole row moves along the track together, so no walker ever meets another.
 */
export function makeRides(tracks: Track[], options: RideOptions): Ride[] {
  const { seed, distance, fill, inks } = options;
  const rng = Random.createRandom(`rides-${seed}`) as Rng;

  // Inks are dealt in turn rather than drawn, so neighbouring tracks rarely share one.
  let dealt = 0;

  return tracks.map((track) => {
    const repeats = Math.max(1, Math.round(track.length / distance));
    const period = track.length / repeats;
    const travel = period * Math.max(1, Math.round(distance / period));
    const count = Math.max(3, Math.round(period));
    const cell = period / count;
    const claimed = new Set<number>();
    const at = (i: number) => ((i % count) + count) % count;
    const isFree = (i: number) => !claimed.has(at(i));

    type Body = { start: number; cells: number; limit: number; alive: boolean };
    const bodies: Body[] = [];
    const spawn = () => {
      const open = Array.from({ length: count }, (_, i) => i).filter(
        (i) => isFree(i - 1) && isFree(i) && isFree(i + 1)
      );
      if (open.length === 0) return false;
      const start = rng.pick(open) as number;
      claimed.add(start);
      const limit = Math.round(4 + (LONGEST - 4) * rng.value() ** 1.6);
      bodies.push({ start, cells: 1, limit, alive: true });
      return true;
    };

    const goal = Math.min(count - 1, Math.max(1, Math.round(count * fill)));
    while (fill > 0 && claimed.size < goal) {
      const alive = bodies.filter((body) => body.alive);
      if (alive.length === 0) {
        if (!spawn()) break;
        continue;
      }
      for (const body of alive) {
        const next = body.start + body.cells;
        // The cell beyond has to be free too, which keeps a gap. Its own tail counts.
        if (body.cells >= body.limit || !isFree(next) || !isFree(next + 1)) body.alive = false;
        else if (claimed.size < goal) {
          claimed.add(at(next));
          body.cells++;
        }
      }
    }

    return {
      track,
      period,
      travel,
      direction: rng.boolean() ? 1 : -1,
      walkers: bodies.filter((body) => body.cells >= Math.min(SHORTEST, count - 1)).map(({ start, cells }) => ({
        tail: start * cell,
        head: (start + cells) * cell,
        draw: cells > 4 ? rng.range(0.15, 0.6) : 0,
        phase: rng.value(),
        ink: dealt++ % inks,
      })),
    };
  });
}

/** A stretch of one arc that a walker covers now, in radians, from < to. */
export type Piece = {
  from: number;
  to: number;
  walker: Walker;
  /** Angles of the sleepers on this stretch. They are counted back from the head and ride with it. */
  sleepers: number[];
};

const SLEEPER_GAP = 0.9;

/** Lays every walker onto the arcs it covers at this moment of the loop. */
export function placeWalkers(rides: Ride[], playhead: number): Map<Arc, Piece[]> {
  const pieces = new Map<Arc, Piece[]>();
  rides.forEach(({ track, period, travel, direction, walkers }) => {
    const { legs, length } = track;
    const repeats = Math.round(length / period);
    const legAt = (s: number) => {
      let [lo, hi] = [0, legs.length - 1];
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (legs[mid].start <= s) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };

    for (const walker of walkers) {
      // Draw in from the tail, then let out again behind: it only ever gives ground back.
      const pull = walker.draw * (0.5 - 0.5 * Math.cos((playhead + walker.phase) * Math.PI * 2));
      const size = (walker.head - walker.tail) * (1 - pull);
      for (let n = 0; n < repeats; n++) {
        const head = walker.head + n * period + travel * playhead;
        // Counting the track backwards turns the walker round.
        const begin = direction > 0 ? head - size : -head;
        let s = ((begin % length) + length) % length;
        let left = size;
        let k = legAt(s);
        while (left > 1e-6) {
          const { arc, start, reversed } = legs[k];
          const inArc = Math.max(0, s - start);
          const take = Math.min(left, arc.length - inArc);
          const from = reversed ? arc.to - (inArc + take) / arc.r : arc.from + inArc / arc.r;
          const list = pieces.get(arc) ?? [];
          if (take > 1e-6) {
            // How far behind the head this stretch begins and ends.
            const done = size - left;
            const near = direction > 0 ? size - done - take : done;
            const sleepers: number[] = [];
            for (let j = Math.ceil(near / SLEEPER_GAP); j * SLEEPER_GAP < near + take; j++) {
              const back = j * SLEEPER_GAP - near;
              const along = (direction > 0 ? take - back : back) / arc.r;
              sleepers.push(reversed ? from + take / arc.r - along : from + along);
            }
            list.push({ from, to: from + take / arc.r, walker, sleepers });
          }
          pieces.set(arc, list);
          left -= take;
          k = (k + 1) % legs.length;
          s = legs[k].start;
        }
      }
    }
  });
  return pieces;
}
