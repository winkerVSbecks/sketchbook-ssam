import Random from 'canvas-sketch-util/random';
import type { Stroke, Vec2 } from '../city-map/packing';

// Takes strokes out of a packed city and lets the wind carry them off. Every stroke blown away was
// in the city, and it lands only where it touches no other: none are added, and any that find no
// room before the edge of the paper are gone. Only a trail repeats a stroke, along its way.

/**
 * A stroke or a ring that the wind has or hasn't moved. `blown` is how far, 0 to stay. `trail` tells
 * which strokes are one stroke seen again and again.
 */
export type Piece = {
  points: Vec2[];
  kind: Stroke['kind'] | 'ring';
  blown: number;
  trail?: number;
};

/**
 * Where blown strokes end up: 'spread' along the way, each leaving a 'trail' of itself to the edge of
 * the paper, or in a 'drift' piled against the edge of the grid.
 */
export type Landing = 'spread' | 'trail' | 'drift';

export type WearOptions = {
  size: number;
  /** Distance to keep between the middles of neighbouring strokes. */
  pitch: number;
  outline: Vec2[][];
  /** Direction of the wind at a place, in radians. */
  windAt: (at: Vec2) => number;
  /** Direction that the city wears away in. */
  towards: number;
  /** Share of the city's depth that the wind reaches into, from the side it leaves by. */
  reach: number;
  /** Share of the depth over which the city goes from whole to gone. */
  fray: number;
  /** How unevenly it wears, as a share of the depth, and the width of a gust. */
  gusts: number;
  gustWidth: number;
  /** How far strokes fly, from those that barely leave to those that go furthest. */
  flight: number;
  /** How well streets hold on compared with what fills the blocks. From 1 they hardly break. */
  hold: number;
  /** Distance over which a stroke swings round to the wind. */
  swing: number;
  landing: Landing;
  /** Share of the blown strokes that reach the drift. */
  piled: number;
  /** How far inside the paper the drift piles up. */
  wall: number;
};

const STEP = 2;

/** Points an even distance apart along a line. */
export function resample(points: Vec2[], spacing = STEP): Vec2[] {
  const even: Vec2[] = [points[0]];
  let left = spacing;
  for (let i = 1; i < points.length; i++) {
    let [x, y] = points[i - 1];
    const [bx, by] = points[i];
    let length = Math.hypot(bx - x, by - y);
    while (length >= left) {
      const t = left / length;
      [x, y] = [x + (bx - x) * t, y + (by - y) * t];
      even.push([x, y]);
      length -= left;
      left = spacing;
    }
    left -= length;
  }
  return even;
}

/** Remembers places, and tells whether another is at least `distance` from all of them. */
export function createRoom(distance: number) {
  const taken = new Map<number, Vec2[]>();
  const keyOf = (column: number, row: number) => row * 100_003 + column;
  const cellOf = (value: number) => Math.floor(value / distance);
  return {
    take(at: Vec2) {
      const key = keyOf(cellOf(at[0]), cellOf(at[1]));
      const cell = taken.get(key);
      if (cell) cell.push(at);
      else taken.set(key, [at]);
    },
    isFree([x, y]: Vec2) {
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const other of taken.get(keyOf(cellOf(x) + i, cellOf(y) + j)) ?? [])
            if (Math.hypot(other[0] - x, other[1] - y) < distance) return false;
      return true;
    },
  };
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
const headingOf = ([ax, ay]: Vec2, [bx, by]: Vec2) => Math.atan2(by - ay, bx - ax);
/** An angle between two undirected lines, at most a quarter turn either way. */
const between = (angle: number) => angle - Math.PI * Math.round(angle / Math.PI);

export function wear(strokes: Stroke[], rings: Vec2[], options: WearOptions) {
  const { size, pitch, outline, windAt, towards, reach, fray, gusts, gustWidth, flight } = options;
  const [cos, sin] = [Math.cos(towards), Math.sin(towards)];
  const depths = outline.flat().map(([x, y]) => x * cos + y * sin);
  const [front, back] = [Math.min(...depths), Math.max(...depths)];

  /** How loose the city is at a place: 0 and below is whole, 1 and above is gone. */
  function loose([x, y]: Vec2) {
    const along = (x * cos + y * sin - front) / (back - front);
    const across = (y * cos - x * sin) / gustWidth;
    // Gusts are long and narrow: they change quickly across the wind and slowly along it.
    const gust =
      Random.noise2D(across, along * 0.8) + 0.5 * Random.noise2D(across * 2.7 + 40, along * 2);
    return (along - (1 - reach) + gust * gusts) / fray;
  }

  const still: Piece[] = [];
  const loosened: { points: Vec2[]; kind: Piece['kind']; by: number }[] = [];

  for (const { points, kind } of strokes) {
    if (kind === 'fill') {
      const middle = points[0].map((v, i) => (v + points[1][i]) / 2) as Vec2;
      const by = loose(middle);
      if (Random.value() < smooth(by)) loosened.push({ points, kind, by });
      else still.push({ points, kind, blown: 0 });
      continue;
    }
    // A street breaks up, and the parts that hold on stay whole.
    let kept: Vec2[] = [];
    const keep = () => {
      if (kept.length > pitch) still.push({ points: kept, kind, blown: 0 });
      kept = [];
    };
    for (let start = 0; start < points.length - 1;) {
      const length = Math.round(pitch * Random.range(3, 11));
      const end = points.length - start < length + pitch * 3 ? points.length : start + length;
      const part = points.slice(start, end);
      const by = loose(part[Math.floor(part.length / 2)]) - options.hold;
      if (Random.value() < smooth(by)) {
        keep();
        // Leaves the gap that separates any two strokes.
        loosened.push({
          points: part.slice(0, Math.max(2, part.length - Math.ceil(pitch))),
          kind,
          by,
        });
      } else kept.push(...part);
      start = end;
    }
    keep();
  }

  const room = createRoom(pitch);
  const spots: Piece[] = [];
  for (const at of rings) {
    const by = loose(at);
    if (Random.value() < smooth(by)) loosened.push({ points: [at], kind: 'ring', by });
    else spots.push({ points: [at], kind: 'ring', blown: 0 });
  }
  const around = ([x, y]: Vec2): Vec2[] =>
    Array.from({ length: 12 }, (_, i) => {
      const angle = (i / 12) * Math.PI * 2;
      return [x + Math.cos(angle) * pitch * 0.9, y + Math.sin(angle) * pitch * 0.9];
    });
  still.forEach(({ points }) => {
    resample(points).forEach(room.take);
    room.take(points.at(-1)!);
  });
  spots.forEach(({ points }) => around(points[0]).forEach(room.take));

  const move = ([x, y]: Vec2, angle: number, distance: number): Vec2 => [
    x + Math.cos(angle) * distance,
    y + Math.sin(angle) * distance,
  ];

  /** The stroke with its middle somewhere else, turned and straightened towards the wind. */
  function settle(shape: number[], middle: Vec2, blown: number): Vec2[] {
    const stiff = Math.exp(-blown / options.swing);
    const half = Math.floor(shape.length / 2);
    const ahead: Vec2[] = [middle];
    for (let i = half; i < shape.length; i++) {
      const at = ahead[ahead.length - 1];
      ahead.push(move(at, windAt(at) + shape[i] * stiff, STEP));
    }
    const behind: Vec2[] = [middle];
    for (let i = half - 1; i >= 0; i--) {
      const at = behind[behind.length - 1];
      behind.push(move(at, windAt(at) + shape[i] * stiff, -STEP));
    }
    return [...behind.slice(1).reverse(), ...ahead];
  }

  let gone = 0;
  let trails = 0;
  // Those that go least first, so that they take the places others have left.
  loosened.sort((a, b) => a.by - b.by);
  for (const { points, kind, by } of loosened) {
    const line = kind === 'ring' ? points : resample(points);
    if (kind !== 'ring' && line.length < 3) continue;
    let at = line[Math.floor(line.length / 2)];
    const facing = windAt(at);
    const headings = line.slice(1).map((to, i) => headingOf(line[i], to));
    // Relative to the wind, without turning any stroke end over end.
    const first = headings.length ? between(headings[0] - facing) : 0;
    const shape = headings.map((heading) => {
      const turn = heading - headings[0];
      return first + Math.atan2(Math.sin(turn), Math.cos(turn));
    });

    // Most land soon and a few go a long way, so the stream thins out by itself.
    const wanted = flight * Math.max(0, by) ** 1.3 * -Math.log(1 - Random.value() * 0.98) * 0.5;
    const piles = options.landing === 'drift' && Random.chance(options.piled);
    const edge = options.landing === 'drift' ? options.wall : -40;
    const isInside = ([x, y]: Vec2) => x > edge && y > edge && x < size - edge && y < size - edge;
    const put = (body: Vec2[], blown: number, trail?: number) => {
      (kind === 'ring' ? around(body[0]) : body).forEach(room.take);
      (kind === 'ring' ? spots : still).push({ points: body, kind, blown, trail });
    };
    const land = (from: Vec2, blown: number, turn = 0) => {
      const body =
        kind === 'ring'
          ? [from]
          : settle(turn ? shape.map((angle) => angle + turn) : shape, from, blown);
      const taken = kind === 'ring' ? around(from) : body;
      if (!taken.every(room.isFree) || (options.landing === 'drift' && !taken.every(isInside)))
        return undefined;
      return body;
    };

    let blown = 0;
    let landed = false;
    const way: Vec2[] = [];
    while (isInside(at)) {
      if (piles) way.push(at);
      else if (blown >= (options.landing === 'trail' ? 0 : wanted)) {
        const body = land(at, blown);
        if (body) {
          put(body, blown, options.landing === 'trail' ? trails : undefined);
          landed = true;
          if (options.landing !== 'trail' || kind === 'ring') break;
        }
      }
      at = move(at, windAt(at), STEP);
      blown += STEP;
    }
    // The drift grows from the edge back towards the city.
    for (let i = way.length - 1; i > 0 && !landed; i--) {
      // What doesn't fit as it is may fit lying across.
      const body = land(way[i], i * STEP) ?? land(way[i], i * STEP, Math.PI / 2);
      if (!body) continue;
      put(body, i * STEP);
      landed = true;
    }
    trails++;
    if (!landed) gone++;
  }
  return { strokes: still, rings: spots, gone };
}
