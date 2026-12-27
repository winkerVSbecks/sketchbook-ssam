import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { createPacking } from '../city-map/packing';
import { STRIDE, fillWithBands } from './bands';
import type { Band } from './bands';
import { DETAIL, cutBlocks } from './blocks';
import { createWind, dates } from './field';
import type { Vec2 } from './field';
import city from './streets.json';

// Let nature finish it, in three layers: a grid, Toronto's main streets, and the wind on top. The
// streets are turned so that the city's own grid is upright. The wind over them is one hour of a
// real day, as long lines that never touch. A few start first, on a very coarse grid, and run as far
// as they can both ways. Finer grids then fill the gaps, but only where a long line still fits.
//
// The city is solid and the wind is line, so that neither is taken for the other. It has three looks:
//   - blocks: some or all of the city blocks filled in, and the wind changing colour over them;
//   - strokes: the thick packed strokes of city-map/toronto-postal-code.ts, pale under the wind;
//   - lines: only the streets, which can also cut the wind.
//
// toronto-wind.ts is the same wind without the city.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-main-streets.py.
// Wind from NOAA's HRRR weather model. See scripts/toronto-wind.py.

type Place = {
  /** Metres across and down from the middle of the city. */
  middle: Vec2;
  /** Kilometres a cell of the grid covers. */
  km: number;
  /** Width of a street. Highways are a third wider. */
  street: number;
  /** Smallest streets drawn: 1 for secondary, 2 for tertiary. */
  smallest: number;
};

const places: Record<string, Place> = {
  city: { middle: [2200, 1700], km: 1.9, street: 2.8, smallest: 1 },
  eye: { middle: [-8000, 2500], km: 0.4, street: 8, smallest: 2 },
  lake: { middle: [-500, 7000], km: 0.5, street: 6, smallest: 2 },
};

type Look = 'blocks' | 'strokes' | 'lines';

/** Versions worth keeping. */
const saved = {
  scattered: {
    seed: '42',
    place: 'eye',
    look: 'blocks',
    share: 0.55,
    ground: 'light',
    hue: 25,
    contrast: 3,
  },
  night: {
    seed: '51',
    place: 'eye',
    look: 'blocks',
    share: 0.5,
    ground: 'dark',
    hue: 260,
    contrast: 3,
  },
  solid: {
    seed: '51',
    place: 'eye',
    look: 'blocks',
    share: 1,
    ground: 'light',
    hue: 255,
    contrast: 3,
  },
  city: {
    seed: '52',
    place: 'city',
    look: 'blocks',
    share: 0.75,
    ground: 'light',
    hue: 25,
    contrast: 3,
  },
  strokes: { seed: '42', place: 'eye', look: 'strokes', ground: 'light', hue: 30, contrast: 5 },
} as const;

/** Clear space between two pieces of street. */
const STREET_GAP = 2;
/** Shortest line of wind on each round of a grid. Where only a stub would fit, nothing goes. */
const LENGTHS = [900, 600, 400, 250, 150];

/** Contrast of the city against the ground, as a WCAG ratio, where it is solid and where it is pale. */
const SOLID = { light: 8, dark: 5 };
const PALE = 1.35;
/** Width of a packed stroke, and the gap between two. */
const STROKE = 8;
const STROKE_GAP = 2.5;

const config = {
  /** Empty opens on a new one. */
  seed: '',
  place: 'eye',
  look: 'blocks' as Look,
  /** Share of the blocks that is filled in. */
  share: 0.55,
  date: '2026-01-06',
  /** Hours after midnight. */
  hour: 0,
  /** Widest line of wind. */
  width: 2.2,
  /** Space a new line needs around its start, and how close it may then come to another. */
  apart: 9,
  gap: 4,
  /** Cells between the first lines, and how many times that is halved to fill the gaps. */
  first: 6,
  rounds: 5,
  /** Contrast of the wind against the ground, as a WCAG ratio. */
  contrast: 3,
  /** Clear edge around the wind, where it crosses a street of the 'lines' look. */
  edge: 1.5,
  /** Break the wind where a street of the 'lines' look passes. */
  broken: false,
  /** Clear space between a street and the wind it breaks. */
  clear: 2.5,
  /** Shortest piece of wind to keep between two streets. */
  sliver: 7,
  cells: 24,
  margin: 1,
  gridLine: 1.2,
  /** Empty lets the seed decide. */
  ground: '' as Ground | '',
  /** Hue of the city, 0 to 359. The wind takes the opposite one. -1 lets the seed decide. */
  hue: -1,
};

const SIZE = 1080;

/** The pieces of each line that no street, or the space beside it, covers. */
function breakAt(streets: Band[], wind: Band[]): Band[] {
  const mask = new OffscreenCanvas(SIZE, SIZE).getContext('2d')!;
  mask.lineJoin = 'round';
  // Reaches across the gaps between pieces of street, so that no wind slips through a crossing.
  mask.lineCap = 'square';
  streets.forEach(({ steps, width }) => {
    mask.lineWidth = width + config.clear * 2;
    mask.beginPath();
    steps.forEach(({ at: [x, y] }) => mask.lineTo(x, y));
    mask.stroke();
  });
  const { data } = mask.getImageData(0, 0, SIZE, SIZE);
  const isCovered = ([x, y]: Vec2) => data[(Math.floor(y) * SIZE + Math.floor(x)) * 4 + 3] > 127;

  return wind.flatMap(({ steps, width }) => {
    const pieces: Band[] = [];
    let start = 0;
    for (let i = 0; i <= steps.length; i++) {
      if (i < steps.length && !isCovered(steps[i].at)) continue;
      const piece = steps.slice(start, i);
      if (piece.length * STRIDE >= config.sliver) pieces.push({ width, steps: piece });
      start = i + 1;
    }
    return pieces;
  });
}

/** Everything the seed and the settings decide. */
function compose() {
  Random.setSeed(config.seed);
  const ground: Ground = config.ground || Random.pick(['light', 'dark']);
  // Two opposite hues: the first for the city and the grid, the second for the wind.
  const palette = cuspPalette({
    count: 2,
    angle: 180,
    shuffle: false,
    jitter: 0,
    ground,
    hue: config.hue < 0 ? undefined : config.hue,
    targets: { high: SOLID[ground], mid: config.contrast, low: PALE },
  });
  const { high, mid, low } = palette.tiers;
  const { middle, km, street, smallest } = places[config.place];
  const cell = SIZE / (config.cells + config.margin * 2);
  const metres = (km * 1000) / cell;
  const place = (flat: number[]): Vec2[] =>
    Array.from({ length: flat.length / 2 }, (_, i) => [
      SIZE / 2 + (flat[i * 2] - middle[0]) / metres,
      SIZE / 2 + (flat[i * 2 + 1] - middle[1]) / metres,
    ]);

  const blow = createWind(config.date, { size: SIZE, metres, middle, turn: city.turn });
  const margin = config.margin * cell;
  const frame = {
    size: SIZE,
    wind: (at: Vec2) => blow(at, config.hour),
    lengths: LENGTHS,
    startHour: config.hour,
    hours: Infinity,
  };
  const roads = city.streets
    .filter(([rank]) => rank <= smallest)
    .map(([rank, ...flat]) => ({
      points: place(flat),
      width: rank === 0 ? street * 1.33 : street,
    }));
  // Two layers that know nothing of each other.
  const { bands } = fillWithBands({
    ...frame,
    // The wind goes on past the frame, which then cuts it off.
    margin: 0,
    gap: config.gap,
    apart: config.apart,
    upwind: true,
    // The first lines start in the middle of every cell, and each finer grid doubles that.
    passes: Array.from({ length: config.rounds + 1 }, (_, i) => ({
      spacing: (cell * config.first) / 2 ** i,
      widths: [1, 0.75, 0.55].map((width) => width * config.width),
    })),
  });

  let blocks: OffscreenCanvas | undefined;
  let streets: Band[] = [];
  let strokes: Vec2[][] = [];
  if (config.look === 'blocks') {
    blocks = cutBlocks(roads, {
      size: SIZE,
      margin,
      ink: high[0].css,
      keep: () => Random.chance(config.share),
    });
  } else if (config.look === 'strokes') {
    const [near, far] = [margin, SIZE - margin];
    const packing = createPacking(
      [
        [
          [near, near],
          [far, near],
          [far, far],
          [near, far],
        ],
      ],
      {
        size: SIZE,
        pitch: STROKE + STROKE_GAP,
        length: [2, 9],
        cross: 0.25,
        bend: 0.15,
      },
    );
    roads.forEach(({ points }) => packing.addStreet(points));
    packing.fill();
    strokes = packing.strokes.map(({ points }) => points);
  } else {
    ({ streets } = fillWithBands({
      ...frame,
      margin,
      gap: STREET_GAP,
      passes: [],
      streets: roads,
    }));
  }
  console.log('seed:', config.seed, `${bands.length} lines of wind`);

  return {
    cell,
    blocks,
    streets,
    strokes,
    wind: config.look === 'lines' && config.broken ? breakAt(streets, bands) : bands,
    inks: {
      ground: palette.bg.css,
      grid: low[0].css,
      pale: low[0].css,
      street: high[0].css,
      wind: mid[1].css,
      // Over a block the wind is nearly the ground's own tone.
      windOver: low[1].css,
    },
  };
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawLine(context: Context, points: Vec2[], ink: string, width: number) {
  context.strokeStyle = ink;
  context.lineWidth = width;
  context.beginPath();
  points.forEach(([x, y]) => context.lineTo(x, y));
  context.stroke();
}

function drawBands(context: Context, bands: Band[], ink: string, edge = 0) {
  bands.forEach(({ steps, width }) =>
    drawLine(
      context,
      steps.map(({ at }) => at),
      ink,
      width + edge * 2,
    ),
  );
}

/** The parts of the wind that cross a block, as a layer of their own. */
function windOver(blocks: OffscreenCanvas, wind: Band[], ink: string) {
  const layer = new OffscreenCanvas(blocks.width, blocks.height);
  const context = layer.getContext('2d', { colorSpace: 'display-p3' })!;
  context.scale(DETAIL, DETAIL);
  context.lineJoin = 'round';
  drawBands(context, wind, ink);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(blocks, 0, 0, SIZE, SIZE);
  return layer;
}

/** Every setting. Only `onCompose` settings lay the lines again. */
function createPanel(compose: () => void, onDraw: () => void) {
  const pane = new Pane({ title: 'toronto-wind-streets' }) as any;
  pane.containerElem_.style.zIndex = 1;
  // Refreshing reports every value that moved as a change, and one composition covers them all.
  let refreshing = false;
  const onCompose = () => {
    if (!refreshing) compose();
  };
  const jump = (version: Partial<typeof config>) => {
    Object.assign(config, version);
    refreshing = true;
    pane.refresh();
    refreshing = false;
    compose();
  };
  const optionsOf = (names: string[]) => Object.fromEntries(names.map((name) => [name, name]));

  pane.addBinding(config, 'seed').on('change', onCompose);
  pane
    .addButton({ title: 'new version' })
    .on('click', () => jump({ seed: Random.getRandomSeed(), ground: '', hue: -1 }));
  Object.entries(saved).forEach(([title, version]) =>
    pane.addButton({ title }).on('click', () => jump(version)),
  );
  pane
    .addBinding(config, 'place', { options: optionsOf(Object.keys(places)) })
    .on('change', onCompose);

  pane
    .addBinding(config, 'look', { options: optionsOf(['blocks', 'strokes', 'lines']) })
    .on('change', onCompose);
  pane.addBinding(config, 'share', { min: 0, max: 1, step: 0.05 }).on('change', onCompose);

  const wind = pane.addFolder({ title: 'wind' });
  wind.addBinding(config, 'date', { options: optionsOf(dates) }).on('change', onCompose);
  wind.addBinding(config, 'hour', { min: 0, max: 24, step: 0.25 }).on('change', onCompose);
  wind.addBinding(config, 'width', { min: 0.6, max: 12, step: 0.1 }).on('change', onCompose);
  wind.addBinding(config, 'apart', { min: 2, max: 40, step: 0.5 }).on('change', onCompose);
  wind.addBinding(config, 'gap', { min: 1, max: 20, step: 0.5 }).on('change', onCompose);
  wind.addBinding(config, 'edge', { min: 0, max: 6, step: 0.5 }).on('change', onDraw);
  wind.addBinding(config, 'contrast', { min: 1.5, max: 9, step: 0.1 }).on('change', onCompose);
  wind.addBinding(config, 'first', { min: 1, max: 12, step: 1 }).on('change', onCompose);
  wind.addBinding(config, 'rounds', { min: 0, max: 6, step: 1 }).on('change', onCompose);

  const streets = pane.addFolder({ title: 'streets, as lines' });
  streets.addBinding(config, 'broken', { label: 'break wind' }).on('change', onCompose);
  streets.addBinding(config, 'clear', { min: 0, max: 12, step: 0.5 }).on('change', onCompose);
  streets.addBinding(config, 'sliver', { min: 0, max: 60, step: 1 }).on('change', onCompose);

  const grid = pane.addFolder({ title: 'grid' });
  grid.addBinding(config, 'cells', { min: 8, max: 40, step: 1 }).on('change', onCompose);
  grid.addBinding(config, 'margin', { min: 0, max: 4, step: 0.5 }).on('change', onCompose);
  grid
    .addBinding(config, 'gridLine', { min: 0.1, max: 6, step: 0.1, label: 'line' })
    .on('change', onDraw);
  grid
    .addBinding(config, 'ground', {
      options: { 'from the seed': '', light: 'light', dark: 'dark' },
    })
    .on('change', onCompose);
  grid.addBinding(config, 'hue', { min: -1, max: 359, step: 1 }).on('change', onCompose);
  return pane;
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
  const pane = createPanel(
    () => {
      piece = compose();
      props.render();
    },
    () => props.render(),
  );

  wrap.render = ({ width, height }: SketchProps) => {
    const { cell, blocks, streets, strokes, wind, inks } = piece;
    const [near, far] = [config.margin * cell, SIZE - config.margin * cell];
    context.fillStyle = inks.ground;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = inks.grid;
    context.lineWidth = config.gridLine;
    context.lineCap = 'square';
    context.lineJoin = 'round';
    context.beginPath();
    for (let i = 0; i <= config.cells; i++) {
      const at = near + i * cell;
      context.moveTo(at, near);
      context.lineTo(at, far);
      context.moveTo(near, at);
      context.lineTo(far, at);
    }
    context.stroke();

    context.save();
    context.beginPath();
    context.rect(near, near, far - near, far - near);
    context.clip();

    strokes.forEach((points) => drawLine(context, points, inks.ground, STROKE + STROKE_GAP * 2));
    strokes.forEach((points) => drawLine(context, points, inks.pale, STROKE));

    context.lineCap = 'butt';
    drawBands(context, streets, inks.ground, STREET_GAP);
    drawBands(context, streets, inks.street);
    if (streets.length && config.edge > 0) drawBands(context, wind, inks.ground, config.edge);
    drawBands(context, wind, inks.wind);
    if (blocks) {
      context.drawImage(blocks, 0, 0, SIZE, SIZE);
      context.drawImage(windOver(blocks, wind, inks.windOver), 0, 0, SIZE, SIZE);
    }
    context.restore();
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
