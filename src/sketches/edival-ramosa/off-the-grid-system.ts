import Random from 'canvas-sketch-util/random';

/**
 * Figures in the vocabulary of Edival Ramosa's untitled print of 1971, and the grid that carries
 * them. A figure is a head, two cells by two, stacked with a base, two cells by one. Everything is
 * composed once, on a strict grid, in cells. Nothing here knows about pixels or about drift: the
 * sketch moves the grid lines and maps every point through them, one axis at a time.
 */

export const INK_NAMES = [
  'lilac',
  'violet',
  'orange',
  'red',
  'green',
  'gold',
  'sky',
  'black',
] as const;
export type Ink = (typeof INK_NAMES)[number];
export type Point = [number, number];
/** A closed shape when it has a fill, a drawn line when it has none. */
export type Shape = { points: Point[]; fill: Ink | null };
type Rng = ReturnType<typeof Random.createRandom>;

// The print's proportions, with the radius of a target as 1 cell.
const RADII = [1, 0.7, 0.51, 0.33, 0.21];
/** The strip between a figure and the frame ruled round it. Lines overrun the frame by as much. */
const STRIP = 0.2;
const GAP = 0.9;
const MARGIN = 0.7;
const FIGURE_W = 2 + STRIP * 2;
const FIGURE_H = 3;

// ---------------------------------------------------------------- shapes

const TAU = Math.PI * 2;

const arc = (cx: number, cy: number, r: number, from: number, to: number): Point[] => {
  // A multiple of four, so a full circle has a point on each axis, where the map can bend.
  const steps = Math.max(4, Math.ceil(((to - from) / TAU) * 40) * 4);
  return Array.from({ length: steps + 1 }, (_, i): Point => {
    const a = from + ((to - from) * i) / steps;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
};
const disc = (cx: number, cy: number, r: number, fill: Ink): Shape => ({
  points: arc(cx, cy, r, 0, TAU),
  fill,
});
/** Quarter k of a disc, clockwise from the lower right. */
const quarter = (cx: number, cy: number, r: number, k: number, fill: Ink): Shape => ({
  points: [[cx, cy], ...arc(cx, cy, r, (k * TAU) / 4, ((k + 1) * TAU) / 4)],
  fill,
});
/** The part of a disc below a chord `drop` under its centre; the arc alone when there's no fill. */
const segment = (cx: number, cy: number, r: number, drop: number, fill: Ink | null): Shape => {
  const a = Math.asin(drop / r);
  return { points: arc(cx, cy, r, a, Math.PI - a), fill };
};
const bar = (x0: number, y0: number, x1: number, y1: number, fill: Ink): Shape => ({
  points: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ],
  fill,
});

// ---------------------------------------------------------------- figures

/** Ring colours run from the outside in. */
type Head =
  | { kind: 'target'; rings: Ink[] }
  /** One colour above a chord with its rings only ruled, and every ring painted below it. */
  | { kind: 'split'; above: Ink; centre: Ink; rings: Ink[] }
  /** Each quarter swallows some rings: the ring outside spreads in over them. */
  | { kind: 'pinwheel'; quarters: Ink[][] }
  /** A target under a triangle, one or two eighths wide, from the centre to the corners. */
  | { kind: 'wedge'; rings: Ink[]; wedge: Ink; eighths: number[] };
type Base =
  | { kind: 'bowl'; rim: Ink; bowl: Ink }
  | { kind: 'beads'; bar: Ink; bead: Ink; fans: Ink[][] }
  | { kind: 'bars'; thin: Ink; thick: Ink };
export type Figure = { head: Head; base: Base; baseOnTop: boolean };

/** The corners and midpoints of the head's square, every 45 degrees clockwise from the right. */
const COMPASS: Point[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

const headShapes = (head: Head, cy: number): Shape[] => {
  if (head.kind === 'split') {
    return [
      disc(0, cy, 1, head.above),
      ...RADII.slice(1, 4).map((r): Shape => ({ points: arc(0, cy, r, 0, TAU), fill: null })),
      ...head.rings.map((ink, i) => segment(0, cy, RADII[i], RADII[4], ink)),
      disc(0, cy, RADII[4], head.centre),
    ];
  }
  if (head.kind === 'pinwheel') {
    return RADII.flatMap((r, i) =>
      head.quarters.flatMap((inks, k) =>
        i > 0 && inks[i] === inks[i - 1] ? [] : [quarter(0, cy, r, k, inks[i])],
      ),
    );
  }
  const rings = head.rings.map((ink, i) => disc(0, cy, RADII[i], ink));
  if (head.kind === 'target') return rings;
  const corners = [...head.eighths, head.eighths[head.eighths.length - 1] + 1];
  const points = corners.map((e): Point => [COMPASS[e % 8][0], cy + COMPASS[e % 8][1]]);
  return [...rings, { points: [[0, cy], ...points], fill: head.wedge }];
};

const baseShapes = (base: Base, top: number, flip: boolean): Shape[] => {
  // Drawn hanging below the head; turned over when it sits on top.
  const shapes: Shape[] = [];
  if (base.kind === 'bars') {
    shapes.push(bar(-1, 0, 1, 1 / 3, base.thin), bar(-1, 1 / 3, 1, 1, base.thick));
    // The print keeps the thin bar uppermost both ways.
    return shapes.map((s) => ({ ...s, points: s.points.map(([x, y]): Point => [x, y + top]) }));
  }
  if (base.kind === 'bowl') {
    // The head's own circle again, its centre just above the line, with a rim out to the frame.
    shapes.push(segment(0, -STRIP, 1 + STRIP, STRIP, base.rim));
    shapes.push(segment(0, -STRIP, 1, STRIP, base.bowl));
    shapes.push(...RADII.slice(1, 4).map((r) => segment(0, -STRIP, r, STRIP, null)));
  } else {
    shapes.push(bar(-1, 0, 1, 1 / 3, base.bar));
    [-2 / 3, 0, 2 / 3].forEach((x) => shapes.push(disc(x, 1 / 6, 0.155, base.bead)));
    base.fans.forEach((inks, i) =>
      inks.forEach((ink, k) =>
        shapes.push(quarter(-1 + (i * 2) / 3, 1 / 3, (2 / 3) * FAN_RADII[k], 0, ink)),
      ),
    );
  }
  return shapes.map((s) => ({
    ...s,
    points: s.points.map(([x, y]): Point => [x, top + (flip ? 1 - y : y)]),
  }));
};
const FAN_RADII = [1, 0.71, 0.49, 0.27];

/** The ruled lines: frame, axes, edges and diagonals, all running past what they construct. */
const figureRules = ({ base, baseOnTop }: Figure, cy: number): Point[][] => {
  const frame = 1 + STRIP;
  const lines: Point[][] = [-frame, -1, 0, 1, frame].map((x) => [
    [x, -STRIP],
    [x, FIGURE_H + STRIP],
  ]);
  const ys = [0, cy, cy + (baseOnTop ? -1 : 1), FIGURE_H];
  const third = base.kind === 'beads' && baseOnTop ? 2 / 3 : 1 / 3;
  if (base.kind !== 'bowl') ys.push((baseOnTop ? 0 : 2) + third);
  ys.forEach((y) =>
    lines.push([
      [-frame, y],
      [frame, y],
    ]),
  );
  // A diagonal goes corner, centre, corner: on the strict grid that is one straight line.
  const reach = (toBase: boolean) => (toBase && base.kind === 'bowl' ? 1 : frame);
  const up = reach(baseOnTop);
  const down = reach(!baseOnTop);
  [-1, 1].forEach((s) =>
    lines.push([
      [-s * up, cy - up],
      [-s, cy - 1],
      [0, cy],
      [s, cy + 1],
      [s * down, cy + down],
    ]),
  );
  return lines;
};

// ---------------------------------------------------------------- choosing figures

/** Ramosa's own four, read off a photo of the print. */
const PRINT: Figure[] = [
  {
    head: {
      kind: 'split',
      above: 'lilac',
      centre: 'red',
      rings: ['orange', 'gold', 'green', 'violet'],
    },
    base: { kind: 'bowl', rim: 'orange', bowl: 'lilac' },
    baseOnTop: false,
  },
  {
    head: {
      kind: 'pinwheel',
      quarters: [
        ['orange', 'lilac', 'green', 'red', 'gold'],
        ['violet', 'violet', 'green', 'red', 'gold'],
        ['violet', 'lilac', 'lilac', 'red', 'gold'],
        ['violet', 'lilac', 'green', 'green', 'gold'],
      ],
    },
    base: {
      kind: 'beads',
      bar: 'black',
      bead: 'gold',
      fans: [
        ['orange', 'violet', 'lilac', 'red'],
        ['violet', 'lilac', 'green', 'red'],
        ['lilac', 'green', 'violet', 'red'],
      ],
    },
    baseOnTop: false,
  },
  {
    head: {
      kind: 'wedge',
      rings: ['orange', 'sky', 'black', 'violet', 'gold'],
      wedge: 'green',
      eighths: [1, 2],
    },
    base: { kind: 'bars', thin: 'black', thick: 'green' },
    baseOnTop: true,
  },
  {
    head: {
      kind: 'wedge',
      rings: ['lilac', 'green', 'violet', 'gold', 'red'],
      wedge: 'green',
      eighths: [5],
    },
    base: { kind: 'bars', thin: 'violet', thick: 'orange' },
    baseOnTop: true,
  },
];

/** `count` different inks, none of them in `not`. */
const inks = (rng: Rng, count: number, not: Ink[] = []): Ink[] =>
  rng.shuffle(INK_NAMES.filter((ink) => !not.includes(ink))).slice(0, count);

const makeHead = (rng: Rng, kind: Head['kind'], baseOnTop: boolean): Head => {
  if (kind === 'split') {
    const [above, centre, ...rings] = inks(rng, 6);
    return { kind, above, centre, rings };
  }
  const rings = inks(rng, 5);
  if (kind === 'target') return { kind, rings };
  if (kind === 'wedge') {
    const [wedge] = inks(rng, 1, rings);
    // Opens up or down, away from the sides, where nothing would hold its edge.
    const down = baseOnTop ? rng.chance(0.7) : rng.chance(0.3);
    const first = down ? 1 : 5;
    const eighths = rng.pick([[first], [first + 1], [first, first + 1]]);
    return { kind, rings, wedge, eighths };
  }
  // One quarter keeps every ring, and has the outer colour to itself. In each of the others a
  // different ring is swallowed by the ring outside it.
  const [lone] = inks(rng, 1, rings);
  const eaten = rng.shuffle([1, 2, 3]);
  const turn = rng.rangeFloor(4);
  const quarters = Array.from({ length: 4 }, (_, k) => {
    const q = (k + turn) % 4;
    if (q === 0) return [lone, ...rings.slice(1)];
    return rings.map((ink, i) => (i === eaten[q - 1] ? rings[i - 1] : ink));
  });
  return { kind, quarters };
};

const makeBase = (rng: Rng, kind: Base['kind'], not: Ink[]): Base => {
  const [a, b, c] = inks(rng, 3, not);
  if (kind === 'bowl') return { kind, rim: a, bowl: b };
  if (kind === 'bars') return { kind, thin: a, thick: b };
  const fans = Array.from({ length: 3 }, () => [...inks(rng, 3, [a, c]), c]);
  return { kind, bar: a, bead: b, fans };
};

const outerInks = (head: Head): Ink[] => {
  if (head.kind === 'split') return [head.above, head.rings[0]];
  if (head.kind === 'pinwheel') return [...new Set(head.quarters.map((q) => q[0]))];
  return [head.rings[0]];
};

/** Deals every kind of head and base once before any comes round again. Seed 0 is the print. */
export const makeFigures = (seed: number, count: number): Figure[] => {
  const rng = Random.createRandom(`ramosa-${seed}`);
  const deal = <T>(kinds: T[]): T[] =>
    Array.from({ length: Math.ceil(count / kinds.length) }, () => rng.shuffle(kinds)).flat();
  const heads = deal<Head['kind']>(['target', 'split', 'pinwheel', 'wedge']);
  const bases = deal<Base['kind']>(['bowl', 'beads', 'bars', 'bars']);
  const made = Array.from({ length: count }, (_, i): Figure => {
    const baseOnTop = rng.chance(0.5);
    const head = makeHead(rng, heads[i], baseOnTop);
    return { head, base: makeBase(rng, bases[i], outerInks(head)), baseOnTop };
  });
  return seed === 0 ? made.map((f, i) => PRINT[i] ?? f) : made;
};

// ---------------------------------------------------------------- the grid

type Span = 'margin' | 'gap' | 'strip' | 'cell';
/** One axis of the sheet: what lies between each pair of neighbouring grid lines, and how wide. */
export type Axis = { spans: Span[]; widths: number[] };

const STRICT: Record<Span, number> = { margin: MARGIN, gap: GAP, strip: STRIP, cell: 1 };

const makeAxis = (count: number, figure: Span[]): Axis => {
  const spans: Span[] = ['margin'];
  for (let i = 0; i < count; i++) spans.push(...(i ? (['gap'] as Span[]) : []), ...figure);
  spans.push('margin');
  return { spans, widths: spans.map((s) => STRICT[s]) };
};

export const makeSheet = (cols: number, rows: number) => {
  const x = makeAxis(cols, ['strip', 'cell', 'cell', 'strip']);
  const y = makeAxis(rows, ['cell', 'cell', 'cell']);
  const total = (axis: Axis) => axis.widths.reduce((a, b) => a + b, 0);
  return { x, y, width: total(x), height: total(y) };
};

/** Every shape and ruled line on the sheet, in cells. */
export const layFigures = (figures: Figure[], cols: number) => {
  const shapes: Shape[] = [];
  const rules: Point[][] = [];
  figures.forEach((figure, i) => {
    const dx = MARGIN + (i % cols) * (FIGURE_W + GAP) + FIGURE_W / 2;
    const dy = MARGIN + Math.floor(i / cols) * (FIGURE_H + GAP);
    const place = (points: Point[]) => points.map(([x, y]): Point => [x + dx, y + dy]);
    const cy = figure.baseOnTop ? 2 : 1;
    [
      ...baseShapes(figure.base, figure.baseOnTop ? 0 : 2, figure.baseOnTop),
      ...headShapes(figure.head, cy),
    ].forEach((s) => shapes.push({ ...s, points: place(s.points) }));
    rules.push(...figureRules(figure, cy).map(place));
  });
  return { shapes, rules };
};

/**
 * Loose widths for an axis. Each run of cells keeps a total of its own and divides it unevenly,
 * never into near equals, so no head can come out round by luck. The margins stay put, and the rest
 * is scaled so the sheet keeps its size.
 */
const loosen = (rng: Rng, { spans, widths }: Axis, lean: number): number[] => {
  const loose = [...widths];
  for (let i = 0; i < spans.length; i++) {
    if (spans[i] === 'gap') loose[i] *= rng.range(0.55, 1.5);
    if (spans[i] === 'strip') loose[i] *= rng.range(0.4, 2.8);
    if (spans[i] !== 'cell' || spans[i - 1] === 'cell') continue;
    const run = spans.slice(i).findIndex((s) => s !== 'cell');
    const size = run * rng.range(0.8, 1.2);
    const shares: number[] =
      run === 2
        ? [rng.range(0.2, 0.34)].flatMap((p) => ((lean + i) % 2 ? [p, 1 - p] : [1 - p, p]))
        : rng.shuffle([rng.range(0.14, 0.2), rng.range(0.26, 0.34), rng.range(0.46, 0.54)]);
    const whole = shares.reduce((a, b) => a + b, 0);
    shares.forEach((share, k) => (loose[i + k] = (share / whole) * size));
  }
  return fit(loose, widths);
};

/** Scales everything between the margins so the widths add up to those of the strict grid. */
const fit = (loose: number[], strict: number[]): number[] => {
  const inner = (w: number[]) => w.slice(1, -1).reduce((a, b) => a + b, 0);
  const k = inner(strict) / inner(loose);
  return loose.map((w, i) => (i === 0 || i === loose.length - 1 ? w : w * k));
};

/** The stops of the loop, as widths for one axis. The second is the strict grid itself. */
export const makeStops = (seed: number, name: 'x' | 'y', axis: Axis): number[][] => {
  const rng = Random.createRandom(`ramosa-${seed}-${name}`);
  const [a, b, c] = [0, 1, 2].map((lean) => loosen(rng, axis, lean));
  return [a, axis.widths, b, c];
};

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/**
 * Widths at a moment of the loop. At every stop the grid rests, then its lines leave one after
 * another across the sheet. `drift` is how far off the strict grid they go: 0 never, 1 all the way.
 */
export const widthsAt = (axis: Axis, stops: number[][], playhead: number, drift: number) => {
  const at = (((playhead % 1) + 1) % 1) * stops.length;
  const from = stops[Math.floor(at)];
  const to = stops[(Math.floor(at) + 1) % stops.length];
  const REST = 0.3;
  const LAG = 0.25;
  const t = ((at % 1) - REST) / (1 - REST);
  const n = axis.widths.length;
  const moved = axis.widths.map((strict, i) => {
    const own = ease(clamp((t - (LAG * i) / (n - 1)) / (1 - LAG)));
    const loose = from[i] + (to[i] - from[i]) * own;
    return strict + (loose - strict) * drift;
  });
  return fit(moved, axis.widths);
};

/** Maps a strict position to where it has drifted: straight in between two grid lines. */
export const makeMap = (strict: number[], drifted: number[]) => (v: number) => {
  let s = 0;
  let d = 0;
  for (let i = 0; i < strict.length; i++) {
    if (v <= s + strict[i] || i === strict.length - 1)
      return d + ((v - s) / strict[i]) * drifted[i];
    s += strict[i];
    d += drifted[i];
  }
  return d;
};
