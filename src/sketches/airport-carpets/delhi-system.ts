/**
 * The old Delhi Terminal 3 corridor carpet as a system. The output is a point paper: one yarn per
 * tuft, on a tile that wraps on both axes, the way a carpet is drawn for the loom.
 *
 * Rules, read off a photo of the floor flattened to a plan:
 * 1. Rectangles pack the tile with no gaps, wider than tall, like loose brickwork.
 * 2. Most are cream or striped. Stripes are counted from the tile, not the block, so they run on
 *    from one block to the next. Where stripes cross, the yarn steps darker: that makes the plaid.
 * 3. A few blocks, spread out, are dark. Most have one corner sliced off, long and shallow, with
 *    a paler cloth showing in the slice.
 * 4. Crimson and yellow only ever run along a whole edge: thick when upright, thin when level.
 */
export const W = 384;
export const H = 480;
/** Block edges sit on multiples of this many tufts. */
const CELL = 4;
/** The thinnest block allowed, in tufts. */
export const SLIVER = 12;
const COLS = W / CELL;
const ROWS = H / CELL;

/** Yarns, pale to dark, then the two accents. */
export const YARNS = ['cream', 'sand', 'camel', 'tan', 'rust', 'brown', 'umber', 'crimson', 'yellow'] as const;
const [CREAM, SAND, CAMEL, TAN, RUST, BROWN, UMBER, CRIMSON, YELLOW] = YARNS.map((_, i) => i);

export type Cloth = 'plain' | 'plainSand' | 'ticks' | 'bars' | 'rules' | 'wash' | 'posts';
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface Block {
  /** In tufts. x + w and y + h can pass the tile's edge, where they wrap. */
  x: number;
  y: number;
  w: number;
  h: number;
  cloth: Cloth;
  /** Darker strips crossing the cloth, in tufts from the block's corner. */
  bands: { across: boolean; at: number; size: number }[];
  /** Thin dark lines along the foot of the block. */
  footing: 0 | 1 | 2;
  dark?: { cut?: { corner: Corner; run: number; rise: number }; reddenFrom: number };
  accent?: { yarn: 'crimson' | 'yellow'; side: Side };
}

export interface Rules {
  /** Dark blocks per tile. */
  dark: number;
  /** Accent lines per tile, of each colour. */
  accents: number;
  /** Chance that a dark block has a corner sliced off. */
  sliced: number;
}
export const RULES: Rules = { dark: 13, accents: 8, sliced: 0.75 };

type Rng = () => number;

export function makeRng(seed: number): Rng {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A steady random number for a place, 0 to 1. */
export function hash(x: number, y: number, k = 0): number {
  let h = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(k + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T>(rng: Rng, from: readonly T[]): T => from[Math.floor(rng() * from.length)];

export function weave(seed: number, rules: Partial<Rules> = {}) {
  const { dark, accents, sliced } = { ...RULES, ...rules };
  const rng = makeRng(seed);
  // Closing the tile up can leave a sliver. Those packings are thrown away.
  let blocks = pack(rng);
  while (blocks.some((b) => b.w < SLIVER || b.h < SLIVER)) blocks = pack(rng);
  dress(blocks, rng);
  darken(blocks, rng, dark, sliced);
  accent(blocks, rng, accents);
  return { blocks, tufts: draft(blocks, seed) };
}

/**
 * Fill the lowest gap again and again. Each column starts at a random depth and ends exactly one
 * tile further down, so there is no straight seam where the tile repeats.
 */
function pack(rng: Rng): Block[] {
  const top: number[] = [];
  while (top.length < COLS) {
    const left = COLS - top.length;
    const w = left < 24 ? left : int(rng, 10, 14);
    const depth = int(rng, 0, 5) * 4;
    for (let i = 0; i < w; i++) top.push(depth);
  }
  const floor = top.map((t) => t + ROWS);
  const at = [...top];
  const blocks: Block[] = [];

  for (;;) {
    let low = Infinity;
    for (let c = 0; c < COLS; c++) if (at[c] < floor[c]) low = Math.min(low, at[c]);
    if (low === Infinity) return blocks;
    const open = (c: number) => at[mod(c, COLS)] === low && floor[mod(c, COLS)] > low;
    let start = 0;
    while (!open(start) || (open(start - 1) && start < COLS - 1)) start++;
    let gap = 0;
    while (gap < COLS && open(start + gap)) gap++;

    let w = Math.min(gap, rng() < 0.1 ? int(rng, 5, 8) : int(rng, 12, 28));
    if (gap - w < 9) w = gap <= 30 ? gap : w - 9;
    const cells = Array.from({ length: w }, (_, i) => mod(start + i, COLS));
    const room = Math.min(...cells.map((c) => floor[c] - low));
    let h = int(rng, 5, w > 12 ? 11 : 8);
    // A narrow gap is filled just to its lower neighbour, so the next block can span both.
    const beside = Math.min(at[mod(start - 1, COLS)], at[mod(start + w, COLS)]) - low;
    if (w < 12 && beside >= 3 && beside <= 14) h = Math.min(beside, room);
    if (room - h < 4) h = room <= 14 ? room : room - 4;
    for (const c of cells) at[c] = low + h;
    blocks.push({
      x: mod(start, COLS) * CELL,
      y: mod(low, ROWS) * CELL,
      w: w * CELL,
      h: h * CELL,
      cloth: 'plain',
      bands: [],
      footing: 0,
    });
  }
}

const CLOTHS: [Cloth, number][] = [
  ['plain', 0.24],
  ['plainSand', 0.1],
  ['ticks', 0.16],
  ['bars', 0.2],
  ['rules', 0.2],
  ['wash', 0.1],
];

function dress(blocks: Block[], rng: Rng) {
  const dressed = new Set<Block>();
  for (const b of blocks) {
    const near = blocks.filter((o) => dressed.has(o) && touches(b, o)).map((o) => o.cloth);
    // Cream may meet one more cream and read as a stepped shape. Any other cloth stands alone.
    const clashes = (cloth: Cloth) =>
      near.filter((c) => c === cloth).length > (cloth === 'plain' ? 1 : 0) ||
      (cloth === 'wash' && b.w * b.h > 1500);
    const narrow = b.w <= 32 && b.h >= 16 && b.h <= 32;
    if (narrow && !clashes('posts') && rng() < 0.6) b.cloth = 'posts';
    else {
      b.cloth = weighted(rng);
      for (let i = 0; i < 12 && clashes(b.cloth); i++) b.cloth = weighted(rng);
    }
    dressed.add(b);
    if (b.cloth === 'bars' && rng() < 0.6) {
      const size = pick(rng, [4, 8, 12]);
      if (b.h > size + 8) b.bands.push({ across: true, at: int(rng, 4, b.h - size - 2), size });
    }
    if ((b.cloth === 'rules' || b.cloth === 'ticks') && b.w > 40 && rng() < 0.65) {
      const size = pick(rng, [6, 12, 20]);
      b.bands.push({ across: false, at: int(rng, 6, b.w - size - 4), size });
    }
    if (b.cloth === 'bars' && b.w > 60 && rng() < 0.4) {
      const at = int(rng, 4, b.w - 34);
      b.bands.push({ across: false, at, size: 8 }, { across: false, at: at + 20, size: 8 });
    }
    if (b.cloth !== 'posts' && b.cloth !== 'wash' && b.h >= 20 && rng() < 0.3) {
      b.footing = rng() < 0.5 ? 1 : 2;
    }
  }
}

function weighted(rng: Rng): Cloth {
  let r = rng();
  for (const [cloth, share] of CLOTHS) if ((r -= share) < 0) return cloth;
  return 'plain';
}

/** Turn blocks dark one at a time, each as far as it can be from the ones before. */
function darken(blocks: Block[], rng: Rng, count: number, sliced: number) {
  const fit = blocks.filter((b) => b.w >= b.h * 1.3 && b.w >= 40 && b.h >= 20 && b.w * b.h <= 3400);
  for (const b of spread(fit, rng, count)) {
    if (blocks.some((o) => o.dark && touches(b, o))) continue;
    b.footing = 0;
    b.dark = { reddenFrom: rng() < 0.4 ? Math.round(b.w * (0.4 + rng() * 0.3)) : b.w };
    if (rng() >= sliced) continue;
    const run = Math.round(b.w * (0.45 + rng() * 0.5));
    const rise = Math.round(b.h * (rng() < 0.45 ? 1 : 0.5 + rng() * 0.4));
    b.dark.cut = { corner: pick(rng, ['tl', 'tr', 'bl', 'br'] as const), run, rise };
    if (b.cloth === 'wash' || b.cloth === 'posts') b.cloth = 'bars';
  }
}

function accent(blocks: Block[], rng: Rng, count: number) {
  const fit = blocks.filter((b) => !b.dark && b.cloth !== 'posts' && b.w >= 32 && b.h >= 20);
  const chosen = spread(fit, rng, count * 2);
  chosen.forEach((b, i) => {
    const upright = b.h >= 24 && rng() < 0.7;
    const side: Side = upright ? pick(rng, ['left', 'right']) : pick(rng, ['top', 'bottom']);
    b.accent = { yarn: i % 2 ? 'yellow' : 'crimson', side };
    if (side === 'bottom') b.footing = 0;
  });
}

/** Best of eight random candidates, by distance to those already picked, on the wrapped tile. */
function spread(from: Block[], rng: Rng, count: number): Block[] {
  const picked: Block[] = [];
  const pool = [...from];
  while (picked.length < count && pool.length) {
    let best = 0;
    let far = -1;
    for (let i = 0; i < 8; i++) {
      const at = Math.floor(rng() * pool.length);
      const d = Math.min(Infinity, ...picked.map((p) => apart(p, pool[at])));
      if (d > far) [best, far] = [at, d];
    }
    picked.push(...pool.splice(best, 1));
  }
  return picked;
}

function apart(a: Block, b: Block): number {
  const dx = Math.abs(mod(a.x + a.w / 2 - b.x - b.w / 2 + W / 2, W) - W / 2);
  const dy = Math.abs(mod(a.y + a.h / 2 - b.y - b.h / 2 + H / 2, H) - H / 2);
  return Math.sqrt(dx * dx + dy * dy);
}

function touches(a: Block, b: Block): boolean {
  const meet = (p: number, pl: number, q: number, ql: number, n: number) =>
    mod(q - p, n) <= pl || mod(p - q, n) <= ql;
  return meet(a.x, a.w, b.x, b.w, W) && meet(a.y, a.h, b.y, b.h, H);
}

/** Choose the yarn for every tuft. */
function draft(blocks: Block[], seed: number): Uint8Array {
  const tufts = new Uint8Array(W * H).fill(255);
  for (const b of blocks) {
    for (let j = 0; j < b.h; j++) {
      for (let i = 0; i < b.w; i++) {
        const x = (b.x + i) % W;
        const y = (b.y + j) % H;
        tufts[y * W + x] = yarn(b, i, j, x, y, seed);
      }
    }
  }
  return tufts;
}

function yarn(b: Block, i: number, j: number, x: number, y: number, seed: number): number {
  if (b.accent) {
    const { side, yarn } = b.accent;
    const on =
      side === 'left' ? i < 6 : side === 'right' ? i >= b.w - 6 : side === 'top' ? j < 3 : j >= b.h - 3;
    if (on) return yarn === 'crimson' ? CRIMSON : YELLOW;
  }
  if (b.dark && !inCut(b, i, j)) return darkYarn(b, i, j, x, y, seed);
  const up = b.h - 1 - j;
  if ((b.footing && up < 2) || (b.footing === 2 && up >= 7 && up < 9)) return BROWN;
  const crossing = b.bands.filter((k) => {
    const d = (k.across ? j : i) - k.at;
    return d >= 0 && d < k.size;
  }).length;
  return Math.min(BROWN, clothYarn(b, i, x, y, seed) + crossing * 2);
}

function inCut(b: Block, i: number, j: number): boolean {
  const cut = b.dark?.cut;
  if (!cut) return false;
  const u = (cut.corner[1] === 'l' ? i : b.w - 1 - i) + 0.5;
  const v = (cut.corner[0] === 't' ? j : b.h - 1 - j) + 0.5;
  return u / cut.run + v / cut.rise < 1;
}

function darkYarn(b: Block, i: number, j: number, x: number, y: number, seed: number): number {
  // One pale thread just inside each upright edge, and a ribbed ground of two dark yarns.
  if ((i === 5 || i === b.w - 6) && j > 0 && j < b.h - 1) return RUST;
  if (i >= b.dark!.reddenFrom) return hash(x, y >> 1, seed) < 0.3 ? UMBER : BROWN;
  const rib = b.w > b.h * 1.8 ? x : y;
  return rib % 6 < 2 && hash(x, y, seed) < 0.7 ? BROWN : UMBER;
}

function clothYarn(b: Block, i: number, x: number, y: number, seed: number): number {
  const fleck = hash(x, y, seed);
  switch (b.cloth) {
    case 'ticks':
      // Upright threads that waver by one tuft and drop out now and then.
      if (mod(x + (hash(x >> 3, y >> 3, seed) < 0.4 ? 1 : 0), 8) === 0 && fleck < 0.85) return CAMEL + (y % 3 ? 0 : 1);
      return fleck < 0.12 ? SAND : CREAM;
    case 'plainSand':
      return x % 4 === 0 ? (fleck < 0.6 ? CAMEL : SAND) : fleck < 0.3 ? CREAM : SAND;
    case 'bars':
      return x % 8 < 4 ? (fleck < 0.15 ? TAN : RUST) : fleck < 0.4 ? CAMEL : SAND;
    case 'rules':
      return y % 4 < 2 ? (fleck < 0.3 ? RUST : TAN) : fleck < 0.2 ? CAMEL : SAND;
    case 'wash':
      return x % 4 === 0 ? RUST : fleck < 0.25 ? CAMEL : TAN;
    case 'posts': {
      const third = Math.floor((i * 5) / b.w);
      return third % 2 ? (fleck < 0.3 ? CAMEL : SAND) : fleck < 0.25 ? RUST : BROWN;
    }
    default:
      return y % 4 === 0 && fleck < 0.75 ? SAND : fleck < 0.06 ? SAND : CREAM;
  }
}
