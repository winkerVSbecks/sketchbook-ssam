import Random from 'canvas-sketch-util/random';

/**
 * Layered (irregular) truchet whose arcs spiral, and nalee walkers that ride them. Pure geometry,
 * no canvas.
 *
 * Every length here is counted in lanes: one lane is 1 wide, and lanes cross the side of any tile
 * at 0.5, 1.5, 2.5... Because that spacing never changes, tiles of any size meet lane to lane.
 *
 * A tile carries layers of arcs round each of its four corners. The layers split every side
 * between its two corners, and how they split it differs from tile to tile. Nothing overlaps.
 *
 * Plain arcs leave a side at the layer they came in on, so round a shared corner they close into
 * rings, and a walker would be stuck in its layer. So one tile at each such corner steps its arcs:
 * layer 0 comes out as layer 1, 1 as 2, and so on. The rings turn into one spiral, and the lane
 * left over at the middle is the spiral's eye, where a track ends. A step is a straight one lane
 * long and then the same arc, so the lanes stay exactly parallel.
 */

export type Point = [number, number];

/** A straight or a circular piece of lane. `turn` is +1 or -1, the way the angle runs. */
export type Segment =
  | { kind: 'line'; from: Point; to: Point; length: number }
  | { kind: 'arc'; centre: Point; r: number; start: number; turn: 1 | -1; length: number };

/** What one lane does between two sides of a tile, or outside the cluster. */
export type Piece = { segments: Segment[]; ends: [Point, Point] };

/** One segment as a track passes through it. `start` is how far along the track it begins. */
export type Leg = { segment: Segment; start: number };
export type Track = { legs: Leg[]; length: number; closed: boolean };

export type Tile = {
  x: number;
  y: number;
  size: number;
  /** Lanes of each side that belong to the corner the side starts from. Sides run clockwise. */
  split: number[];
};

export type Pattern = {
  tiles: Tile[];
  tracks: Track[];
  bounds: [number, number, number, number];
};

export type PatternOptions = {
  seed: number;
  /** Units across the widest the cluster can be, before its lobes. */
  size: number;
  /** Lanes per unit. Even, so that every half circle can pair its lanes off. */
  lanes: number;
  /** Largest tile, in units. */
  maxTile: number;
  /** Without spirals every corner is left as rings. */
  spiral: boolean;
};

type Fan = { cx: number; cy: number; radius: number; from: number; to: number };
type Rng = typeof Random;
type Cell = [number, number];

const QUARTER = Math.PI / 2;
const TRIES = 400;
const DEALS = 80;
const key = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;

const makeFan = (cx: number, cy: number, radius: number, from: number, to: number): Fan => ({
  cx,
  cy,
  radius,
  from,
  to,
});

const arcPiece = (centre: Point, r: number, from: number, to: number): Piece => {
  const at = (a: number): Point => [centre[0] + r * Math.cos(a), centre[1] + r * Math.sin(a)];
  const turn = to > from ? 1 : -1;
  return {
    segments: [{ kind: 'arc', centre, r, start: from, turn, length: r * Math.abs(to - from) }],
    ends: [at(from), at(to)],
  };
};

/** The concentric lanes of a fan outside the cluster. */
const fanPieces = ({ cx, cy, radius, from, to }: Fan) =>
  Array.from({ length: radius }, (_, i) => arcPiece([cx, cy], i + 0.5, from, to));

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

/* Tiles ---------------------------------------------------------------------------------------- */

// Corners in order round the tile, and the direction of the side that leaves each one.
const CORNERS: Point[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const ALONG: Point[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Lanes that corner `k` holds on the side leaving it and on the side arriving at it. */
const held = (split: number[], lanes: number, k: number) => [
  split[k],
  lanes - split[(k + 3) % 4],
];

/** The lanes round one corner of a tile. */
function cornerPieces({ x, y, size, split }: Tile, k: number): Piece[] {
  const [out, back] = held(split, size, k);
  const corner: Point = [x + CORNERS[k][0] * size, y + CORNERS[k][1] * size];
  const u = ALONG[k];
  const v = ALONG[(k + 3) % 4].map((n) => -n) as Point;
  // The side with the spare lane is where the arcs arrive one layer further out.
  const [far, near] = out >= back ? [u, v] : [v, u];
  const step = Math.abs(out - back);
  const centre: Point = [corner[0] + far[0] * step, corner[1] + far[1] * step];
  const turn = near[0] * far[1] - near[1] * far[0] > 0 ? 1 : -1;
  const start = Math.atan2(near[1], near[0]);

  return Array.from({ length: Math.min(out, back) }, (_, i) => {
    const r = i + 0.5;
    const from: Point = [corner[0] + near[0] * r, corner[1] + near[1] * r];
    const to: Point = [from[0] + far[0] * step, from[1] + far[1] * step];
    const arc = arcPiece(centre, r, start, start + turn * QUARTER);
    if (step === 0) return arc;
    return {
      segments: [{ kind: 'line', from, to, length: step }, ...arc.segments],
      ends: [from, arc.ends[1]],
    };
  });
}

/** True when the layers round opposite corners keep clear of each other. */
function splitFits(split: number[], lanes: number) {
  const reach = (k: number, [px, py]: Point) => {
    const [out, back] = held(split, lanes, k);
    const u = ALONG[k];
    const v = ALONG[(k + 3) % 4];
    const [dx, dy] = [px - CORNERS[k][0] * lanes, py - CORNERS[k][1] * lanes];
    const along = [dx * u[0] + dy * u[1], -(dx * v[0] + dy * v[1])];
    const [far, near] = out >= back ? along : [along[1], along[0]];
    const step = Math.abs(out - back);
    return Math.hypot(Math.max(0, far - step), near) - Math.min(out, back);
  };
  const samples = Array.from({ length: lanes * 4 + 1 }, (_, i) => i / 4);
  return [0, 1].every((k) =>
    samples.every((x) =>
      samples.every((y) => Math.max(reach(k, [x, y]), reach(k + 2, [x, y])) > -0.02)
    )
  );
}

/** Every way to split the sides of a tile, listed by which of its corners step. */
const splitsBySize = new Map<number, Map<string, number[][]>>();
function splitsFor(lanes: number) {
  const known = splitsBySize.get(lanes);
  if (known) return known;
  const table = new Map<string, number[][]>();
  const least = Math.max(1, Math.floor(lanes * 0.25));
  const range = Array.from({ length: lanes - least * 2 + 1 }, (_, i) => least + i);
  for (const a of range) {
    for (const b of range) {
      for (const c of range) {
        for (const d of range) {
          const split = [a, b, c, d];
          const steps = split.map((_, k) => {
            const [out, back] = held(split, lanes, k);
            return Math.abs(out - back);
          });
          if (Math.max(...steps) > 1 || !splitFits(split, lanes)) continue;
          const name = steps.join('');
          table.set(name, [...(table.get(name) ?? []), split]);
        }
      }
    }
  }
  splitsBySize.set(lanes, table);
  return table;
}

type Square = { x: number; y: number; size: number };

/** How much of a full turn, 0 to 1, the layers make round each corner of the tiles. */
function turnsRound(squares: Square[], edge: Fan[]): Map<string, number> {
  const turns = new Map<string, number>();
  const add = (at: string, turn: number) => turns.set(at, (turns.get(at) ?? 0) + turn / (Math.PI * 2));
  squares.forEach(({ x, y, size }) =>
    CORNERS.forEach(([cx, cy]) => add(key(x + cx * size, y + cy * size), QUARTER))
  );
  edge.forEach((fan) => add(key(fan.cx, fan.cy), fan.to - fan.from));
  return turns;
}

/**
 * Chooses which corners step. A corner needs one step among the tiles round it, and steps come in
 * pairs: a tile can only step at an even number of its corners, or its sides would not add up.
 */
function dealSplits(rng: Rng, squares: Square[], turns: Map<string, number>, spiral: boolean): Tile[] {
  const turnAt = (corner: string) => turns.get(corner) ?? 0;
  // Layers that go all the way round make rings unless one tile steps.
  const needy = (corner: string) => turnAt(corner) > 0.99;
  const cornersOf = ({ x, y, size }: Square) =>
    CORNERS.map(([cx, cy]) => key(x + cx * size, y + cy * size));
  const stepped = new Set<string>();
  const steps = new Map(squares.map((square) => [square, [0, 0, 0, 0]]));

  if (spiral) {
    for (const wanted of [2, 1]) {
      for (const square of rng.shuffle(squares) as Square[]) {
        const marks = steps.get(square)!;
        const corners = cornersOf(square);
        const free = [0, 1, 2, 3].filter((k) => !marks[k] && !stepped.has(corners[k]));
        const open = rng.shuffle(free.filter((k) => needy(corners[k]))) as number[];
        // A spare corner ends a track too. Take one well inside before one on the outline.
        const rest = (rng.shuffle(free.filter((k) => !needy(corners[k]))) as number[]).sort(
          (a, b) => turnAt(corners[b]) - turnAt(corners[a])
        );
        // First pair up corners that both need a step, then spend a spare corner on the rest.
        if (open.length < wanted || open.length + rest.length < 2) continue;
        [...open, ...rest].slice(0, 2).forEach((k) => {
          marks[k] = 1;
          stepped.add(corners[k]);
        });
      }
    }
  }

  return squares.map((square) => {
    const table = splitsFor(square.size);
    const marks = steps.get(square)!.join('');
    return { ...square, split: rng.pick(table.get(marks) ?? table.get('0000')!) as number[] };
  });
}

/** Follows each lane from piece to piece, to its two ends or back to where it began. */
export function traceTracks(pieces: Piece[]): Track[] {
  const meeting = new Map<string, Piece[]>();
  pieces.forEach((piece) =>
    piece.ends.forEach((end) => {
      const at = key(...end);
      meeting.set(at, [...(meeting.get(at) ?? []), piece]);
    })
  );
  const loose = pieces.filter((piece) =>
    piece.ends.some((end) => meeting.get(key(...end))!.length === 1)
  );

  const seen = new Set<Piece>();
  // Tracks with ends first, each from one of its ends. What is left over is closed.
  return [...loose, ...pieces].flatMap((first) => {
    if (seen.has(first)) return [];
    const [head, tail] = first.ends.map((end) => key(...end));
    const isEnd = (at: string) => meeting.get(at)!.length === 1;
    const begin = !isEnd(head) && isEnd(tail) ? tail : head;
    const legs: Leg[] = [];
    let length = 0;
    let piece: Piece | undefined = first;
    let entry = begin;
    while (piece && !seen.has(piece)) {
      const now: Piece = piece;
      seen.add(now);
      const [a, b] = now.ends.map((end) => key(...end));
      const forward = entry === a;
      const run = forward ? now.segments : [...now.segments].reverse().map(flip);
      run.forEach((segment) => {
        legs.push({ segment, start: length });
        length += segment.length;
      });
      entry = forward ? b : a;
      piece = meeting.get(entry)!.find((other) => other !== now);
    }
    return [{ legs, length, closed: !isEnd(begin) }];
  });
}

const flip = (segment: Segment): Segment =>
  segment.kind === 'line'
    ? { ...segment, from: segment.to, to: segment.from }
    : {
        ...segment,
        start: segment.start + (segment.turn * segment.length) / segment.r,
        turn: segment.turn === 1 ? -1 : 1,
      };

export function makePattern(options: PatternOptions): Pattern {
  const { seed, size, lanes, maxTile, spiral } = options;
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

  // Cut and deal several times and keep the one that leaves the fewest closed tracks.
  const outside = edge.flatMap(fanPieces);
  let best: { tiles: Tile[]; tracks: Track[]; closed: number } | undefined;
  for (let i = 0; i < DEALS && !(best?.closed === 0); i++) {
    const squares = makeTiles(rng, region, size, maxTile).map((tile) => ({
      x: tile.x * lanes,
      y: tile.y * lanes,
      size: tile.size * lanes,
    }));
    const tiles = dealSplits(rng, squares, turnsRound(squares, edge), spiral);
    const inside = tiles.flatMap((tile) => [0, 1, 2, 3].flatMap((k) => cornerPieces(tile, k)));
    const tracks = traceTracks([...outside, ...inside]);
    const closed = tracks.filter((track) => track.closed).length;
    if (!best || (spiral && closed < best.closed)) best = { tiles, tracks, closed };
    if (!spiral) break;
  }

  const points = edge.flatMap((fan) => {
    const angles = [fan.from, (fan.from + fan.to) / 2, fan.to];
    return angles.map((a) => [fan.cx + fan.radius * Math.cos(a), fan.cy + fan.radius * Math.sin(a)]);
  });
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return {
    tiles: best!.tiles,
    tracks: best!.tracks,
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
  /**
   * How far everything moves in one loop: whole periods, so the end meets the start. Where a track
   * has ends, walkers come out of one eye and wind into the other.
   */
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

const LONGEST = 70;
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
    // A closed track has to hold a whole number of periods. One with ends can take any.
    const repeats = Math.max(1, Math.round(track.length / distance));
    const period = track.closed ? track.length / repeats : distance;
    const travel = period * Math.max(1, Math.round(distance / period));
    const count = Math.max(3, Math.round(period));
    const cell = period / count;
    const claimed = new Set<number>();
    const at = (i: number) => ((i % count) + count) % count;
    const isFree = (i: number) => !claimed.has(at(i));

    type Claim = { start: number; cells: number; limit: number; alive: boolean };
    const bodies: Claim[] = [];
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

/** A walker as it lies now: a run of `size` lanes along the track, head first if `ahead`. */
export type Body = { track: Track; from: number; to: number; walker: Walker; ahead: boolean };

/** Where every walker is at this moment of the loop. On a closed track `to` can pass the join. */
export function placeWalkers(rides: Ride[], playhead: number): Body[] {
  return rides.flatMap(({ track, period, travel, direction, walkers }) => {
    const { length, closed } = track;
    const ahead = direction > 0;
    return walkers.flatMap((walker) => {
      // Draw in from the tail, then let out again behind: it only ever gives ground back.
      const pull = walker.draw * (0.5 - 0.5 * Math.cos((playhead + walker.phase) * Math.PI * 2));
      const size = (walker.head - walker.tail) * (1 - pull);
      const head = walker.head + travel * playhead;
      // Counting the track backwards turns the walker round.
      const base = ahead ? head - size : -head;
      const first = ((base % period) + period) % period;
      if (closed) {
        return Array.from({ length: Math.round(length / period) }, (_, n) => {
          const from = first + n * period;
          return { track, from, to: from + size, walker, ahead };
        });
      }
      const bodies: Body[] = [];
      for (let from = first - period; from < length; from += period) {
        const body = { track, from: Math.max(0, from), to: Math.min(length, from + size) };
        if (body.to - body.from > 1e-3) bodies.push({ ...body, walker, ahead });
      }
      return bodies;
    });
  });
}

/** The pieces of track between two distances, as segments cut to fit. */
export function cut({ legs, length }: Track, from: number, to: number): Segment[] {
  const out: Segment[] = [];
  for (let lap = Math.floor(from / length) * length; lap < to; lap += length) {
    let [lo, hi] = [0, legs.length - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (legs[mid].start + lap <= from) lo = mid;
      else hi = mid - 1;
    }
    for (let k = lo; k < legs.length && legs[k].start + lap < to; k++) {
      const { segment, start } = legs[k];
      const a = Math.max(0, from - lap - start);
      const b = Math.min(segment.length, to - lap - start);
      if (b - a > 1e-9) out.push(slice(segment, a, b));
    }
  }
  return out;
}

const slice = (segment: Segment, a: number, b: number): Segment => {
  if (segment.kind === 'arc') {
    const start = segment.start + (segment.turn * a) / segment.r;
    return { ...segment, start, length: b - a };
  }
  const at = (d: number): Point => {
    const t = d / segment.length;
    const [p, q] = [segment.from, segment.to];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  };
  return { ...segment, from: at(a), to: at(b), length: b - a };
};

/** Place and heading at the start of a segment, or at its end. */
export function poseAt(segment: Segment, end: boolean): { point: Point; heading: Point } {
  if (segment.kind === 'line') {
    const { from, to, length } = segment;
    return {
      point: end ? to : from,
      heading: [(to[0] - from[0]) / length, (to[1] - from[1]) / length],
    };
  }
  const { centre, r, start, turn, length } = segment;
  const angle = start + (end ? (turn * length) / r : 0);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { point: [centre[0] + r * cos, centre[1] + r * sin], heading: [-sin * turn, cos * turn] };
}
