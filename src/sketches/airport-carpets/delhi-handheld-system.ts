import { makeRng } from './delhi-system';

/**
 * The Delhi carpet within the limits of the first Game Boy: a 160 by 144 screen looking onto a
 * 256 by 256 map that wraps, built from 8 by 8 pixel tiles, at most 256 different ones. Pixels
 * are black or white only. A yarn is a level of ordered dither, and where a band crosses a cloth
 * the level steps up, as the yarn steps darker in the colour version.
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

export interface Rules {
  dark: number;
  accents: number;
  sliced: number;
}
export const RULES: Rules = { dark: 11, accents: 6, sliced: 0.8 };

const mod = (a: number, n: number) => ((a % n) + n) % n;
const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T>(rng: Rng, from: readonly T[]): T => from[Math.floor(rng() * from.length)];

/** One byte per pixel of the map, 1 for black. Tries again if the tiles do not fit. */
export function weave(seed: number, rules: Partial<Rules> = {}) {
  const all = { ...RULES, ...rules };
  const rng = makeRng(seed);
  for (;;) {
    const blocks = pack(rng);
    if (!blocks) continue;
    dress(blocks, rng, all);
    const pixels = draw(blocks);
    const tiles = countTiles(pixels);
    if (tiles <= MAX_TILES) return { blocks, pixels, tiles };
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

function draw(blocks: Block[]): Uint8Array {
  const pixels = new Uint8Array(MAP * MAP).fill(255);
  for (const b of blocks) {
    for (let j = 0; j < b.h * TILE; j++) {
      for (let i = 0; i < b.w * TILE; i++) {
        const x = mod(b.x * TILE + i, MAP);
        const y = mod(b.y * TILE + j, MAP);
        pixels[y * MAP + x] = black(b, i, j) ? 1 : 0;
      }
    }
  }
  return pixels;
}

function black(b: Block, i: number, j: number): boolean {
  const right = b.w * TILE - 1 - i;
  const up = b.h * TILE - 1 - j;
  if (b.accent) {
    const { side, yarn } = b.accent;
    const [d, along] = { left: [i, j], right: [right, j], top: [j, i], bottom: [up, i] }[side];
    // Crimson is a solid bar, yellow a hollow one with rungs. White on both sides keeps them clear.
    if (d < 6) {
      if (d === 0 || d === 5) return false;
      return yarn === 'crimson' || d === 1 || d === 4 || along % 4 === 0;
    }
  }
  if (b.dark) {
    const { corner, run, rise } = b.dark;
    const u = (corner?.[1] === 'l' ? i : right) + 0.5;
    const v = (corner?.[0] === 't' ? j : up) + 0.5;
    const edge = corner ? u / (run * TILE) + v / (rise * TILE) : 2;
    // Solid, but for one pale thread just inside each upright edge.
    if (edge >= 1) return !((i === 3 || right === 3) && j % 2 === 0);
  }
  if (b.foot && up === 1) return true;
  const { band } = b;
  const crossed = band && Math.floor((band.across ? j : i) / TILE) === band.at;
  return dither(Math.min(UMBER, yarn(b, i, j) + (crossed ? 2 : 0)), i, j);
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
