/**
 * Early-morning mist: patches of small pale squares lying low over the land,
 * thick in the middle of a patch and thinning to nothing at its edges through
 * an ordered dither, so the field lines show between the squares. No blur, no
 * gradient, no alpha per square: one overall opacity for the whole layer.
 *
 * The density is seeded noise on the land (`createMist`), so it pans with the
 * fields and scales with them under the zoom; a slow wind carries it along. A
 * square is lit where the density, against a level, beats the 8 × 8 Bayer
 * threshold of its place on the screen (`mistCells`), scaled by `FILL_CAP`
 * so that even the thickest middle lights only that share of each 8 × 8 tile:
 * the rest stay open in the Bayer's regular pattern and the fields' lines,
 * boundaries and colours read through. The squares sit on the
 * screen's own grid, whole device pixels each, so they never shimmer: the
 * density moves through them. Their size follows the zoom gently, as the lines
 * do (`mistCellPixels`).
 *
 * What stands up through it (trees, bushes, hay, the farmsteads) gets a
 * thinner veil of the same squares: those whose threshold beats the density
 * scaled by `THIN_CAP` instead (`thin`), a subset of the lit ones. So the mist
 * is laid in two passes (`splitMist`): before the tall things, the squares
 * only the ground gets; after them, the thin ones, which over bare ground fall
 * just where they always did. The tractor is kept clear: the squares over it
 * go down in the first pass, under it.
 *
 * It burns off: at the start of its clock it covers the share of the land the
 * panel's `mist amount` asks for, and that falls, eased, to nothing at
 * `CLEAR_AT` of the clock (`coverageAt`). The level rises to match
 * (`levelFor`), so patches shrink from their edges and break up through the
 * same dither; nothing fades. The clock (`turn`, 0 to 1) is the sketch's:
 * the glide's loop while it glides, otherwise the run.
 *
 * It can also rise (`dip`, 0 to 1: the slow trailer's dip through fog,
 * `trailer.ts`): the level falls towards all lit, so the patches spread and
 * fill; the clear land between them fills in through the same dither; both
 * caps lift to every square; and the lit squares turn solid, still a dither
 * step at a time, so at 1 every square is lit and opaque and nothing under it
 * shows. A dip of 0 is the mist exactly as it is without one.
 */
import Random from 'canvas-sketch-util/random';
import type { Pt } from '../../ui';

/** Across a typical patch, in land units: the coarse noise's wavelength. */
const PATCH = 520;
/** The finer noise that frays the patches' edges: its wavelength and its share. */
const FRAY = 170;
const FRAY_SHARE = 0.4;
/** How far the wind carries the mist over one turn of its clock, in land units. */
const WIND = 180;
/**
 * The density's width, above the level, over which a patch goes from empty to
 * solid: the dithered band at its edge. Wider gives a longer, softer thinning.
 */
const SOFT = 0.14;
/** The share of its clock by which the mist has burnt off. The glide's title starts here. */
export const CLEAR_AT = 0.65;
/**
 * The most of the squares the mist ever lights, in its thickest middle: 40 of
 * every 64, so the fields show through the rest. Chosen from renders at
 * amount 0.7: 0.75 hid line direction and left plot colour barely there, 0.5
 * read as a screen pattern more than fog.
 */
export const FILL_CAP = 0.625;
/**
 * The most of the squares the mist lights over what stands up through it, in
 * its thickest middle: 15 of every 64, so a tree or a house reads as a shape
 * faded into the fog, never erased. Chosen from renders at amount 0.7 and 1:
 * 0.3125 and 0.4375 all but lost a dark tree on the green mist, 0.1875 left
 * the trees too near their clear colour.
 */
export const THIN_CAP = 0.25;
/** Samples of the density the coverage is measured on: a square of this many a side. */
const SAMPLES = 64;
/**
 * Square size on the screen at zoom 1, in canvas units, and how it follows the
 * zoom. One unit, two device pixels on a 2× screen, so the thick middles blend
 * by eye into a veil and are squares only up close. Chosen from renders at
 * amount 0.7: 3 units read as a checker, 2 still as a screen, 1.5 left a net
 * at zoom 0.25 (2 px there).
 */
const CELL_UNITS = 1;
const CELL_POWER = 0.5;
/**
 * Squares between the density's samples on the screen; it is interpolated
 * between them. The same as the dither's tile, so each sampled block is one
 * 8 × 8 tile and one that is all solid or all clear needs no interpolation.
 */
const STRIDE = 8;

/** What the panel's controls set. */
export interface MistParams {
  mist: boolean;
  /** The share of the land covered at the start of the clock, 0 to 1. */
  amount: number;
}

/** On at the start, a light mist over 0.15 of the land. */
export const MIST_DEFAULTS: MistParams = { mist: true, amount: 0.15 };

export interface Mist {
  /** The density, 0 to 1, at a land point at a turn of the clock. */
  density(x: number, y: number, turn: number): number;
  /**
   * The share of the land a level leaves under mist (edges counted by how far
   * they have thinned). The lit squares are `FILL_CAP` of it.
   */
  coverage(level: number): number;
  /** The level that covers `share` of the land. */
  levelFor(share: number): number;
}

/** Smoothstep: 0 to 1 over 0 to 1, flat at both ends. */
const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** How much of a square is lit at a density against a level, 0 to 1. */
const fillOf = (density: number, level: number) =>
  Math.min(1, Math.max(0, (density - level) / SOFT));

/**
 * The share of the land covered at a turn of the clock: `amount` at 0, eased
 * down to none at `CLEAR_AT`, and none after. Never rises within a turn.
 */
export function coverageAt(amount: number, turn: number): number {
  const t = turn - Math.floor(turn);
  return Math.max(0, Math.min(1, amount)) * (1 - ease(t / CLEAR_AT));
}

export function createMist(seed: string): Mist {
  const random = Random.createRandom(`${seed}/mist`);
  const wind = random.range(0, 2 * Math.PI);
  const [windX, windY] = [WIND * Math.cos(wind), WIND * Math.sin(wind)];
  // Away from the noise's origin, where simplex noise is plainer.
  const [offsetX, offsetY] = [random.range(-1e4, 1e4), random.range(-1e4, 1e4)];

  const base = (u: number, v: number) => {
    const n =
      random.noise2D(u, v, 1 / PATCH) + FRAY_SHARE * random.noise2D(u, v, 1 / FRAY, 1);
    return Math.min(1, Math.max(0, (n / (1 + FRAY_SHARE) + 1) / 2));
  };
  const density = (x: number, y: number, turn: number) =>
    base(x - windX * turn + offsetX, y - windY * turn + offsetY);

  // The wind only moves the density, so its spread is the same at every turn:
  // measured once, on a stretch of land a few patches across.
  const span = (3 * PATCH) / SAMPLES;
  const samples = Float64Array.from({ length: SAMPLES * SAMPLES }, (_, i) =>
    base((i % SAMPLES) * span + offsetX, Math.floor(i / SAMPLES) * span + offsetY),
  );
  const coverage = (level: number) => {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += fillOf(samples[i], level);
    return sum / samples.length;
  };
  let last = { share: NaN, level: Infinity };
  const levelFor = (share: number) => {
    if (share <= 0) return Infinity;
    if (share === last.share) return last.level;
    // Coverage falls as the level rises: bisect between all lit and none.
    let [lo, hi] = [-SOFT, 1];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (coverage(mid) > share) lo = mid;
      else hi = mid;
    }
    last = { share, level: (lo + hi) / 2 };
    return last.level;
  };
  return { density, coverage, levelFor };
}

/**
 * The 8 × 8 Bayer matrix as thresholds in 0 to 1, row by row: each size from
 * the last, `[[4m, 4m + 2], [4m + 3, 4m + 1]]`, so neighbours light far apart.
 */
export const BAYER: Float32Array = (() => {
  let m = [[0]];
  while (m.length < 8) {
    const n = m.length;
    m = Array.from({ length: 2 * n }, (_, y) =>
      Array.from({ length: 2 * n }, (_, x) => {
        const quarter = [
          [0, 2],
          [3, 1],
        ][Math.floor(y / n)][Math.floor(x / n)];
        return 4 * m[y % n][x % n] + quarter;
      }),
    );
  }
  return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64);
})();

/**
 * Which squares of an 8 × 8 tile the mist lights where it is solid (`lit`),
 * and of those, which the thin veil over tall things does (`thin`): what
 * `mistCells` finds at a fill of 1, looked up instead of worked out.
 */
const SOLID = (() => {
  const lit = new Uint8Array(64);
  const thin = new Uint8Array(64);
  BAYER.forEach((threshold, i) => {
    lit[i] = FILL_CAP > threshold ? 1 : 0;
    thin[i] = lit[i] && THIN_CAP > threshold + 0.5 / 64 ? 1 : 0;
  });
  return { lit, thin };
})();

/** A square's side in device pixels at a zoom: about 1 canvas unit at zoom 1, never under 1. */
export function mistCellPixels(zoom: number, pixelRatio: number): number {
  return Math.max(1, Math.round(CELL_UNITS * zoom ** CELL_POWER * pixelRatio));
}

/** Where the mist is drawn: the canvas in device pixels and the land on it. */
export interface MistFrame {
  /** The canvas, in device pixels. */
  width: number;
  height: number;
  /** A square's side, in device pixels. */
  cell: number;
  /** Where the land's origin falls, in device pixels. */
  origin: Pt;
  /** Device pixels to a land unit: the zoom times the pixel ratio. */
  scale: number;
}

/**
 * Which squares are lit, row by row, `cols` across: 1 at the mist's opacity, 2
 * solid (only in a dip).
 */
export interface MistCells {
  cols: number;
  rows: number;
  lit: Uint8Array;
  /** How many are lit. */
  count: number;
  /** How many of those are solid: none outside a dip. */
  solid?: number;
}

/** The squares lit over a frame: over the ground, and the thinner veil over what stands. */
export interface MistField extends MistCells {
  /** Lit over the tall things too: always a lit square, never more than `THIN_CAP` of a tile. */
  thin: Uint8Array;
}

/** A rectangle of the canvas, in device pixels. */
export interface DeviceRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The mist in its two passes: `low` goes down before the tall things, `high`
 * after them. Together they are every lit square once. A thin square inside
 * one of `clear` goes in `low`, so what is drawn there between the two (the
 * tractor) stays clear of it; in a dip (`dip` above 0) that clearing gives way
 * through the dither, so at 1 the tractor is under the mist like the rest.
 */
export function splitMist(
  { cols, rows, lit, thin }: MistField,
  cell: number,
  clear: DeviceRect[] = [],
  dip = 0,
): { low: MistCells; high: MistCells } {
  const high = thin.slice();
  for (const { x, y, w, h } of clear) {
    const [c0, c1] = [Math.max(0, Math.floor(x / cell)), Math.min(cols, Math.ceil((x + w) / cell))];
    const [r0, r1] = [Math.max(0, Math.floor(y / cell)), Math.min(rows, Math.ceil((y + h) / cell))];
    for (let row = r0; row < r1; row++) {
      if (dip <= 0) {
        high.fill(0, row * cols + c0, row * cols + Math.max(c0, c1));
        continue;
      }
      const tile = (row & 7) * 8;
      for (let col = c0; col < c1; col++) {
        if (dip <= BAYER[tile + (col & 7)]) high[row * cols + col] = 0;
      }
    }
  }
  const low = new Uint8Array(lit.length);
  let [lowCount, highCount, lowSolid, highSolid] = [0, 0, 0, 0];
  for (let i = 0; i < lit.length; i++) {
    const h = high[i];
    const l = h ? 0 : lit[i];
    low[i] = l;
    if (h) {
      highCount++;
      if (h === 2) highSolid++;
    } else if (l) {
      lowCount++;
      if (l === 2) lowSolid++;
    }
  }
  return {
    low: { cols, rows, lit: low, count: lowCount, solid: lowSolid },
    high: { cols, rows, lit: high, count: highCount, solid: highSolid },
  };
}

/** The land point at the middle of square `col`, `row`. */
export const cellLand = ({ cell, origin, scale }: MistFrame, col: number, row: number): Pt => ({
  x: ((col + 0.5) * cell - origin.x) / scale,
  y: ((row + 0.5) * cell - origin.y) / scale,
});

/**
 * How the mist rises in a dip of `dip`, 0 to 1 (`mistCells`): the level it
 * lights at (from the mist's own, `Infinity` when it is off, down to one that
 * leaves no square unfilled), the share of the fill the clear land gets
 * through the dither, the two caps and the thin veil's lag behind the ground,
 * lifted to every square at 1. At 0 they are the mist's own, exactly.
 */
export function dipLift(level: number, dip: number) {
  if (dip <= 0) return { level, floor: 0, litCap: FILL_CAP, thinCap: THIN_CAP, lag: 0.5 / 64 };
  const d = Math.min(1, dip);
  // The density is never above 1, so a level of 1 lights what `Infinity` does: nothing.
  const from = Math.min(level, 1);
  return {
    level: from + (-SOFT - from) * d,
    // Square: the patches spread first, the clear land fills in later.
    floor: d * d,
    litCap: FILL_CAP + (1 - FILL_CAP) * d,
    thinCap: THIN_CAP + (1 - THIN_CAP) * d,
    lag: (0.5 / 64) * (1 - d),
  };
}

/**
 * The squares lit over a frame at a level and a turn, risen by `dip`
 * (`dipLift`; left out, none). The density is sampled
 * every `STRIDE` squares and interpolated between: it changes slowly across
 * a patch, and so one pass over the squares costs little. A block whose
 * corners are all clear is skipped and one whose corners are all solid takes
 * the solid tile (`SOLID`), the same squares the blend would light.
 */
export function mistCells(
  mist: Mist,
  mistLevel: number,
  turn: number,
  frame: MistFrame,
  dip = 0,
): MistField {
  const cols = Math.ceil(frame.width / frame.cell);
  const rows = Math.ceil(frame.height / frame.cell);
  const lit = new Uint8Array(cols * rows);
  const thin = new Uint8Array(cols * rows);
  const { level, floor, litCap, thinCap, lag } = dipLift(mistLevel, dip);
  if (!Number.isFinite(level)) return { cols, rows, lit, thin, count: 0, solid: 0 };
  // In a dip the lit squares turn solid where the dip beats the dither: none at 0.
  const opaque = Math.min(1, Math.max(0, dip));
  const solidTile = (() => {
    if (opaque === 0) return SOLID;
    const tile = { lit: new Uint8Array(64), thin: new Uint8Array(64) };
    BAYER.forEach((threshold, i) => {
      const value = opaque > threshold ? 2 : 1;
      tile.lit[i] = litCap > threshold ? value : 0;
      tile.thin[i] = tile.lit[i] && thinCap > threshold + lag ? value : 0;
    });
    return tile;
  })();
  const nodeCols = Math.ceil(cols / STRIDE) + 1;
  const nodeRows = Math.ceil(rows / STRIDE) + 1;
  const nodes = new Float32Array(nodeCols * nodeRows);
  for (let b = 0; b < nodeRows; b++) {
    for (let a = 0; a < nodeCols; a++) {
      const { x, y } = cellLand(frame, a * STRIDE, b * STRIDE);
      nodes[b * nodeCols + a] = (mist.density(x, y, turn) - level) / SOFT;
    }
  }
  let [count, solid] = [0, 0];
  // A block at a time, each one tile of the dither and one cell of the samples.
  for (let b = 0; b < nodeRows - 1; b++) {
    const [row0, row1] = [b * STRIDE, Math.min(rows, (b + 1) * STRIDE)];
    for (let a = 0; a < nodeCols - 1; a++) {
      const [col0, col1] = [a * STRIDE, Math.min(cols, (a + 1) * STRIDE)];
      const i = b * nodeCols + a;
      const [n00, n10] = [nodes[i], nodes[i + 1]];
      const [n01, n11] = [nodes[i + nodeCols], nodes[i + nodeCols + 1]];
      // The fill inside is a blend of its corners: none lit if none is above
      // 0, the solid tile if all are at 1 or more. Only edges are worked out.
      // In a dip the clear land fills in too (`floor`), so none is skipped.
      if (Math.max(n00, n10, n01, n11) <= 0 && floor === 0) continue;
      if (Math.min(n00, n10, n01, n11) >= 1) {
        for (let row = row0; row < row1; row++) {
          const tile = (row & 7) * 8;
          for (let col = col0; col < col1; col++) {
            const k = tile + (col & 7);
            const value = solidTile.lit[k];
            lit[row * cols + col] = value;
            thin[row * cols + col] = solidTile.thin[k];
            if (value) count++;
            if (value === 2) solid++;
          }
        }
        continue;
      }
      for (let row = row0; row < row1; row++) {
        const fy = (row - row0) / STRIDE;
        const tile = (row & 7) * 8;
        for (let col = col0; col < col1; col++) {
          const fx = (col - col0) / STRIDE;
          const top = n00 + (n10 - n00) * fx;
          const bottom = n01 + (n11 - n01) * fx;
          let fill = Math.min(1, top + (bottom - top) * fy);
          if (floor > 0) {
            fill = Math.max(0, fill);
            fill += (1 - fill) * floor;
          }
          const threshold = BAYER[tile + (col & 7)];
          if (fill * litCap > threshold) {
            const value = opaque > threshold ? 2 : 1;
            lit[row * cols + col] = value;
            count++;
            if (value === 2) solid++;
            // Half a step of the dither behind, so even the faintest mist lights
            // more of the ground than of what stands on it.
            if (fill * thinCap > threshold + lag) thin[row * cols + col] = value;
          }
        }
      }
    }
  }
  return { cols, rows, lit, thin, count, solid };
}

/** What the mist is drawn on: the sketch's canvas, or a stand-in. */
export interface MistContext {
  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  imageSmoothingEnabled: boolean;
  globalAlpha: number;
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
}

/** Draws lit squares onto a canvas. */
export type MistLayer = (context: MistContext, cells: MistCells, cell: number) => void;

/**
 * The mist's drawing: the lit squares go into a small off-page canvas, one
 * pixel a square, which is laid over the canvas's device pixels at the
 * squares' size, unsmoothed and at one opacity. Nothing is drawn when none is
 * lit. In a dip, with solid squares among them, each square carries its own
 * opacity instead: the mist's, or none through.
 */
export function createMistLayer(color: string, alpha: number): MistLayer {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  let scratch: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null = null;
  let image: ImageData | null = null;
  let pixels: Uint32Array | null = null;
  // An unlit and a lit pixel as whole words, in the platform's byte order.
  const wordsOf = (alphas: number[]) =>
    Uint32Array.from(alphas, (a) => new Uint32Array(Uint8ClampedArray.of(r, g, b, a).buffer)[0]);
  const words = wordsOf([0, 255]);
  // Unlit, lit at the mist's opacity, solid: laid at full opacity.
  const dipWords = wordsOf([0, Math.round(255 * alpha), 255]);
  return (context, { cols, rows, lit, count, solid = 0 }, cell) => {
    if (count === 0) return;
    if (!scratch) {
      const canvas = document.createElement('canvas');
      const scratchContext = canvas.getContext('2d');
      if (!scratchContext) throw new Error('no 2d context for the mist');
      scratch = { canvas, context: scratchContext };
    }
    if (scratch.canvas.width !== cols || scratch.canvas.height !== rows) {
      Object.assign(scratch.canvas, { width: cols, height: rows });
      image = null;
    }
    if (!image || !pixels) {
      image = scratch.context.createImageData(cols, rows);
      pixels = new Uint32Array(image.data.buffer);
    }
    // A word a square: the colour, shown or not (or solid).
    const table = solid > 0 ? dipWords : words;
    for (let i = 0; i < lit.length; i++) pixels[i] = table[lit[i]];
    scratch.context.putImageData(image, 0, 0);
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.imageSmoothingEnabled = false;
    context.globalAlpha = solid > 0 ? 1 : alpha;
    context.drawImage(scratch.canvas, 0, 0, cols * cell, rows * cell);
    context.restore();
  };
}

/**
 * The mist of a loop that wraps (trailer mode, `trailer.ts`): the same patches
 * as `createMist`'s, but the noise is laid round a cylinder, so the density
 * repeats every `period` land units down the land, as the land does, and the
 * wind carries it once round a circle `WIND` long each turn of the clock, so at
 * the end of a turn it is where it began. It does not burn off: the sketch
 * holds its level at the panel's amount. Its own function, at the end of the
 * file, so `createMist` is as it was.
 */
export function createLoopedMist(seed: string, period: number): Mist {
  const random = Random.createRandom(`${seed}/mist`);
  const wind = random.range(0, 2 * Math.PI);
  const radius = WIND / (2 * Math.PI);
  // Away from the noise's origin, where simplex noise is plainer.
  const offsetX = random.range(-1e4, 1e4);
  // A circle `period` round: its arc is the land's y, so a patch keeps its size.
  const around = period / (2 * Math.PI);

  const base = (u: number, v: number) => {
    const angle = (2 * Math.PI * v) / period;
    const [b, c] = [around * Math.cos(angle), around * Math.sin(angle)];
    const n =
      random.noise3D(u, b, c, 1 / PATCH) + FRAY_SHARE * random.noise3D(u, b, c, 1 / FRAY, 1);
    return Math.min(1, Math.max(0, (n / (1 + FRAY_SHARE) + 1) / 2));
  };
  const density = (x: number, y: number, turn: number) => {
    const t = 2 * Math.PI * (turn - Math.floor(turn));
    return base(x - radius * Math.cos(wind + t) + offsetX, y - radius * Math.sin(wind + t));
  };

  // A stretch a few patches across and one period down: all the mist there is.
  const span = { x: (3 * PATCH) / SAMPLES, y: period / SAMPLES };
  const samples = Float64Array.from({ length: SAMPLES * SAMPLES }, (_, i) =>
    base((i % SAMPLES) * span.x + offsetX, Math.floor(i / SAMPLES) * span.y),
  );
  const coverage = (level: number) => {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += fillOf(samples[i], level);
    return sum / samples.length;
  };
  const levels = new Map<number, number>();
  const levelFor = (share: number) => {
    if (share <= 0) return Infinity;
    const known = levels.get(share);
    if (known !== undefined) return known;
    let [lo, hi] = [-SOFT, 1];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (coverage(mid) > share) lo = mid;
      else hi = mid;
    }
    levels.set(share, (lo + hi) / 2);
    return (lo + hi) / 2;
  };
  return { density, coverage, levelFor };
}
