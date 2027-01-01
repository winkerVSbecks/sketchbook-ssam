import Random from 'canvas-sketch-util/random';

/**
 * Rectangles on a strict grid, laid in pairs: every one has a twin turned half way round the
 * centre. Each then steps off the grid diagonally, and the long edge it came from stays behind
 * as a bar. All measures are in grid cells, from the centre.
 */
export type Paint = 'light' | 'slate' | 'black' | 'red';

export interface Block {
  part: Part;
  x: number;
  y: number;
  w: number;
  h: number;
  paint: Paint;
  /** Which way it steps, -1 or 1 on each axis. 0, 0 stays on the grid. */
  sx: number;
  sy: number;
  /** The bar follows the edge it leaves along this axis, and stops `trim` cells short. */
  along: 'x' | 'y';
  trim: number;
  /** Twins share a pair, and move together. Counted from the back. */
  pair: number;
}

/** The grid reaches this many columns and rows either side of the centre. */
export const COLS = 7;
export const ROWS = 8;

/** One cell and one step, in pixels. Blocks are two cells wide and five or six tall. */
export const CELL = [64, 44];
export const STEP = 12;

const int = (from: number, to: number) => Random.rangeFloor(from, to + 1);

/** Which rectangle it is, so it can be followed from one composition to the next. */
export type Part = 'spine' | 'wing' | 'arm' | 'wall' | 'red' | 'slate' | 'black';

const twin = (b: Block): Block => ({ ...b, x: -b.x - b.w, y: -b.y - b.h, sx: -b.sx, sy: -b.sy });

/** `order` is the parts from back to front. Without one, it is drawn too. */
function propose(order?: Part[]): Block[] {
  const block = (
    part: Part,
    x: number,
    y: number,
    w: number,
    h: number,
    paint: Paint,
  ): Block => {
    const along = h > w * 1.5 && Random.chance(0.75) ? 'y' : 'x';
    const trim = along === 'y' ? Math.round(h / 3) : w > 2 ? 1 : 0;
    const [sx, sy] = [Random.sign(), Random.sign()];
    return { part, x, y, w, h, paint, sx, sy, along, trim, pair: 0 };
  };

  // The spine is its own twin, so it has nowhere to go.
  const spine = { ...block('spine', 0, 0, 2 * int(1, 2), 2 * int(3, 4), 'light'), sx: 0, sy: 0 };
  spine.x = -spine.w / 2;
  spine.y = -spine.h / 2;

  // Back to front, working in from the ends, each pair taller than the one behind it.
  const end = int(5, COLS);
  const wing = block('wing', -end, 0, 2, int(4, 5), 'light');
  wing.y = -int(1, wing.h - 1);
  const arm = block('arm', -end + 1, 0, int(2, 3), int(5, 7), 'slate');
  arm.y = -int(2, arm.h - 1);
  const wall = block('wall', -end + 2, 0, int(2, 3), int(6, 7), 'light');
  wall.y = -int(3, wall.h);
  const red = block('red', -int(1, 3), 0, 2, int(6, 8), 'red');
  red.y = -int(2, red.h - 1);

  // Two pairs of equal blocks in front, one a slate and the other a black.
  const [w, h] = [2, int(5, 6)];
  const front = (part: 'slate' | 'black') => {
    const b = block(part, int(-5, 3), -int(h - 1, ROWS - 1), w, h, part);
    // The first of a pair is the one on top, so twins pass over and under each other.
    return b.y * 2 + b.h > 0 ? twin(b) : b;
  };
  const isFront = (part: Part) => part === 'slate' || part === 'black';
  const fronts: ('slate' | 'black')[] = Random.shuffle(['slate', 'black']);
  const [lower, upper] = (order?.filter(isFront) as typeof fronts | undefined) ?? fronts;
  const faces = { [lower]: front(lower), [upper]: front(upper) } as Record<typeof lower, Block>;

  const middle = Random.shuffle([arm, wall, red]);
  const parts: Record<Part, Block> = { spine, wing, arm, wall, red, ...faces };
  const stack: Block[] = order
    ? order.map((part) => parts[part])
    : [spine, wing, ...middle, faces[lower], faces[upper]];
  return stack.flatMap((b, pair) => {
    b.pair = pair;
    return pair ? [b, twin(b)] : [b];
  });
}

const covers = (b: Block, x: number, y: number) =>
  x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;

/** The block seen in a cell, looking no higher than `below`. -1 is bare paper. */
const seen = (blocks: Block[], x: number, y: number, below = blocks.length) => {
  for (let i = below - 1; i >= 0; i--) if (covers(blocks[i], x, y)) return i;
  return -1;
};

/** How many cells of a block's bar will read as a bar: paint under it, paint beside it. */
function barCells(blocks: Block[], i: number) {
  const b = blocks[i];
  let count = 0;
  const [from, to] = span(b);
  for (let k = from; k < to; k++) {
    const [x, y] =
      b.along === 'y'
        ? [b.sx > 0 ? b.x : b.x + b.w - 1, k]
        : [k, b.sy > 0 ? b.y : b.y + b.h - 1];
    const [nx, ny] = b.along === 'y' ? [x - b.sx, y] : [x, y - b.sy];
    const under = seen(blocks, x, y, i);
    if (under >= 0 && seen(blocks, x, y) === i && seen(blocks, nx, ny) === under) count++;
  }
  return count;
}

/** Where a bar runs, in whole cells: from the corner the block left, to `trim` short. */
function span(b: Block): [number, number] {
  const [start, size, step] = b.along === 'y' ? [b.y, b.h, b.sy] : [b.x, b.w, b.sx];
  return step > 0 ? [start, start + size - b.trim] : [start + b.trim, start + size];
}

function holds(blocks: Block[]) {
  const top = Array.from({ length: ROWS * 2 }, () => new Array<number>(COLS * 2).fill(-1));
  blocks.forEach((b, i) => {
    for (let y = b.y + ROWS; y < b.y + b.h + ROWS; y++) {
      for (let x = b.x + COLS; x < b.x + b.w + COLS; x++) top[y][x] = i;
    }
  });
  const visible = blocks.map(() => 0);
  let paint = 0;
  for (const row of top) {
    for (const i of row) {
      if (i < 0) continue;
      visible[i]++;
      paint++;
    }
  }

  // Every rectangle shows enough of itself to be read as one.
  // The ones in front, the last four, show at least half.
  for (let i = 1; i < blocks.length; i += 2) {
    const least = i >= blocks.length - 4 ? 0.5 : 0.35;
    if (visible[i] < Math.max(4, blocks[i].w * blocks[i].h * least)) return false;
  }
  if (visible[0] < 4) return false;

  // Two blocks of one paint never touch, or they would read as a single shape.
  for (let y = 0; y < top.length; y++) {
    for (let x = 0; x < top[y].length; x++) {
      const a = top[y][x];
      for (const b of [top[y][x + 1], top[y + 1]?.[x]]) {
        if (a < 0 || b === undefined || b < 0 || a === b) continue;
        if (blocks[a].paint === blocks[b].paint) return false;
      }
    }
  }

  const red = blocks.reduce((n, b, i) => n + (b.paint === 'red' ? visible[i] : 0), 0) / paint;
  if (red < 0.13 || red > 0.26) return false;

  // At least three pairs leave a bar that shows, running both ways, one of them in front.
  const bars = blocks.map((b, i) => (i % 2 && b.sx ? { b, n: barCells(blocks, i) } : null));
  const good = bars.filter((bar) => bar && bar.n >= (bar.b.along === 'y' ? 3 : 2));
  if (good.length < 3) return false;
  if (new Set(good.map((bar) => bar!.b.along)).size < 2) return false;
  return good.some((bar) => bar!.b.pair >= blocks[blocks.length - 1].pair - 1) && settles(blocks);
}

/** Off the grid: no slivers of paint where two edges were flush, and still one piece. */
function settles(blocks: Block[]) {
  const unit = 4;
  const [W, H] = [(COLS * 2 * CELL[0]) / unit + 8, (ROWS * 2 * CELL[1]) / unit + 8];
  const ids = new Int8Array(W * H).fill(-1);
  const fill = (x: number, y: number, w: number, h: number, id: number) => {
    const [x0, y0] = [Math.round(x / unit) + W / 2, Math.round(y / unit) + H / 2];
    for (let j = y0; j < y0 + Math.round(h / unit); j++) {
      ids.fill(id, j * W + x0, j * W + x0 + Math.round(w / unit));
    }
  };
  blocks.forEach((b, i) => {
    const [x, y, w, h] = barOf(b, b.sx ? STEP : 0, b.sy ? STEP : 0);
    fill(x, y, w, h, -1);
    fill(b.x * CELL[0] + b.sx * STEP, b.y * CELL[1] + b.sy * STEP, b.w * CELL[0], b.h * CELL[1], i);
  });

  const thin = (STEP * 2) / unit;
  let slivers = 0;
  const scan = (lines: number, length: number, at: (line: number, k: number) => number) => {
    for (let line = 0; line < lines; line++) {
      for (let k = 1, start = 0; k <= length; k++) {
        if (k < length && ids[at(line, k)] === ids[at(line, start)]) continue;
        if (ids[at(line, start)] >= 0 && k - start <= thin) slivers++;
        start = k;
      }
    }
  };
  scan(H, W, (line, k) => line * W + k);
  scan(W, H, (line, k) => k * W + line);
  if (slivers) return false;

  const queue = [ids.findIndex((id) => id >= 0)];
  const reached = new Uint8Array(W * H);
  reached[queue[0]] = 1;
  let count = 1;
  while (queue.length) {
    const at = queue.pop()!;
    for (const next of [at - 1, at + 1, at - W, at + W]) {
      if (reached[next] || !(ids[next] >= 0)) continue;
      reached[next] = 1;
      count++;
      queue.push(next);
    }
  }
  return count === ids.reduce((n, id) => n + (id >= 0 ? 1 : 0), 0);
}

/** One composition, off the grid by its `sx` and `sy`. The same seed gives the same one. */
export function compose(seed: number | string, order?: Part[]) {
  // Not the bare number: this generator repeats short seeds, so 1 and 11 would match.
  Random.setSeed(`slip-${seed}`);
  for (let tries = 1; tries <= 5_000_000; tries++) {
    const blocks = propose(order);
    if (holds(blocks)) return blocks;
  }
  throw new Error(`Seed ${seed} found no composition`);
}

const clamp = (t: number) => Math.min(1, Math.max(0, t));
/** Eased progress of `t` from `from` to `to`, both shares of the time at one stop. */
const ease = (t: number, from: number, to: number) => {
  const u = clamp((t - from) / (to - from));
  return u < 0.5 ? 8 * u ** 4 : 1 - 8 * (1 - u) ** 4;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A block part of the way from one stop to the next, and how far off the grid it is, 0 to 1.
 * It holds, locks, goes across, goes up or down, and steps off. It is only ever off the grid at
 * a stop, so the bars open and close where they belong.
 */
export function travel(from: Block, to: Block, time: number, last: number): [Block, number] {
  const t = time - (0.03 * from.pair) / last;
  const [across, along] = [ease(t, 0.5, 0.74), ease(t, 0.6, 0.86)];
  const at = {
    ...(t < 0.68 ? from : to),
    x: mix(from.x, to.x, across),
    w: mix(from.w, to.w, across),
    y: mix(from.y, to.y, along),
    h: mix(from.h, to.h, along),
  };
  return [at, 1 - ease(t, 0.4, 0.5) + ease(t, 0.86, 0.97)];
}

/** Whether twins stay clear of each other on the way, or one paint would melt into a lump. */
function clear(from: Block[], to: Block[]) {
  const last = from[from.length - 1].pair;
  for (let time = 0.5; time < 0.9; time += 0.01) {
    for (let i = 1; i < from.length; i += 2) {
      const [b] = travel(from[i], to[i], time, last);
      // The twin is the same block turned round the centre, so this is enough to compare them.
      if (Math.abs(b.x * 2 + b.w) < b.w && Math.abs(b.y * 2 + b.h) < b.h) return false;
    }
  }
  return true;
}

/**
 * Compositions to travel between, the first being `compose(seed)`, and round to it again. They
 * share its order from back to front, so nothing has to jump over anything else on the way.
 */
export function journey(seed: number, stops: number): Block[][] {
  const first = compose(seed);
  const order = first.filter((_, i) => i === 0 || i % 2).map((b) => b.part);
  const found = [first];
  for (let tries = 1; found.length < stops; tries++) {
    const next = compose(`${seed}-${tries}`, order);
    const round = found.length < stops - 1 || clear(next, first);
    if (round && clear(found[found.length - 1], next)) found.push(next);
  }
  return found;
}

/** The bar a block leaves after moving dx, dy pixels, as x, y, w, h in pixels. */
export function barOf(b: Block, dx: number, dy: number): [number, number, number, number] {
  const [cw, ch] = CELL;
  const [from, to] = span(b);
  return b.along === 'y'
    ? [b.sx > 0 ? b.x * cw : (b.x + b.w) * cw - dx, from * ch, dx, (to - from) * ch]
    : [from * cw, b.sy > 0 ? b.y * ch : (b.y + b.h) * ch - dy, (to - from) * cw, dy];
}
