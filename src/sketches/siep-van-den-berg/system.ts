/**
 * The system behind Siep van den Berg's no. 250, as read off the painting.
 *
 * 1. Paint one colour at a time: yellow, red, blue, slate, black.
 * 2. A colour is a few big blocks, mostly tall, a few wide. Taken together they balance
 *    around the centre of the canvas on their own, before the next colour goes on.
 * 3. Paint covers paint, except where blue, slate and black cross each other. Those
 *    overlaps get a colour of their own: white, or grey where black crosses slate.
 * 4. Nothing thin is left: every visible piece, overlaps included, has some width.
 *
 * A composition is made in two passes. `lay` puts each colour down balanced on its own, blind to
 * the others. `settle` then looks at the finished picture and shifts blocks until that holds
 * together too, with every colour still balanced.
 */
import Random from 'canvas-sketch-util/random';

/** Paint order. */
export const LAYERS = ['yellow', 'red', 'blue', 'slate', 'black'] as const;
export type Layer = (typeof LAYERS)[number];
export type Paint = Layer | 'white' | 'grey' | 'bare';

/** Everything is measured in canvas widths, so x runs 0 to 1 and y runs 0 to HEIGHT. */
export const HEIGHT = 1326 / 1599;

export interface Block {
  layer: Layer;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface Piece extends Omit<Block, 'layer'> {
  paint: Paint;
}

type Edge = 'x0' | 'x1' | 'y0' | 'y1';
type Rng = ReturnType<typeof Random.createRandom>;

const measured = (layer: Layer, boxes: number[][]): Block[] =>
  boxes.map(([x0, x1, y0, y1]) => ({
    layer,
    x0: x0 / 1599,
    x1: x1 / 1599,
    y0: y0 / 1599,
    y1: y1 / 1599,
  }));

/** The painting's own blocks, in pixels of a 1599 x 1326 photo. Hidden edges are guesses. */
export const NO_250: Block[] = [
  ...measured('yellow', [
    [606, 960, 0, 935],
    [248, 836, 935, 1326],
    [1410, 1599, 627, 1326],
  ]),
  ...measured('red', [
    [0, 347, 0, 457],
    [248, 606, 457, 935],
    [248, 520, 1191, 1326],
    [606, 960, 129, 315],
    [1092, 1361, 0, 1326],
  ]),
  ...measured('blue', [
    [0, 248, 457, 1326],
    [960, 1217, 0, 1054],
    [1361, 1599, 0, 627],
  ]),
  ...measured('slate', [
    [347, 606, 0, 614],
    [836, 1092, 315, 1326],
    [1154, 1410, 710, 1326],
  ]),
  ...measured('black', [
    [152, 411, 340, 986],
    [508, 770, 129, 1103],
    [285, 924, 935, 1191],
    [1298, 1542, 378, 1191],
  ]),
];

/** What a layer leaves behind where it lands on what is already there. */
export function over(under: Paint, layer: Layer): Paint {
  if (layer === 'slate') return under === 'blue' ? 'white' : 'slate';
  if (layer === 'black') {
    if (under === 'blue' || under === 'black') return 'white';
    if (under === 'slate') return 'grey';
    return 'black'; // on yellow and red, and back to black on a white or grey overlap
  }
  return layer;
}

const cuts = (values: number[], end: number) =>
  [0, end, ...values].sort((a, b) => a - b).filter((v, i, all) => v >= 0 && v <= end && v !== all[i - 1]);

/** Paint the blocks in order on the grid their edges make. Row by row, `cells[row][column]`. */
export function paint(blocks: Block[]) {
  const xs = cuts(
    blocks.flatMap((b) => [b.x0, b.x1]),
    1,
  );
  const ys = cuts(
    blocks.flatMap((b) => [b.y0, b.y1]),
    HEIGHT,
  );
  const cells: Paint[][] = ys.slice(1).map(() => xs.slice(1).map(() => 'bare' as Paint));
  /** Cells where three of blue, slate and black meet, which the painting never does. */
  let triples = 0;
  for (const b of blocks) {
    for (let j = ys.indexOf(b.y0); ys[j] < b.y1; j++) {
      for (let i = xs.indexOf(b.x0); xs[i] < b.x1; i++) {
        const was = cells[j][i];
        if (b.layer === 'black' && (was === 'white' || was === 'grey')) {
          triples += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
        }
        cells[j][i] = over(was, b.layer);
      }
    }
  }
  return { xs, ys, cells, triples };
}

/** The painted result as rectangles, runs of one colour joined along each row. */
export function pieces(blocks: Block[]): Piece[] {
  const { xs, ys, cells } = paint(blocks);
  const out: Piece[] = [];
  cells.forEach((row, j) => {
    let start = 0;
    row.forEach((p, i) => {
      if (row[i + 1] === p) return;
      if (p !== 'bare') out.push({ paint: p, x0: xs[start], x1: xs[i + 1], y0: ys[j], y1: ys[j + 1] });
      start = i + 1;
    });
  });
  return out;
}

export interface Balance {
  /** Share of the canvas the blocks cover. */
  area: number;
  /** How far their centre of weight sits from the middle, as a share of each side. */
  dx: number;
  dy: number;
  off: number;
}

/**
 * How a set of blocks of one colour sits on the canvas, with nothing painted over it. Where two
 * cross, the crossing counts once. Three never meet: the rules below see to that.
 */
export function balance(blocks: Block[]): Balance {
  let area = 0;
  let mx = 0;
  let my = 0;
  const add = (x0: number, x1: number, y0: number, y1: number, sign: number) => {
    const a = (x1 - x0) * (y1 - y0) * sign;
    area += a;
    mx += (a * (x0 + x1)) / 2;
    my += (a * (y0 + y1)) / 2;
  };
  blocks.forEach((p, i) => {
    add(p.x0, p.x1, p.y0, p.y1, 1);
    for (let k = i + 1; k < blocks.length; k++) {
      const q = blocks[k];
      const x0 = Math.max(p.x0, q.x0);
      const x1 = Math.min(p.x1, q.x1);
      const y0 = Math.max(p.y0, q.y0);
      const y1 = Math.min(p.y1, q.y1);
      if (x1 > x0 && y1 > y0) add(x0, x1, y0, y1, -1);
    }
  });
  const dx = mx / area - 0.5;
  const dy = my / area / HEIGHT - 0.5;
  return { area: area / HEIGHT, dx, dy, off: Math.sqrt(dx * dx + dy * dy) };
}

export interface Rules {
  /** Furthest a colour's weight may sit from the middle. The painting's five reach 0.095. */
  maxOff: number;
  /** Narrowest visible piece. The painting's overlaps go down to 0.032. */
  minPiece: number;
  /** Width of a blue, slate or black block. The painting's are 0.15 to 0.165. */
  module: number;
}

export const RULES: Rules = { maxOff: 0.1, minPiece: 0.04, module: 0.16 };

/** Share of the canvas each paint is left with in the painting. */
const SHARES: Record<Paint, number> = {
  yellow: 0.09,
  red: 0.16,
  blue: 0.2,
  slate: 0.15,
  black: 0.21,
  white: 0.125,
  grey: 0.067,
  bare: 0,
};

/**
 * What the painting shows once everything is covered: how far each paint's visible weight sits from
 * the middle. Blue, slate, black and the overlaps still balance. Yellow and red, which the rest is
 * painted over, do not, so they are given their own slack.
 */
const VISIBLE_OFF: Record<Exclude<Paint, 'bare'>, number> = {
  yellow: 0.15,
  red: 0.21,
  blue: 0.09,
  slate: 0.09,
  black: 0.09,
  white: 0.09,
  grey: 0.09,
};
/** How far a paint is scattered around its own middle. The painting's tightest is white, 0.31. */
const MIN_SPREAD = 0.28;
/** Smallest patch of a paint, as a share of the canvas. Red comes in bigger pieces than the rest. */
const MIN_PATCH = 0.003;
const MIN_RED_PATCH = 0.0075;
/** Most patches of red, and of white. The painting has six of each. */
const MAX_PATCHES = 6;
/** Tall white bars narrower than this, and four times as tall as wide: at most two. */
const SLIM = 0.065;
const MAX_SLIM = 2;

export interface Report {
  /** Zero when every rule is met. */
  faults: number;
  bare: number;
  thin: number;
  shares: Record<Paint, number>;
  balance: Record<Layer, Balance>;
}

/** Every white and grey the blocks make by crossing. */
function overlaps(blocks: Block[]): Piece[] {
  const out: Piece[] = [];
  const crossers = blocks.filter(modular);
  for (let i = 0; i < crossers.length; i++) {
    const p = crossers[i];
    for (let k = i + 1; k < crossers.length; k++) {
      const q = crossers[k];
      const x0 = Math.max(p.x0, q.x0);
      const x1 = Math.min(p.x1, q.x1);
      if (x1 <= x0) continue;
      const y0 = Math.max(p.y0, q.y0);
      const y1 = Math.min(p.y1, q.y1);
      if (y1 <= y0) continue;
      const made = over(p.layer, q.layer);
      if (made === 'white' || made === 'grey') out.push({ paint: made, x0, x1, y0, y1 });
    }
  }
  return out;
}

const sq = (v: number) => v * v;
const above = (v: number, limit: number) => Math.max(0, v - limit);

/** Length of the run of one colour through each cell, along a row or a column. */
function runs(line: Paint[], at: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < line.length; ) {
    let end = i;
    while (line[end + 1] === line[i]) end++;
    const length = at[end + 1] - at[i];
    for (; i <= end; i++) out.push(length);
  }
  return out;
}

/** One colour alone: balanced, big enough, and its blocks kept apart. */
function judgeLayer(layer: Layer, own: Block[], rules: Rules) {
  const b = balance(own);
  let same = 0;
  let crossings = 0;
  // Two blocks of one colour keep apart. Black may cross black, but only as a real overlap.
  own.forEach((p, i) => {
    for (let k = i + 1; k < own.length; k++) {
      const q = own[k];
      const w = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
      const h = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
      if (layer === 'black') {
        if (Math.min(w, h) > 0) {
          crossings++;
          same += above(rules.minPiece, Math.min(w, h));
        } else if (Math.min(w, h) > -rules.minPiece && Math.max(w, h) > 0) same += 0.1;
      } else if (layer === 'blue' || layer === 'slate') {
        if (h > -rules.minPiece) same += above(w, -rules.minPiece) * 4;
      } else if (Math.min(w, h) > 0) same += Math.min(w, h);
    }
  });
  const crossing = layer !== 'black' ? 0 : crossings === 0 ? 1 : above(crossings, 2);
  return {
    balance: b,
    // Every colour of the painting covers between 0.27 and 0.37 of the canvas.
    faults:
      above(b.off, rules.maxOff) * 12 +
      (sq(above(b.area, 0.38)) + sq(above(0.26, b.area))) * 20 +
      same * 3 +
      crossing * 0.2,
  };
}

interface Patch {
  paint: Paint;
  area: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Cells of one paint that touch, joined into patches. */
function patches({ xs, ys, cells }: ReturnType<typeof paint>): Patch[] {
  const out: Patch[] = [];
  const cols = xs.length - 1;
  const seen = new Uint8Array(cols * cells.length);
  const stack: number[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start]) continue;
    const p = cells[Math.floor(start / cols)][start % cols];
    const patch: Patch = { paint: p, area: 0, x0: 1, x1: 0, y0: HEIGHT, y1: 0 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const n = stack.pop()!;
      const i = n % cols;
      const j = (n - i) / cols;
      patch.area += ((xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j])) / HEIGHT;
      patch.x0 = Math.min(patch.x0, xs[i]);
      patch.x1 = Math.max(patch.x1, xs[i + 1]);
      patch.y0 = Math.min(patch.y0, ys[j]);
      patch.y1 = Math.max(patch.y1, ys[j + 1]);
      const visit = (m: number, k: number, l: number) => {
        if (seen[m] || cells[l][k] !== p) return;
        seen[m] = 1;
        stack.push(m);
      };
      if (i > 0) visit(n - 1, i - 1, j);
      if (i < cols - 1) visit(n + 1, i + 1, j);
      if (j > 0) visit(n - cols, i, j - 1);
      if (j < cells.length - 1) visit(n + cols, i, j + 1);
    }
    out.push(patch);
  }
  return out;
}

/** The finished picture, held up against what no. 250 looks like finished. */
function judgePicture(painted: ReturnType<typeof paint>, shares: Record<Paint, number>): number {
  const { xs, ys, cells } = painted;
  const sums = {} as Record<Paint, [number, number, number]>;
  cells.forEach((row, j) =>
    row.forEach((p, i) => {
      const w = xs[i + 1] - xs[i];
      const h = (ys[j + 1] - ys[j]) / HEIGHT;
      const x = (xs[i] + xs[i + 1]) / 2 - 0.5;
      const y = (ys[j] + ys[j + 1]) / 2 / HEIGHT - 0.5;
      const s = (sums[p] ??= [0, 0, 0]);
      s[0] += w * h * x;
      s[1] += w * h * y;
      s[2] += w * h * (x * x + y * y + (w * w + h * h) / 12);
    }),
  );
  let faults = 0;
  for (const p of Object.keys(VISIBLE_OFF) as (keyof typeof VISIBLE_OFF)[]) {
    if (!shares[p]) {
      faults += 0.5;
      continue;
    }
    const x = sums[p][0] / shares[p];
    const y = sums[p][1] / shares[p];
    const off = Math.sqrt(x * x + y * y);
    const spread = Math.sqrt(Math.max(0, sums[p][2] / shares[p] - off * off));
    faults += above(off, VISIBLE_OFF[p]) * 3 + above(MIN_SPREAD, spread) * 2;
    // Within a quarter of the painting's own share.
    faults += above(Math.abs(shares[p] - SHARES[p]) / SHARES[p], 0.25) * 0.5;
  }
  let red = 0;
  let white = 0;
  let slim = 0;
  for (const q of patches(painted)) {
    if (q.paint === 'red') red++;
    const least = q.paint === 'red' ? MIN_RED_PATCH : MIN_PATCH;
    if (q.area < least) faults += 0.02 + (least - q.area) * 5;
    if (q.paint !== 'white') continue;
    white++;
    if (q.x1 - q.x0 < SLIM && q.y1 - q.y0 > 4 * (q.x1 - q.x0)) slim++;
  }
  return faults + (above(red, MAX_PATCHES) + above(white, MAX_PATCHES) + above(slim, MAX_SLIM)) * 0.05;
}

/** Hold a composition up against the rules, the finished picture's included. */
export const judge = (blocks: Block[], rules: Rules): Report => weigh(blocks, rules, Infinity)!;

/** The same, giving up as soon as the faults pass `limit`: cheap rules first, painting last. */
function weigh(blocks: Block[], rules: Rules, limit: number): Report | null {
  const layers = {} as Record<Layer, Balance>;
  let faults = 0;
  for (const layer of LAYERS) {
    const own = judgeLayer(
      layer,
      blocks.filter((b) => b.layer === layer),
      rules,
    );
    layers[layer] = own.balance;
    faults += own.faults;
  }
  if (faults >= limit) return null;

  // Each overlap stays a plain rectangle: two of the same colour never share a side.
  const marks = overlaps(blocks);
  marks.forEach((p, i) => {
    for (let k = i + 1; k < marks.length; k++) {
      const q = marks[k];
      if (p.paint !== q.paint) continue;
      const w = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0);
      const h = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
      if (Math.min(w, h) >= 0 && Math.max(w, h) > 0) faults += 0.1 + Math.max(w, h) * 0.3;
    }
  });
  if (faults >= limit) return null;

  const painted = paint(blocks);
  const { xs, ys, cells, triples } = painted;
  const shares = { yellow: 0, red: 0, blue: 0, slate: 0, black: 0, white: 0, grey: 0, bare: 0 };
  const across = cells.map((row) => runs(row, xs));
  const down = xs.slice(1).map((_, i) =>
    runs(
      cells.map((row) => row[i]),
      ys,
    ),
  );
  let thin = 0;
  cells.forEach((row, j) =>
    row.forEach((p, i) => {
      const w = xs[i + 1] - xs[i];
      const h = ys[j + 1] - ys[j];
      shares[p] += (w * h) / HEIGHT;
      // A strip costs its length, however thin it is, so shaving it thinner never pays.
      if (across[j][i] < rules.minPiece) thin += (h * w) / across[j][i];
      if (down[i][j] < rules.minPiece) thin += (w * h) / down[i][j];
    }),
  );

  const { bare } = shares;
  faults += (bare > 0 ? 0.08 + bare * 10 : 0) + thin + (triples > 0 ? 0.08 + triples * 10 : 0);
  if (faults >= limit) return null;
  faults += judgePicture(painted, shares);
  return { faults, bare, thin, shares, balance: layers };
}

type Stance = 'top' | 'bottom' | 'float';

/** A tall block of the given width, hung from the top, stood on the bottom, or left floating. */
function tall(rng: Rng, layer: Layer, width: number, stance: Stance, heights: [number, number]) {
  const h = rng.range(...heights) * HEIGHT;
  const x0 = rng.range(0, 1 - width);
  const y0 = stance === 'top' ? 0 : stance === 'bottom' ? HEIGHT - h : rng.range(0.07, HEIGHT - 0.07 - h);
  return { layer, x0, x1: x0 + width, y0, y1: stance === 'bottom' ? HEIGHT : y0 + h };
}

/** A first throw. Sizes and stances follow the painting, places are random. */
function throwBlocks(rng: Rng, rules: Rules): Block[] {
  const m = () => rules.module * rng.range(0.95, 1.05);
  const flip = (s: Stance): Stance => (s === 'top' ? 'bottom' : 'top');
  const first = rng.pick(['top', 'bottom']) as Stance;
  const y: Block[] = [
    tall(rng, 'yellow', rng.range(0.18, 0.25), first, [0.55, 0.75]),
    tall(rng, 'yellow', rng.range(0.32, 0.42), flip(first), [0.25, 0.35]),
    tall(rng, 'yellow', rng.range(0.11, 0.2), rng.pick(['top', 'bottom']), [0.45, 0.65]),
  ];
  const r: Block[] = [
    tall(rng, 'red', rng.range(0.18, 0.25), 'top', [0.3, 0.5]),
    tall(rng, 'red', rng.range(0.18, 0.25), 'float', [0.3, 0.5]),
    tall(rng, 'red', rng.range(0.15, 0.2), 'bottom', [0.6, 1]),
    tall(rng, 'red', rng.range(0.16, 0.25), 'float', [0.12, 0.2]),
    tall(rng, 'red', rng.range(0.16, 0.25), rng.pick(['top', 'bottom']), [0.12, 0.2]),
  ];
  // Two of the three hang from one side and the third from the other, or the colour tips over.
  const three = (layer: Layer): Block[] => {
    const s = rng.pick(['top', 'bottom']) as Stance;
    return [s, flip(s), rng.pick([s, flip(s)]) as Stance].map((stance) =>
      tall(rng, layer, m(), stance, [0.45, 0.82]),
    );
  };
  const k: Block[] = [
    tall(rng, 'black', m(), 'float', [0.45, 0.76]),
    tall(rng, 'black', m(), 'float', [0.45, 0.76]),
    tall(rng, 'black', m(), 'float', [0.45, 0.76]),
    tall(rng, 'black', rng.range(0.32, 0.45), 'float', [0.18, 0.21]),
  ];
  return [...y, ...r, ...three('blue'), ...three('slate'), ...k];
}

const EDGES: Edge[] = ['x0', 'x1', 'y0', 'y1'];
const modular = (b: Block) => b.layer === 'blue' || b.layer === 'slate' || b.layer === 'black';

/** Size limits per layer, as [narrowest, widest] by [shortest, tallest]. */
function fits(b: Block, rules: Rules): boolean {
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  if (b.x0 < 0 || b.y0 < 0 || b.x1 > 1 || b.y1 > HEIGHT) return false;
  const within = (v: number, lo: number, hi: number) => v >= lo - 1e-9 && v <= hi + 1e-9;
  if (modular(b)) {
    const thick = Math.min(w, h);
    if (!within(thick, rules.module * 0.92, rules.module * 1.06)) return false;
    if (b.layer !== 'black') return w < h && within(h / HEIGHT, 0.42, 0.85);
    // Black never touches the edge of the canvas.
    const clear = Math.min(b.x0, b.y0, 1 - b.x1, HEIGHT - b.y1);
    return clear >= 0.035 && within(Math.max(w, h), 0.36, 0.64);
  }
  if (b.layer === 'yellow') return within(w, 0.11, 0.45) && within(h / HEIGHT, 0.24, 0.78);
  return within(w, 0.13, 0.3) && within(h / HEIGHT, 0.1, 1);
}

// Browsers round exp, log and cos differently, and one rounding is enough to end up somewhere
// else. A seed has to give the same picture everywhere, so these use plain arithmetic.

/** A bell-shaped step, about `reach` either way. */
const jitter = (rng: Rng, reach: number) =>
  (rng.value() + rng.value() + rng.value() + rng.value() - 2) * reach * 1.7;

/** How much worse a step may be, in units of heat: mostly a little, now and then a lot. */
const slack = (rng: Rng) => 0.7 * (1 / (rng.value() + 0.05) - 0.95);

/** Nudge one block: slide it, stretch it, or line one of its edges up with another block's. */
function nudge(rng: Rng, blocks: Block[], rules: Rules, reach: number): Block[] | null {
  const n = rng.rangeFloor(blocks.length);
  const b = { ...blocks[n] };
  const slide = (vertical: boolean, by: number) => {
    if (vertical) {
      b.y0 += by;
      b.y1 += by;
    } else {
      b.x0 += by;
      b.x1 += by;
    }
  };
  const kind = rng.value();
  if (kind < 0.25) slide(rng.chance(0.5), jitter(rng, reach));
  else if (kind < 0.4) b[rng.pick(EDGES) as Edge] += jitter(rng, reach);
  else if (kind < 0.92) {
    const edge = rng.pick(EDGES) as Edge;
    const vertical = edge[0] === 'y';
    const other = rng.pick(blocks) as Block;
    const end = vertical ? HEIGHT : 1;
    const lines = vertical ? [other.y0, other.y1] : [other.x0, other.x1];
    const to = rng.chance(0.15) ? rng.pick([0, end]) : rng.pick(lines);
    // Far edges would be a leap, near ones are the point.
    if (Math.abs(to - b[edge]) > 0.05 + reach * 3) return null;
    if (rng.chance(0.5)) slide(vertical, to - b[edge]);
    else b[edge] = to;
  } else {
    // Swap places sideways with a block of the same family.
    const k = rng.rangeFloor(blocks.length);
    const other = blocks[k];
    if (k === n || modular(b) !== modular(other)) return null;
    const c = { ...other };
    const cb = (b.x0 + b.x1) / 2;
    const cc = (c.x0 + c.x1) / 2;
    slide(false, cc - cb);
    c.x0 += cb - cc;
    c.x1 += cb - cc;
    if (!fits(b, rules) || !fits(c, rules)) return null;
    return blocks.map((q, i) => (i === n ? b : i === k ? c : q));
  }
  // Coloured columns stay tied to the top or the bottom.
  if ((b.layer === 'blue' || b.layer === 'slate') && b.y0 > 0 && b.y1 < HEIGHT) {
    if (blocks[n].y0 <= 0) b.y0 = 0;
    else b.y1 = HEIGHT;
  }
  return fits(b, rules) ? blocks.map((q, i) => (i === n ? b : q)) : null;
}

const LAY_STEPS = 1500;

/** First pass: each colour goes down on its own, nudged until it balances. Blind to the others. */
export function lay(seed: string | number, rules: Rules = RULES): Block[] {
  const rng = Random.createRandom(`${seed}/lay`);
  const thrown = throwBlocks(rng, rules);
  return LAYERS.flatMap((layer) => {
    let best = thrown.filter((b) => b.layer === layer);
    let faults = judgeLayer(layer, best, rules).faults;
    for (let i = 0; i < LAY_STEPS && faults > CLEAN; i++) {
      const next = nudge(rng, best, rules, 0.1);
      if (!next) continue;
      const then = judgeLayer(layer, next, rules).faults;
      if (then > faults) continue;
      best = next;
      faults = then;
    }
    return best;
  });
}

export interface Settled {
  blocks: Block[];
  report: Report;
}

export interface Composition extends Settled {
  /** The blocks as the first pass left them. */
  laid: Block[];
}

/** Close enough. Bare canvas or a thin strip costs ten times this, so only a hair over a limit passes. */
const CLEAN = 0.003;
const THROWS = 12;
const ROUNDS = 4;
const STEPS = 8000;
const REACH = 0.08;
/** How much worse a step may leave the picture, early in the first round and in the later ones. */
const LOOSE = 0.05;
const GENTLE = 0.01;

/**
 * One round of settling. Better is always taken, worse less and less often. Stops as soon as no
 * rule is broken.
 */
function round(rng: Rng, from: Settled, rules: Rules, hot: number): Settled {
  let { blocks, report: now } = from;
  let best = from;
  for (let i = 0; i < STEPS && best.report.faults > CLEAN; i++) {
    const t = i / STEPS;
    const next = nudge(rng, blocks, rules, REACH * (1 - t) + 0.01);
    if (!next) continue;
    const limit = now.faults + (hot * sq(1 - t) + 1e-5) * slack(rng);
    const then = weigh(next, rules, limit);
    if (then && then.faults < limit) {
      blocks = next;
      now = then;
      if (now.faults < best.report.faults) best = { blocks, report: now };
    }
  }
  return best;
}

/**
 * Second pass: all layers are in, so look at the finished picture and nudge blocks until it holds.
 * The first round is loose. Later ones shake the best so far, more gently. Every colour's own
 * balance stays among the rules, so none tips over on the way.
 */
export function settle(seed: string | number, laid: Block[], rules: Rules = RULES): Settled {
  const rng = Random.createRandom(`${seed}/settle`);
  let best: Settled = { blocks: laid, report: judge(laid, rules) };
  for (let i = 0; i < ROUNDS && best.report.faults > CLEAN; i++) {
    best = round(rng, best, rules, i ? GENTLE : LOOSE);
  }
  return best;
}

/**
 * A new composition. The same seed always gives the same one. Some layings cannot be settled by
 * nudging, so after a few rounds it lays the colours again.
 */
export function compose(seed: string | number, rules: Rules = RULES): Composition {
  let best: Composition | undefined;
  for (let i = 0; i < THROWS && !(best && best.report.faults <= CLEAN); i++) {
    const laid = lay(`${seed}/${i}`, rules);
    const then = { laid, ...settle(`${seed}/${i}`, laid, rules) };
    if (!best || then.report.faults < best.report.faults) best = then;
  }
  return best!;
}
