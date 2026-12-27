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
// streets are turned so that the city's own grid is upright. The wind of one real day then draws
// over everything: each line starts at a point of the grid and is carried, hour by hour and to
// scale, until it would touch another line of wind. A cut marks an hour. Where the air was almost
// still, only the city shows.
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
  city: { middle: [2200, 1700], km: 1.9, street: 4.5, smallest: 1 },
  calm: { middle: [-8000, 2500], km: 0.4, street: 11, smallest: 2 },
  lake: { middle: [-500, 7000], km: 0.5, street: 9, smallest: 2 },
};

/** Versions worth keeping. */
const saved = {
  calm: { seed: '42', place: 'calm', ground: 'light', contrast: 2.7 },
  night: { seed: '51', place: 'calm', ground: 'dark', contrast: 5 },
  city: { seed: '52', place: 'city', ground: 'light', contrast: 2.7 },
  lake: { seed: '55', place: 'lake', ground: 'light', contrast: 2.7 },
} as const;

/** Clear space between two pieces of street. */
const STREET_GAP = 2;
/** Length of the cut that marks an hour. */
const CUT = 2;
/** Shortest line of wind on each round, as `lengths` in bands.ts. */
const LENGTHS = [400, 200, 100, 50, 28];

const config = {
  /** Empty opens on a new one. */
  seed: '',
  place: 'calm',
  date: '2026-01-06',
  /** Hours after midnight when the lines set off, and how long the wind has them for. */
  startHour: 0,
  hours: 8,
  cuts: true,
  /** Widest line of wind, and the least space between two. */
  width: 2.2,
  gap: 5,
  /** Contrast of the wind and of the streets against the ground, as WCAG ratios. */
  contrast: 2.7,
  streetContrast: 1.6,
  /** Clear edge around the wind, where it crosses the city. */
  edge: 1.5,
  cells: 24,
  margin: 1,
  gridLine: 1.2,
  /** Empty lets the seed decide. */
  ground: '' as Ground | '',
};

const SIZE = 1080;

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

  const frame = {
    size: SIZE,
    margin: config.margin * cell,
    wind: createWind(config.date, { size: SIZE, metres, middle, turn: city.turn }),
    lengths: LENGTHS,
    startHour: config.startHour,
    hours: config.hours,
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
    // The first lines start in the middle of every cell, and each finer grid doubles that.
    passes: [[1, 0.75], [0.75, 0.55], [0.55, 0.45]].map((widths, i) => ({
      spacing: cell / 2 ** i,
      widths: widths.map((width) => width * config.width),
    })),
  });
  console.log('seed:', config.seed, `${streets.length} pieces of street, ${bands.length} of wind`);

  return {
    cell,
    streets,
    wind: bands,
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
  wind
    .addBinding(config, 'startHour', { min: 0, max: 23, step: 1, label: 'from hour' })
    .on('change', onCompose);
  wind.addBinding(config, 'hours', { min: 1, max: 24, step: 1 }).on('change', onCompose);
  wind.addBinding(config, 'width', { min: 0.6, max: 12, step: 0.1 }).on('change', onCompose);
  wind.addBinding(config, 'gap', { min: 1, max: 20, step: 0.5 }).on('change', onCompose);
  wind.addBinding(config, 'edge', { min: 0, max: 6, step: 0.5 }).on('change', onDraw);
  wind.addBinding(config, 'contrast', { min: 1.5, max: 9, step: 0.1 }).on('change', onCompose);
  wind.addBinding(config, 'cuts').on('change', onDraw);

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
    const draw = ({ steps, width: lineWidth }: Band, ink: string, edge = 0, cuts = false) => {
      context.strokeStyle = ink;
      context.lineWidth = lineWidth + edge * 2;
      context.beginPath();
      let resume = 0;
      steps.forEach(({ at: [x, y], hour }, i) => {
        const struck = i > 0 && Math.floor(hour) !== Math.floor(steps[i - 1].hour);
        if (cuts && struck) resume = i + Math.round(CUT / STRIDE);
        if (i === resume) context.moveTo(x, y);
        else if (i > resume) context.lineTo(x, y);
      });
      context.stroke();
    };
    streets.forEach((band) => draw(band, inks.ground, STREET_GAP));
    streets.forEach((band) => draw(band, inks.street));
    if (config.edge > 0) wind.forEach((band) => draw(band, inks.ground, config.edge));
    wind.forEach((band) => draw(band, inks.wind, 0, config.cuts));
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
