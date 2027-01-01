import Random from 'canvas-sketch-util/random';

/**
 * Rectangles on a strict grid, laid in pairs: every one has a twin turned half way round the
 * centre. Each then steps off the grid diagonally, and the long edge it came from stays behind
 * as a bar. All measures are in grid cells, from the centre.
 */
export type Paint = 'light' | 'slate' | 'black' | 'red';

export interface Block {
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

const twin = (b: Block): Block => ({ ...b, x: -b.x - b.w, y: -b.y - b.h, sx: -b.sx, sy: -b.sy });

function propose(): Block[] {
  let pair = 0;
  const block = (x: number, y: number, w: number, h: number, paint: Paint): Block => {
    const along = h > w * 1.5 && Random.chance(0.75) ? 'y' : 'x';
    const trim = along === 'y' ? Math.round(h / 3) : w > 2 ? 1 : 0;
    return { x, y, w, h, paint, sx: Random.sign(), sy: Random.sign(), along, trim, pair: pair++ };
  };

  // The spine is its own twin, so it has nowhere to go.
  const spine = { ...block(0, 0, 2 * int(1, 2), 2 * int(3, 4), 'light'), sx: 0, sy: 0 };
  spine.x = -spine.w / 2;
  spine.y = -spine.h / 2;

  // Back to front, working in from the ends, each pair taller than the one behind it.
  const end = int(5, COLS);
  const wing = block(-end, 0, 2, int(4, 5), 'light');
  wing.y = -int(1, wing.h - 1);
  const arm = block(-end + 1, 0, int(2, 3), int(5, 7), 'slate');
  arm.y = -int(2, arm.h - 1);
  const wall = block(-end + 2, 0, int(2, 3), int(6, 7), 'light');
  wall.y = -int(3, wall.h);
  const red = block(-int(1, 3), 0, 2, int(6, 8), 'red');
  red.y = -int(2, red.h - 1);

  // Two pairs of equal blocks in front, one a slate and the other a black.
  const [w, h] = [2, int(5, 6)];
  const fronts = Random.shuffle(['slate', 'black']).map((paint: Paint) =>
    block(int(-5, 3), -int(h - 1, ROWS - 1), w, h, paint),
  );
  const middle = Random.shuffle([arm, wall, red]);
  return [wing, ...middle, ...fronts].reduce(
    (all, b, i) => {
      b.pair = i + 1;
      return [...all, b, twin(b)];
    },
    [{ ...spine, pair: 0 }],
  );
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
  const visible = blocks.map(() => 0);
  let paint = 0;
  const top: number[][] = [];
  for (let y = -ROWS; y < ROWS; y++) {
    const row: number[] = [];
    for (let x = -COLS; x < COLS; x++) {
      const i = seen(blocks, x, y);
      row.push(i);
      if (i >= 0) {
        visible[i]++;
        paint++;
      }
    }
    top.push(row);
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

export function compose(seed: number) {
  // Not the bare number: this generator repeats short seeds, so 1 and 11 would match.
  Random.setSeed(`slip-${seed}`);
  for (let tries = 1; tries <= 5_000_000; tries++) {
    const blocks = propose();
    if (holds(blocks)) return { blocks, tries };
  }
  throw new Error(`Seed ${seed} found no composition`);
}

/** The bar a block leaves after moving dx, dy pixels, as x, y, w, h in pixels. */
export function barOf(b: Block, dx: number, dy: number): [number, number, number, number] {
  const [cw, ch] = CELL;
  const [from, to] = span(b);
  return b.along === 'y'
    ? [b.sx > 0 ? b.x * cw : (b.x + b.w) * cw - dx, from * ch, dx, (to - from) * ch]
    : [from * cw, b.sy > 0 ? b.y * ch : (b.y + b.h) * ch - dy, (to - from) * cw, dy];
}
