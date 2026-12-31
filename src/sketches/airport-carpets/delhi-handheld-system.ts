import { makeRng } from './delhi-system';

/**
 * The Delhi carpet within the limits of the first Game Boy: a 160 by 144 screen looking onto a
 * 256 by 256 map that wraps, built from 8 by 8 pixel tiles, at most 256 different ones in any
 * frame. Pixels are black or white only. `fine` goes past those limits: at 2 every tile is cut into
 * 2 by 2, so the blocks keep their size in the picture and the dither inside them is half as big.
 *
 * No stripe is drawn. Every block holds the same thing, a grey wave rolling through it, and each
 * cloth is a threshold matrix of its own shape that the wave is dithered with. A matrix ranked by
 * column breaks grey into bars, one ranked by row into rules, one ranked along the diagonal into
 * twill. The `flat` dither is the plainer version: one fixed density of dots for each yarn.
 */
export const SCREEN = [160, 144] as const;
export const TILE = 8;
export const MAP = 256;
export const MAX_TILES = 256;
const N = MAP / TILE;

/** Black pixels out of 16, pale to dark. */
export const LEVELS = [0, 2, 4, 8, 12, 14, 16];
const [CREAM, SAND, CAMEL, TAN, RUST, BROWN, UMBER] = LEVELS.map((_, i) => i);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

type Cloth = 'plain' | 'sand' | 'ticks' | 'bars' | 'rules' | 'wash' | 'posts';
type Rng = () => number;

/** In tiles. x + w and y + h can pass the edge of the map, where they wrap. */
export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  cloth: Cloth;
  band?: { across: boolean; at: number };
  foot: boolean;
  dark?: { corner?: 'tl' | 'tr' | 'bl' | 'br'; run: number; rise: number };
  accent?: { yarn: 'crimson' | 'yellow'; side: 'left' | 'right' | 'top' | 'bottom' };
}

export type Dither = 'wave' | 'flat';

export interface Rules {
  dark: number;
  accents: number;
  sliced: number;
}
export const RULES: Rules = { dark: 11, accents: 6, sliced: 0.8 };

const mod = (a: number, n: number) => ((a % n) + n) % n;
const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T>(rng: Rng, from: readonly T[]): T => from[Math.floor(rng() * from.length)];

/** Tries again if the tiles do not fit. */
export function weave(seed: number, rules: Partial<Rules> = {}, fine = 1) {
  const all = { ...RULES, ...rules };
  const rng = makeRng(seed);
  for (;;) {
    const blocks = pack(rng);
    if (!blocks) continue;
    dress(blocks, rng, all);
    // Judged at the handheld's own resolution, so a seed is the same carpet however fine.
    const cloth = lay(blocks, 1);
    const frames = [draw(blocks, 1), frame(cloth, 0), frame(cloth, 0.3)];
    if (frames.some((pixels) => countTiles(pixels) > MAX_TILES)) continue;
    return { blocks, side: MAP * fine, flat: draw(blocks, fine), cloth: lay(blocks, fine) };
  }
}

/** Fill the first gap again and again. Gives up if a sliver is left. */
function pack(rng: Rng): Block[] | null {
  const taken = new Uint8Array(N * N);
  const free = (x: number, y: number) => !taken[mod(y, N) * N + mod(x, N)];
  const blocks: Block[] = [];
  const put = (x: number, y: number, w: number, h: number) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) taken[mod(y + j, N) * N + mod(x + i, N)] = 1;
    blocks.push({ x: mod(x, N), y: mod(y, N), w, h, cloth: 'plain', foot: false });
  };
  // Start on a ragged row, so no straight seam shows where the map repeats.
  for (let x = 0; x < N; ) {
    const left = N - x;
    const w = left < 9 ? (left > 6 ? left - 4 : left) : int(rng, 3, 6);
    put(x, -int(rng, 0, 3), w, int(rng, 4, 5));
    x += w;
  }
  for (let at = 0; at < N * N; at++) {
    const [x, y] = [at % N, Math.floor(at / N)];
    if (!free(x, y)) continue;
    // Step back over the wrap to the gap's left end.
    let x0 = x;
    while (free(x0 - 1, y) && x - x0 < N) x0--;
    let gap = 0;
    while (gap < N && free(x0 + gap, y)) gap++;
    let w = Math.min(gap, rng() < 0.15 ? 2 : int(rng, 3, 7));
    if (gap - w === 1) w = gap <= 7 ? gap : w - 1;
    const fits = (h: number) => Array.from({ length: w }, (_, i) => free(x0 + i, y + h)).every(Boolean);
    let room = 1;
    while (room < 9 && fits(room)) room++;
    let h = Math.min(room, int(rng, 2, w === 2 ? 3 : 5));
    if (room - h === 1) h = room <= 5 ? room : h - 1;
    if (w < 2 || h < 2) return null;
    put(x0, y, w, h);
    at--;
  }
  return blocks;
}

const CLOTHS: Cloth[] = ['plain', 'plain', 'plain', 'sand', 'ticks', 'ticks', 'bars', 'bars', 'rules', 'rules', 'wash'];

function dress(blocks: Block[], rng: Rng, { dark, accents, sliced }: Rules) {
  const done: Block[] = [];
  for (const b of blocks) {
    const near = done.filter((o) => touches(b, o)).map((o) => o.cloth);
    b.cloth = b.w === 2 && !near.includes('posts') ? 'posts' : pick(rng, CLOTHS);
    for (let i = 0; i < 12 && near.includes(b.cloth); i++) b.cloth = pick(rng, CLOTHS);
    if (b.cloth === 'bars' && b.h > 2 && rng() < 0.6) b.band = { across: true, at: int(rng, 1, b.h - 1) };
    if ((b.cloth === 'rules' || b.cloth === 'ticks') && b.w > 3 && rng() < 0.6) {
      b.band = { across: false, at: int(rng, 1, b.w - 2) };
    }
    b.foot = (b.cloth === 'plain' || b.cloth === 'ticks') && rng() < 0.4;
    done.push(b);
  }
  const big = blocks.filter((b) => b.w >= 3 && b.w * b.h <= 24);
  for (const b of spread(big, rng, dark)) {
    if (blocks.some((o) => o.dark && touches(b, o))) continue;
    b.dark = { run: int(rng, 2, b.w), rise: int(rng, 1, b.h) };
    if (rng() < sliced) b.dark.corner = pick(rng, ['tl', 'tr', 'bl', 'br'] as const);
    if (b.cloth === 'wash' || b.cloth === 'posts') b.cloth = 'plain';
    b.foot = false;
  }
  const open = blocks.filter((b) => !b.dark && b.w > 2);
  spread(open, rng, accents * 2).forEach((b, i) => {
    const side = rng() < 0.65 ? pick(rng, ['left', 'right'] as const) : pick(rng, ['top', 'bottom'] as const);
    b.accent = { yarn: i % 2 ? 'yellow' : 'crimson', side };
    b.foot = false;
  });
}

/** Best of eight random candidates, by distance to those already picked. */
function spread(from: Block[], rng: Rng, count: number): Block[] {
  const pool = [...from];
  const picked: Block[] = [];
  while (picked.length < count && pool.length) {
    let [best, far] = [0, -1];
    for (let i = 0; i < 8; i++) {
      const at = Math.floor(rng() * pool.length);
      const d = Math.min(1e9, ...picked.map((p) => apart(p, pool[at])));
      if (d > far) [best, far] = [at, d];
    }
    picked.push(...pool.splice(best, 1));
  }
  return picked;
}

function apart(a: Block, b: Block): number {
  const dx = Math.abs(mod(a.x + a.w / 2 - b.x - b.w / 2 + N / 2, N) - N / 2);
  const dy = Math.abs(mod(a.y + a.h / 2 - b.y - b.h / 2 + N / 2, N) - N / 2);
  return dx * dx + dy * dy;
}

function touches(a: Block, b: Block): boolean {
  const meet = (p: number, pl: number, q: number, ql: number) => mod(q - p, N) <= pl || mod(p - q, N) <= ql;
  return meet(a.x, a.w, b.x, b.w) && meet(a.y, a.h, b.y, b.h);
}

function draw(blocks: Block[], fine: number): Uint8Array {
  const pixels = new Uint8Array((MAP * fine) ** 2).fill(255);
  eachPixel(blocks, fine, (b, i, j, at) => {
    pixels[at] = (solid(b, i, j, fine) ?? dither(level(b, i, j, fine), i, j)) ? 1 : 0;
  });
  return pixels;
}

/** i and j count pixels from the block's corner. */
type Visit = (b: Block, i: number, j: number, at: number) => void;

function eachPixel(blocks: Block[], fine: number, visit: Visit) {
  const [size, side] = [TILE * fine, MAP * fine];
  for (const b of blocks) {
    for (let j = 0; j < b.h * size; j++) {
      for (let i = 0; i < b.w * size; i++) {
        visit(b, i, j, mod(b.y * size + j, side) * side + mod(b.x * size + i, side));
      }
    }
  }
}

/** Per pixel: the threshold to beat, the wave's range there, and how far along the wave it is. */
export interface ClothMap {
  threshold: Float32Array;
  low: Float32Array;
  range: Float32Array;
  phase: Float32Array;
}

/** Wavelength in handheld pixels. A whole number of tiles, so the blocks can share theirs. */
const WAVE = 64;

/** The palest and darkest grey each cloth reaches. */
const GREYS: Record<Cloth | 'dark', [number, number]> = {
  plain: [0, 0.22],
  sand: [0.02, 0.5],
  ticks: [0.04, 0.4],
  bars: [0.2, 0.8],
  rules: [0.12, 0.7],
  wash: [0.25, 0.85],
  posts: [0.35, 0.9],
  dark: [0.8, 1.08],
};

/**
 * What each matrix is ranked by. The lowest places turn black first as the grey deepens, and a
 * Bayer matrix settles the ties, so shapes grow by a scatter of pixels and not a hard edge.
 */
const SHAPES: Record<Cloth | 'dark', (x: number, y: number) => number> = {
  plain: (x, y) => Math.abs(x - 3.5) + Math.abs(y - 3.5),
  sand: () => 0,
  ticks: (x, y) => Math.abs(x - 4) * 2 + (y === 7 ? 1 : 0),
  bars: (x) => Math.abs(x - 3.5),
  rules: (_, y) => Math.abs((y % 4) - 1.5),
  wash: (x, y) => Math.abs(((x + y) % 8) - 3.5),
  posts: (x, y) => ((x < 4) === (y < 4) ? 0 : 3) + Math.abs((x % 4) - 1.5),
  dark: (x, y) => -Math.abs(x - 3.5) - Math.abs(y - 3.5),
};
/** How far the Bayer matrix reaches across the steps of a shape. Little, where it would spoil a diamond. */
const SCATTER = 1.6;
const TIDY = 0.4;

const MATRICES = Object.fromEntries(
  Object.entries(SHAPES).map(([name, shape]) => [name, rank(shape, name === 'plain' || name === 'dark' ? TIDY : SCATTER)]),
) as Record<Cloth | 'dark', Float32Array>;

function rank(shape: (x: number, y: number) => number, scatter: number): Float32Array {
  const keys = Array.from({ length: 64 }, (_, k) => {
    const [x, y] = [k % 8, k >> 3];
    // Bayer 8 by 8, from the 4 by 4 one.
    const fine = [0, 2, 3, 1][(y >> 2) * 2 + (x >> 2)];
    const bayer = (BAYER[(y % 4) * 4 + (x % 4)] * 4 + fine) / 64;
    return { k, key: shape(x, y) + bayer * scatter };
  });
  const matrix = new Float32Array(64);
  keys.sort((a, b) => a.key - b.key || a.k - b.k).forEach(({ k }, i) => (matrix[k] = (i + 0.5) / 64));
  return matrix;
}

function lay(blocks: Block[], fine: number): ClothMap {
  const make = () => new Float32Array((MAP * fine) ** 2);
  const map: ClothMap = { threshold: make(), low: make(), range: make(), phase: make() };
  eachPixel(blocks, fine, (b, i, j, at) => {
    const fixed = solid(b, i, j, fine);
    if (fixed !== null) {
      map.threshold[at] = fixed ? -1 : 9;
      return;
    }
    const dark = isDark(b, i, j, fine);
    const cloth = dark ? 'dark' : b.cloth;
    const [low, high] = GREYS[cloth];
    map.threshold[at] = MATRICES[cloth][(j % 8) * 8 + (i % 8)];
    map.low[at] = low + (!dark && crossed(b, i, j, fine) ? 0.3 : 0);
    map.range[at] = high - low;
    // Bars darken along their length, rules along theirs. Neighbours roll in opposite directions.
    const along = b.cloth === 'rules' || b.cloth === 'sand' || dark ? i : j;
    map.phase[at] = ((b.x + b.y) % 2 ? along : -along - 1) / (WAVE * fine);
  });
  return map;
}

/** The map at time t, 0 to 1. One byte per pixel, 1 for black. t = 1 is t = 0 again. */
export function frame({ threshold, low, range, phase }: ClothMap, t: number): Uint8Array {
  const pixels = new Uint8Array(threshold.length);
  for (let at = 0; at < pixels.length; at++) {
    const along = phase[at] + t;
    const saw = along - Math.floor(along);
    const wave = 1 - Math.abs(saw * 2 - 1);
    pixels[at] = low[at] + range[at] * wave > threshold[at] ? 1 : 0;
  }
  return pixels;
}

/** Black or white where the pixel never changes: accents and foot lines. */
function solid(b: Block, i: number, j: number, fine: number): boolean | null {
  const right = b.w * TILE * fine - 1 - i;
  const up = b.h * TILE * fine - 1 - j;
  if (b.accent) {
    const { side, yarn } = b.accent;
    const [d, along] = { left: [i, j], right: [right, j], top: [j, i], bottom: [up, i] }[side];
    // Crimson is a solid bar, yellow a hollow one with rungs. White on both sides keeps them clear.
    // They keep their thickness in the picture, while the outline and rungs get finer.
    if (d < 6 * fine) {
      if (d < fine || d >= 5 * fine) return false;
      return yarn === 'crimson' || d === fine || d === 5 * fine - 1 || along % 4 === 0;
    }
  }
  return b.foot && up === 1 ? true : null;
}

function isDark(b: Block, i: number, j: number, fine: number): boolean {
  if (!b.dark) return false;
  const { corner, run, rise } = b.dark;
  if (!corner) return true;
  const size = TILE * fine;
  const u = (corner[1] === 'l' ? i : b.w * size - 1 - i) + 0.5;
  const v = (corner[0] === 't' ? j : b.h * size - 1 - j) + 0.5;
  return u / (run * size) + v / (rise * size) >= 1;
}

function crossed({ band }: Block, i: number, j: number, fine: number): boolean {
  return !!band && Math.floor((band.across ? j : i) / (TILE * fine)) === band.at;
}

function level(b: Block, i: number, j: number, fine: number): number {
  // One pale thread just inside each upright edge.
  const thread = i === 3 || i === b.w * TILE * fine - 4;
  if (isDark(b, i, j, fine)) return thread && j % 2 === 0 ? CREAM : UMBER;
  return Math.min(UMBER, yarn(b, i, j) + (crossed(b, i, j, fine) ? 2 : 0));
}

function dither(level: number, i: number, j: number): boolean {
  return BAYER[(j % 4) * 4 + (i % 4)] < LEVELS[level];
}

/** Block corners sit on tile corners, so counting from the block still lines stripes up. */
function yarn(b: Block, i: number, j: number): number {
  switch (b.cloth) {
    case 'sand':
      return SAND;
    case 'ticks':
      return i % 8 === 4 && j % 8 !== 7 ? UMBER : CREAM;
    case 'bars':
      return i % 8 < 4 ? RUST : CREAM;
    case 'rules':
      return j % 4 === 1 ? BROWN : CREAM;
    case 'wash':
      return TAN;
    case 'posts':
      return i % 8 < 4 ? UMBER : CAMEL;
    default:
      return CREAM;
  }
}

export function countTiles(pixels: Uint8Array): number {
  const seen = new Set<string>();
  for (let ty = 0; ty < N; ty++) {
    for (let tx = 0; tx < N; tx++) {
      let key = '';
      for (let y = 0; y < TILE; y++) {
        const at = (ty * TILE + y) * MAP + tx * TILE;
        key += pixels.subarray(at, at + TILE).join('');
      }
      seen.add(key);
    }
  }
  return seen.size;
}
