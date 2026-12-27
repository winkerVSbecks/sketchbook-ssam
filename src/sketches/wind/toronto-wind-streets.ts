import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { STRIDE, fillWithBands } from './bands';
import type { Band } from './bands';
import { createWind, dates } from './field';
import type { Vec2 } from './field';
import city from './streets.json';

// Let nature finish it, in three layers: a grid, Toronto's main streets, and the wind on top. The
// streets are turned so that the city's own grid is upright. The wind over them is one hour of a
// real day, as long lines that never touch. A few start first, on a very coarse grid, and run as far
// as they can both ways. Finer grids then fill the gaps, but only where a long line still fits.
// Last, each line is cut where a street passes and goes on in line with itself on the other side.
//
// It follows city-map/toronto-postal-code.ts. toronto-wind.ts is the same wind without the city.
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

/** Versions worth keeping. */
const saved = {
  eye: { seed: '42', place: 'eye', ground: 'light', contrast: 2.7 },
  night: { seed: '51', place: 'eye', ground: 'dark', contrast: 5 },
  city: { seed: '52', place: 'city', ground: 'light', contrast: 2.7 },
  lake: { seed: '55', place: 'lake', ground: 'light', contrast: 2.7 },
} as const;

/** Clear space between two pieces of street. */
const STREET_GAP = 2;
/** Shortest line of wind on each round of a grid. Where only a stub would fit, nothing goes. */
const LENGTHS = [900, 600, 400, 250, 150];

const config = {
  /** Empty opens on a new one. */
  seed: '',
  place: 'eye',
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
  /** Contrast of the wind and of the streets against the ground, as WCAG ratios. */
  contrast: 2.7,
  streetContrast: 1.6,
  /** Clear edge around the wind, where it crosses the city. */
  edge: 1.5,
  /** Break the wind where a street passes. Off, it runs over the streets. */
  broken: true,
  /** Clear space between a street and the wind it breaks. */
  clear: 2.5,
  /** Shortest piece of wind to keep between two streets. */
  sliver: 7,
  cells: 24,
  margin: 1,
  gridLine: 1.2,
  /** Empty lets the seed decide. */
  ground: '' as Ground | '',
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
  // One colour for each layer: the wind quiet, the streets and the grid paler still.
  const palette = cuspPalette({
    count: 3,
    ground: config.ground || undefined,
    targets: { mid: config.contrast, low: config.streetContrast },
  });
  const { mid, low } = palette.tiers;
  const { middle, km, street, smallest } = places[config.place];
  const cell = SIZE / (config.cells + config.margin * 2);
  const metres = (km * 1000) / cell;
  const place = (flat: number[]): Vec2[] =>
    Array.from({ length: flat.length / 2 }, (_, i) => [
      SIZE / 2 + (flat[i * 2] - middle[0]) / metres,
      SIZE / 2 + (flat[i * 2 + 1] - middle[1]) / metres,
    ]);

  const blow = createWind(config.date, { size: SIZE, metres, middle, turn: city.turn });
  const frame = {
    size: SIZE,
    margin: config.margin * cell,
    wind: (at: Vec2) => blow(at, config.hour),
    lengths: LENGTHS,
    startHour: config.hour,
    hours: Infinity,
  };
  // Two layers that know nothing of each other.
  const { streets } = fillWithBands({
    ...frame,
    gap: STREET_GAP,
    passes: [],
    streets: city.streets
      .filter(([rank]) => rank <= smallest)
      .map(([rank, ...flat]) => ({
        points: place(flat),
        width: rank === 0 ? street * 1.33 : street,
      })),
  });
  const { bands } = fillWithBands({
    ...frame,
    gap: config.gap,
    apart: config.apart,
    upwind: true,
    // The first lines start in the middle of every cell, and each finer grid doubles that.
    passes: Array.from({ length: config.rounds + 1 }, (_, i) => ({
      spacing: (cell * config.first) / 2 ** i,
      widths: [1, 0.75, 0.55].map((width) => width * config.width),
    })),
  });
  console.log('seed:', config.seed, `${streets.length} pieces of street, ${bands.length} of wind`);

  return {
    cell,
    streets,
    wind: config.broken ? breakAt(streets, bands) : bands,
    inks: { ground: palette.bg.css, grid: low[0].css, street: low[2].css, wind: mid[1].css },
  };
}

/** Every setting. Only `onCompose` settings lay the lines again. */
function createPanel(onCompose: () => void, onDraw: () => void) {
  const pane = new Pane({ title: 'toronto-wind-streets' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const jump = (version: Partial<typeof config>) => {
    Object.assign(config, version);
    // Refreshing reports the new values as changes, which composes them.
    pane.refresh();
  };
  const optionsOf = (names: string[]) => Object.fromEntries(names.map((name) => [name, name]));

  pane.addBinding(config, 'seed').on('change', onCompose);
  pane
    .addButton({ title: 'new version' })
    .on('click', () => jump({ seed: Random.getRandomSeed() }));
  Object.entries(saved).forEach(([title, version]) =>
    pane.addButton({ title }).on('click', () => jump(version)),
  );
  pane
    .addBinding(config, 'place', { options: optionsOf(Object.keys(places)) })
    .on('change', onCompose);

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

  const streets = pane.addFolder({ title: 'streets' });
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
    .addBinding(config, 'ground', { options: { 'from the seed': '', light: 'light', dark: 'dark' } })
    .on('change', onCompose);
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
    const { cell, streets, wind, inks } = piece;
    context.fillStyle = inks.ground;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = inks.grid;
    context.lineWidth = config.gridLine;
    context.lineCap = 'square';
    context.lineJoin = 'round';
    context.beginPath();
    for (let i = 0; i <= config.cells; i++) {
      const at = (config.margin + i) * cell;
      const [from, to] = [config.margin * cell, SIZE - config.margin * cell];
      context.moveTo(at, from);
      context.lineTo(at, to);
      context.moveTo(from, at);
      context.lineTo(to, at);
    }
    context.stroke();

    context.lineCap = 'butt';
    const draw = ({ steps, width: lineWidth }: Band, ink: string, edge = 0) => {
      context.strokeStyle = ink;
      context.lineWidth = lineWidth + edge * 2;
      context.beginPath();
      steps.forEach(({ at: [x, y] }) => context.lineTo(x, y));
      context.stroke();
    };
    streets.forEach((band) => draw(band, inks.ground, STREET_GAP));
    streets.forEach((band) => draw(band, inks.street));
    if (config.edge > 0) wind.forEach((band) => draw(band, inks.ground, config.edge));
    wind.forEach((band) => draw(band, inks.wind));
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
