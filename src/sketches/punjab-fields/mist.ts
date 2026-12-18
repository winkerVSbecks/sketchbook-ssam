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
 * It burns off: at the start of its clock it covers the share of the land the
 * panel's `mist amount` asks for, and that falls, eased, to nothing at
 * `CLEAR_AT` of the clock (`coverageAt`). The level rises to match
 * (`levelFor`), so patches shrink from their edges and break up through the
 * same dither; nothing fades. The clock (`turn`, 0 to 1) is the sketch's:
 * the glide's loop while it glides, otherwise the run.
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
/** Samples of the density the coverage is measured on: a square of this many a side. */
const SAMPLES = 64;
/** Square size on the screen at zoom 1, in canvas units, and how it follows the zoom. */
const CELL_UNITS = 3;
const CELL_POWER = 0.5;
/** Squares between the density's samples on the screen; it is interpolated between them. */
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

/** A square's side in device pixels at a zoom: about 3 canvas units at zoom 1, never under 2. */
export function mistCellPixels(zoom: number, pixelRatio: number): number {
  return Math.max(2, Math.round(CELL_UNITS * zoom ** CELL_POWER * pixelRatio));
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

/** Which squares are lit, row by row, `cols` across. */
export interface MistCells {
  cols: number;
  rows: number;
  lit: Uint8Array;
  /** How many are lit. */
  count: number;
}

/** The land point at the middle of square `col`, `row`. */
export const cellLand = ({ cell, origin, scale }: MistFrame, col: number, row: number): Pt => ({
  x: ((col + 0.5) * cell - origin.x) / scale,
  y: ((row + 0.5) * cell - origin.y) / scale,
});

/**
 * The squares lit over a frame at a level and a turn. The density is sampled
 * every `STRIDE` squares and interpolated between: it changes slowly across
 * a patch, and so one pass over the squares costs little.
 */
export function mistCells(mist: Mist, level: number, turn: number, frame: MistFrame): MistCells {
  const cols = Math.ceil(frame.width / frame.cell);
  const rows = Math.ceil(frame.height / frame.cell);
  const lit = new Uint8Array(cols * rows);
  if (!Number.isFinite(level)) return { cols, rows, lit, count: 0 };
  const nodeCols = Math.ceil(cols / STRIDE) + 1;
  const nodeRows = Math.ceil(rows / STRIDE) + 1;
  const nodes = new Float32Array(nodeCols * nodeRows);
  for (let b = 0; b < nodeRows; b++) {
    for (let a = 0; a < nodeCols; a++) {
      const { x, y } = cellLand(frame, a * STRIDE, b * STRIDE);
      nodes[b * nodeCols + a] = (mist.density(x, y, turn) - level) / SOFT;
    }
  }
  let count = 0;
  for (let row = 0; row < rows; row++) {
    const b = Math.floor(row / STRIDE);
    const fy = (row - b * STRIDE) / STRIDE;
    const bayerRow = (row & 7) * 8;
    for (let col = 0; col < cols; col++) {
      const a = Math.floor(col / STRIDE);
      const fx = (col - a * STRIDE) / STRIDE;
      const i = b * nodeCols + a;
      const top = nodes[i] + (nodes[i + 1] - nodes[i]) * fx;
      const bottom = nodes[i + nodeCols] + (nodes[i + nodeCols + 1] - nodes[i + nodeCols]) * fx;
      const fill = top + (bottom - top) * fy;
      if (Math.min(1, fill) * FILL_CAP > BAYER[bayerRow + (col & 7)]) {
        lit[row * cols + col] = 1;
        count++;
      }
    }
  }
  return { cols, rows, lit, count };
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
 * squares' size, unsmoothed and at one opacity. Nothing is drawn when none is lit.
 */
export function createMistLayer(color: string, alpha: number): MistLayer {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  let scratch: { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | null = null;
  let image: ImageData | null = null;
  return (context, { cols, rows, lit, count }, cell) => {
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
    image ??= scratch.context.createImageData(cols, rows);
    const { data } = image;
    for (let i = 0; i < lit.length; i++) {
      const p = i * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = lit[i] ? 255 : 0;
    }
    scratch.context.putImageData(image, 0, 0);
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.imageSmoothingEnabled = false;
    context.globalAlpha = alpha;
    context.drawImage(scratch.canvas, 0, 0, cols * cell, rows * cell);
    context.restore();
  };
}
