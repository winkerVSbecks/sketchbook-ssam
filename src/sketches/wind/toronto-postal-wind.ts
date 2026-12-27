import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import type { OklchColor } from 'cusphanger';
import { toCss } from 'nutelch';
import { Pane } from 'tweakpane';
import { contrastOf, cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { createPacking } from '../city-map/packing';
import { busyCodes, codes, deadEnds, layArea } from '../city-map/postal';
import { STRIDE, fillWithBands } from './bands';
import type { Band } from './bands';
import { createWind, dates } from './field';
import type { Vec2 } from './field';
import places from './places.json';

// Let nature finish it. One Toronto postal area on a grid, as thick packed strokes, and the wind of
// one real day around it, as thin lines that never touch. At this size the wind is nearly the same
// everywhere at any one moment, so the grid is a day instead: its left edge is midnight, its right
// edge the next midnight. Each line points, all along its way, where the wind over the area blew at
// that hour.
//
// In black and white each line of wind is dashed until it reaches the area, whole between the
// streets, and dashed again on the other side. The blocks can also have wind of their own, or be
// packed as in city-map/toronto-postal-code.ts.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py.
// Wind from NOAA's HRRR weather model. See scripts/toronto-wind.py.

type Fill = 'through' | 'wind' | 'packed';
type Inks = 'black and white' | 'colour';

/** How far apart the lines of wind are. The fewer there are, the wider they get and their dashes. */
const full = {
  apart: 8,
  windGap: 4,
  blockGap: 3.7,
  shortest: 60,
  dash: 18,
  dashGap: 5,
  width: 1.6,
};
const sparser = {
  ...full,
  apart: 22,
  windGap: 4,
  blockGap: 8.9,
  shortest: 120,
  dash: 20,
  dashGap: 6,
  width: 1.8,
};
const sparse = {
  ...sparser,
  apart: 32,
  windGap: 6,
  blockGap: 15.9,
  dash: 24,
  dashGap: 7,
  width: 2,
};
const sparsest = {
  ...sparser,
  apart: 44,
  windGap: 8,
  blockGap: 29.9,
  dash: 28,
  dashGap: 8,
  width: 2.4,
};

/** In two flat colours, only weight and dashes tell the city from the wind around it. */
const plain = {
  ...sparser,
  inks: 'black and white',
  fill: 'through',
  stroke: 7.6,
  blockStroke: 7.6,
  chop: false,
  gridLine: 0.5,
} as const;
const coloured = {
  ...full,
  inks: 'colour',
  ground: '',
  fill: 'wind',
  dashGap: 0,
  stroke: 3.8,
  blockStroke: 3.8,
  blockGap: 1.8,
  chop: true,
  gridLine: 1.2,
} as const;

const jan6 = { seed: '47', date: '2026-01-06' };
const M9A = { ...jan6, code: 'M9A' };

/** Versions worth keeping. Those in black and white stay on the ground that is showing. */
const saved = {
  M9A: { ...M9A, ...plain },
  M9R: { ...jan6, code: 'M9R', ...plain },
  M4W: { ...jan6, code: 'M4W', ...plain },
  M5T: { ...jan6, code: 'M5T', ...plain },
  M4X: { ...jan6, code: 'M4X', ...plain },
  M2P: { ...jan6, code: 'M2P', ...plain },
  M1M: { ...jan6, code: 'M1M', ...plain },
  'M9A, dense': { ...M9A, ...plain, ...full },
  'M9A, sparse': { ...M9A, ...plain, ...sparse },
  'M9A, sparsest': { ...M9A, ...plain, ...sparsest },
  'M9A, sparse around': {
    ...M9A,
    ...plain,
    ...sparse,
    fill: 'wind',
    windGap: 17,
    blockStroke: 1.9,
    blockGap: full.blockGap,
  },
  'M9A, colour': { ...M9A, ...coloured },
  'M4K, colour': { seed: '42', code: 'M4K', date: '2024-08-18', ...coloured },
  'M2H, colour': { seed: '43', code: 'M2H', date: '2024-08-18', ...coloured },
} as const;

const config = {
  /** Opens on the saved M9A. Empty opens on a new one. */
  seed: '47',
  /** A postal area such as 'M5V'. Empty lets the seed decide. */
  code: 'M9A',
  date: '2026-01-06',
  /**
   * What fills the blocks: the lines of wind on their way 'through' the city, more lines of their
   * own along the 'wind', or strokes 'packed' beside the streets.
   */
  fill: 'through' as Fill,
  /** Cells across the grid, cells of ground outside it, and cells between the area and its edge. */
  cells: 24,
  margin: 1,
  clear: 2.5,
  gridLine: 0.5,
  /** Width of the city's strokes, and the gap between them. */
  stroke: 7.6,
  gap: 1.8,
  /** Widest line of wind, and in colour its contrast against the ground as a WCAG ratio. */
  width: 1.8,
  contrast: 3,
  /** Space a new line needs around its start, and how close it may then come to another. */
  apart: 22,
  windGap: 4,
  /** The same gap for the lines between the streets. */
  blockGap: 8.9,
  /** Shortest line of wind outside the area. */
  shortest: 120,
  /** Clear ground between the city and the wind. */
  moat: 6,
  /** Empty lets the seed decide. */
  ground: 'light' as Ground | '',
  /** Colours from the seed, or only black and white. */
  inks: 'black and white' as Inks,
  /** Length of a dash of wind and of the gap after it. A gap of 0 leaves the lines whole. */
  dash: 20,
  dashGap: 6,
  /** Width of the wind between the streets. */
  blockStroke: 7.6,
  /** Cut the strokes that follow the wind into shorter ones. */
  chop: false,
};

const SIZE = 1080;
/** Shortest and longest stroke that fills a block, in stroke spacings. */
const LENGTH: [number, number] = [2, 11];
/** Cells between the first lines of wind, and how many times that is halved to fill the gaps. */
const FIRST = 6;
const ROUNDS = 6;
/** Shortest piece of a line of wind to keep where the city cuts it. */
const SLIVER = 5;
/** Degrees that streets.json and postal.json are turned, so that the city's grid is upright. */
const TURN = 18.1;

const pointsOf = ({ steps }: Band) => steps.map(({ at }) => at);

/** Tests whether a place is covered by what `paint` draws. */
function createMask(paint: (context: OffscreenCanvasRenderingContext2D) => void) {
  const context = new OffscreenCanvas(SIZE, SIZE).getContext('2d')!;
  context.lineJoin = 'round';
  paint(context);
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  return ([x, y]: Vec2) => data[(Math.floor(y) * SIZE + Math.floor(x)) * 4 + 3] > 127;
}

/** The place `distance` past `to`, coming from `from`. */
function beyond(from: Vec2, to: Vec2, distance: number): Vec2 {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [
    to[0] + ((to[0] - from[0]) / length) * distance,
    to[1] + ((to[1] - from[1]) / length) * distance,
  ];
}

/** The pieces of a band where a test holds, but for those too short to read as a line. */
function piecesOf(
  { width, steps }: Band,
  isKept: (at: Vec2) => boolean,
  shortest = SLIVER,
): Band[] {
  const pieces: Band[] = [];
  let start = 0;
  for (let i = 0; i <= steps.length; i++) {
    if (i < steps.length && isKept(steps[i].at)) continue;
    if ((i - start) * STRIDE >= shortest) pieces.push({ width, steps: steps.slice(start, i) });
    start = i + 1;
  }
  return pieces;
}

/** Remembers places, and tells whether another is at least `distance` from all of them. */
function createRoom(distance: number) {
  const taken = new Map<string, Vec2[]>();
  const cellOf = (value: number) => Math.floor(value / distance);
  const near = [-1, 0, 1];
  return {
    take(at: Vec2) {
      const key = `${cellOf(at[0])},${cellOf(at[1])}`;
      taken.set(key, [...(taken.get(key) ?? []), at]);
    },
    isFree: ([x, y]: Vec2) =>
      near.every((i) =>
        near.every((j) =>
          (taken.get(`${cellOf(x) + i},${cellOf(y) + j}`) ?? []).every(
            (other) => Math.hypot(other[0] - x, other[1] - y) >= distance,
          ),
        ),
      ),
  };
}

/** Cuts a long band into strokes of different lengths, with a gap between them. */
function chop({ steps }: Band, pitch: number): Vec2[][] {
  const strokes: Vec2[][] = [];
  const [shortest, longest] = LENGTH.map((length) => (length * pitch) / STRIDE);
  for (let start = 0; start < steps.length;) {
    let end = start + Math.round(shortest + (longest - shortest) * Random.value() ** 2);
    // No stub at the end.
    if (steps.length - end < shortest) end = steps.length;
    strokes.push(steps.slice(start, end).map(({ at }) => at));
    start = end + Math.round(config.gap / STRIDE);
  }
  return strokes;
}

/** Everything the seed and the settings decide. */
function compose() {
  Random.setSeed(config.seed);
  const picked = Random.pick(busyCodes) as string;
  const code = config.code || picked;

  const palette = cuspPalette({ count: 3, ground: config.ground || undefined });
  const { high, mid, low } = palette.tiers;
  const inks = [high[0], mid[1], low[2]].map(({ css }) => css);
  /** One of the city's hues, at a contrast against the ground of its own. */
  const quiet = (hue: number, contrast: number) => {
    const miss = (color: OklchColor) => Math.abs(contrastOf(color, palette.bg.color) - contrast);
    return toCss(palette.ramps[hue].reduce((best, c) => (miss(c) < miss(best) ? c : best)));
  };

  const cell = SIZE / (config.cells + config.margin * 2);
  const margin = config.margin * cell;
  const { outline, streets, metres } = layArea(code, SIZE, margin + config.clear * cell);
  const pitch = config.stroke + config.gap;
  const packing = createPacking(outline, {
    size: SIZE,
    pitch,
    length: LENGTH,
    cross: 0.25,
    bend: 0.15,
  });
  const ringRadius = pitch * 0.9;
  const rings = deadEnds(streets, outline, config.stroke).filter((end) =>
    packing.addRing(end, ringRadius),
  );
  streets.forEach(({ points }) => packing.addStreet(points));
  if (config.fill === 'packed') packing.fill();

  const blow = createWind(config.date, {
    size: SIZE,
    metres,
    middle: (places as unknown as Record<string, Vec2>)[code],
    turn: TURN,
  });
  const weather = {
    size: SIZE,
    wind: (at: Vec2) => blow(at, (24 * (at[0] - margin)) / (SIZE - margin * 2)),
    startHour: 0,
    hours: Infinity,
    upwind: true,
  };
  const fillOutline = (context: OffscreenCanvasRenderingContext2D) =>
    outline.forEach((ring) => {
      context.beginPath();
      ring.forEach(([x, y]) => context.lineTo(x, y));
      context.closePath();
      context.fill();
      if (config.moat > 0) context.stroke();
    });

  const isCity = createMask((context) => {
    context.lineWidth = config.moat * 2;
    fillOutline(context);
  });
  const isThrough = config.fill === 'through';
  const { bands: lines } = fillWithBands({
    ...weather,
    // The wind goes on past the frame, which then cuts it off.
    margin: 0,
    // Lines that go through the city are laid as if it weren't there, and cut afterwards.
    isOpen: isThrough ? undefined : (at) => !isCity(at),
    gap: config.windGap,
    apart: config.apart,
    edge: 4,
    // So that the wind is as sparse inside the city as around it.
    even: isThrough,
    lengths: [900, 600, 400, 250, 120, 60].filter((length) => length >= config.shortest),
    passes: Array.from({ length: ROUNDS + 1 }, (_, i) => (cell * FIRST) / 2 ** i)
      // Starts much closer together than the lines can be are only slow.
      .filter((spacing) => spacing > config.apart / 3)
      .map((spacing) => ({
        spacing,
        widths: [1, 0.75, 0.55].map((width) => width * config.width),
      })),
  });

  const wind = isThrough ? lines.flatMap((line) => piecesOf(line, (at) => !isCity(at))) : lines;

  const strokes = packing.strokes.map(({ points, kind }) => ({
    points,
    width: config.stroke,
    ink: Random.pick(kind === 'street' ? [inks[0], inks[0], inks[1]] : inks) as string,
  }));
  /** Tests whether a place is inside the area and at least `clear` from its streets. */
  const createBlocks = (clear: number) =>
    createMask((context) => {
      context.lineWidth = 0.1;
      fillOutline(context);
      context.globalCompositeOperation = 'destination-out';
      context.lineWidth = config.stroke + clear * 2;
      packing.strokes.forEach(({ points }) => {
        context.beginPath();
        context.lineTo(...beyond(points[1], points[0], clear));
        points.slice(1, -1).forEach(([x, y]) => context.lineTo(x, y));
        context.lineTo(...beyond(points.at(-2)!, points.at(-1)!, clear));
        context.stroke();
      });
      rings.forEach(([x, y]) => {
        context.beginPath();
        context.arc(x, y, ringRadius + config.stroke / 2 + clear, 0, Math.PI * 2);
        context.fill();
      });
    });
  const addToBlocks = (points: Vec2[], width: number) =>
    strokes.push({ points, width, ink: Random.pick(inks) as string });
  if (isThrough) {
    const isBlock = createBlocks(config.gap + config.blockStroke / 2);
    // Lines may run closer together than they are wide here, and then the later one gives way.
    const room = createRoom(config.blockStroke + config.gap);
    lines.forEach((line) => {
      const pieces = piecesOf(
        line,
        (at) => isBlock(at) && room.isFree(at),
        Math.max(SLIVER, config.blockStroke),
      ).map(pointsOf);
      pieces.forEach((points) => {
        addToBlocks(points, config.blockStroke);
        points.forEach(room.take);
      });
    });
  } else if (config.fill === 'wind') {
    const { bands } = fillWithBands({
      ...weather,
      margin,
      isOpen: createBlocks(0),
      gap: config.blockGap,
      edge: config.gap,
      lengths: [120, 60, 30, 15, 8],
      passes: [2, 4, 8, 16]
        .map((parts) => cell / parts)
        .filter((spacing) => spacing > config.blockGap / 3)
        .map((spacing) => ({ spacing, widths: [config.blockStroke] })),
    });
    bands
      .flatMap((band) =>
        config.chop ? chop(band, config.blockStroke + config.gap) : [pointsOf(band)],
      )
      .forEach((points) => addToBlocks(points, config.blockStroke));
  }
  console.log('seed:', config.seed, code, `${strokes.length} strokes, ${lines.length} of wind`);

  const colours = {
    ground: palette.bg.css,
    grid: quiet(0, 1.3),
    ring: inks[0],
    wind: quiet(1, config.contrast),
  };
  if (config.inks === 'black and white') {
    const [ground, ink] =
      palette.options.ground === 'dark' ? ['black', 'white'] : ['white', 'black'];
    strokes.forEach((stroke) => (stroke.ink = ink));
    Object.assign(colours, { ground, grid: ink, ring: ink, wind: ink });
  }

  return {
    code,
    cell,
    strokes,
    rings,
    ringRadius,
    // Each line starts somewhere else in a dash, so that the gaps don't line up.
    wind: wind.map((band) => ({ ...band, offset: Random.range(0, config.dash + config.dashGap) })),
    inks: colours,
  };
}

/** Every setting. Only `compose` settings lay the lines again. */
function createPanel(compose: () => string, onDraw: () => void) {
  const pane = new Pane({ title: 'toronto-postal-wind' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const shown = { area: '' };
  // Refreshing reports every value that moved as a change, and one composition covers them all.
  let refreshing = false;
  const refresh = () => {
    refreshing = true;
    pane.refresh();
    refreshing = false;
  };
  const onCompose = () => {
    if (refreshing) return;
    shown.area = compose();
    refresh();
  };
  const jump = (version: Partial<typeof config>) => {
    Object.assign(config, version);
    onCompose();
  };
  const optionsOf = (names: string[]) => Object.fromEntries(names.map((name) => [name, name]));

  pane.addBinding(shown, 'area', { readonly: true, label: 'drawing' });
  pane.addBinding(config, 'seed').on('change', onCompose);
  pane
    .addButton({ title: 'new version' })
    .on('click', () => jump({ seed: Random.getRandomSeed(), code: '' }));
  pane
    .addButton({ title: 'black or white' })
    .on('click', () => jump({ ground: config.ground === 'dark' ? 'light' : 'dark' }));
  Object.entries(saved).forEach(([title, version]) =>
    pane.addButton({ title }).on('click', () => jump(version)),
  );
  const area = { 'from the seed': '', ...optionsOf([...codes].sort()) };
  pane.addBinding(config, 'code', { label: 'area', options: area }).on('change', onCompose);

  const wind = pane.addFolder({ title: 'wind' });
  wind.addBinding(config, 'date', { options: optionsOf(dates) }).on('change', onCompose);
  wind.addBinding(config, 'width', { min: 0.6, max: 6, step: 0.1 }).on('change', onCompose);
  wind.addBinding(config, 'dash', { min: 2, max: 60, step: 1 }).on('change', onCompose);
  wind
    .addBinding(config, 'dashGap', { min: 0, max: 30, step: 0.5, label: 'dash gap' })
    .on('change', onCompose);
  wind.addBinding(config, 'contrast', { min: 1.5, max: 9, step: 0.1 }).on('change', onCompose);
  wind.addBinding(config, 'apart', { min: 2, max: 40, step: 0.5 }).on('change', onCompose);
  wind
    .addBinding(config, 'windGap', { min: 1, max: 20, step: 0.5, label: 'gap' })
    .on('change', onCompose);
  wind.addBinding(config, 'shortest', { min: 60, max: 400, step: 10 }).on('change', onCompose);
  wind.addBinding(config, 'moat', { min: 0, max: 40, step: 1 }).on('change', onCompose);

  const strokes = pane.addFolder({ title: 'city' });
  strokes
    .addBinding(config, 'fill', { options: optionsOf(['through', 'wind', 'packed']) })
    .on('change', onCompose);
  strokes
    .addBinding(config, 'stroke', { min: 2, max: 16, step: 0.1, label: 'width' })
    .on('change', onCompose);
  strokes
    .addBinding(config, 'blockStroke', { min: 0.5, max: 16, step: 0.1, label: 'fill width' })
    .on('change', onCompose);
  strokes
    .addBinding(config, 'blockGap', { min: 0.5, max: 40, step: 0.1, label: 'fill gap' })
    .on('change', onCompose);
  strokes.addBinding(config, 'chop').on('change', onCompose);
  strokes.addBinding(config, 'gap', { min: 0.5, max: 10, step: 0.1 }).on('change', onCompose);

  pane
    .addBinding(config, 'inks', { options: optionsOf(['black and white', 'colour']) })
    .on('change', onCompose);

  const grid = pane.addFolder({ title: 'grid' });
  grid.addBinding(config, 'cells', { min: 8, max: 40, step: 1 }).on('change', onCompose);
  grid.addBinding(config, 'margin', { min: 0, max: 4, step: 0.5 }).on('change', onCompose);
  grid.addBinding(config, 'clear', { min: 0, max: 8, step: 0.5 }).on('change', onCompose);
  grid
    .addBinding(config, 'gridLine', { min: 0.1, max: 6, step: 0.1, label: 'line' })
    .on('change', onDraw);
  grid
    .addBinding(config, 'ground', {
      options: { 'from the seed': '', light: 'light', dark: 'dark' },
    })
    .on('change', onCompose);

  return {
    pane,
    show: (code: string) => {
      shown.area = code;
      refresh();
    },
  };
}

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  config.seed ||= Random.getRandomSeed();
  let piece = compose();
  const { pane, show } = createPanel(
    () => {
      piece = compose();
      props.render();
      return piece.code;
    },
    () => props.render(),
  );
  show(piece.code);

  wrap.render = ({ width, height }: SketchProps) => {
    const { cell, strokes, rings, ringRadius, wind, inks } = piece;
    const [near, far] = [config.margin * cell, SIZE - config.margin * cell];
    context.fillStyle = inks.ground;
    context.fillRect(0, 0, width, height);

    const dpr = window.devicePixelRatio;
    context.strokeStyle = inks.grid;
    context.lineWidth = config.gridLine;
    context.lineCap = 'square';
    context.lineJoin = 'round';
    context.beginPath();
    for (let i = 0; i <= config.cells; i++) {
      // On the middle of a pixel, so that a hairline is one flat colour.
      const at = (Math.floor((near + i * cell) * dpr) + 0.5) / dpr;
      context.moveTo(at, near);
      context.lineTo(at, far);
      context.moveTo(near, at);
      context.lineTo(far, at);
    }
    context.stroke();

    const draw = (points: Vec2[], ink: string, lineWidth: number) => {
      context.strokeStyle = ink;
      context.lineWidth = lineWidth;
      context.beginPath();
      points.forEach(([x, y]) => context.lineTo(x, y));
      context.stroke();
    };
    context.lineCap = 'butt';
    context.save();
    context.beginPath();
    context.rect(near, near, far - near, far - near);
    context.clip();
    if (config.dashGap > 0) context.setLineDash([config.dash, config.dashGap]);
    wind.forEach((band) => {
      context.lineDashOffset = band.offset;
      draw(pointsOf(band), inks.wind, band.width);
    });
    context.restore();

    // The gap around every stroke first, then the strokes.
    context.lineJoin = 'miter';
    const drawCity = (edge: number, ink?: string) => {
      strokes.forEach((stroke) => draw(stroke.points, ink ?? stroke.ink, stroke.width + edge * 2));
      context.lineWidth = config.stroke + edge * 2;
      rings.forEach(([x, y]) => {
        context.strokeStyle = ink ?? inks.ring;
        context.beginPath();
        context.arc(x, y, ringRadius, 0, Math.PI * 2);
        context.stroke();
      });
    };
    drawCity(config.gap, inks.ground);
    drawCity(0);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIZE, SIZE],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
