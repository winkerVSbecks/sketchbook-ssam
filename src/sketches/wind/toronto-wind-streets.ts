import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { STRIDE, fillWithBands } from './bands';
import { createWind, dates } from './field';
import type { Vec2 } from './field';
import city from './streets.json';

// Let nature finish it: a grid, then Toronto's main streets, then the wind. The streets are laid
// first, turned so that the city's own grid is upright. Lines then set off from points of the
// drawn grid, and the wind of one real day carries each across its block until it would touch
// something. A cut in one marks an hour. Where the air was almost still, the grid shows through.
//
// It follows city-map/toronto-postal-code.ts, with wind in place of the invented strokes.
// toronto-wind.ts is the same wind without the city.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-main-streets.py.
// Wind from NOAA's HRRR weather model. See scripts/toronto-wind.py.

type Place = {
  /** Metres across and down from the middle of the city. */
  middle: Vec2;
  /** Kilometres a cell of the grid covers. */
  km: number;
  /** Width of a line. Highways are a little wider. */
  stroke: number;
  gap: number;
  /** Smallest streets drawn: 1 for secondary, 2 for tertiary. */
  streets: number;
};

const places: Record<string, Place> = {
  lake: { middle: [-500, 7000], km: 0.5, stroke: 4.5, gap: 1.9, streets: 2 },
  calm: { middle: [-8000, 2500], km: 0.4, stroke: 5, gap: 2, streets: 2 },
  city: { middle: [2200, 1700], km: 1.9, stroke: 3, gap: 1.5, streets: 1 },
};

/** Versions worth keeping. */
const saved = {
  lake: { seed: '34', place: 'lake', ground: 'dark' },
  calm: { seed: '33', place: 'calm', ground: 'light' },
  city: { seed: '31', place: 'city', ground: 'dark' },
} as const;

const config = {
  /** Empty opens on a new one. */
  seed: '',
  place: 'calm',
  date: '2026-01-06',
  /** Hours after midnight when the lines set off, and how long the wind has them for. */
  startHour: 0,
  hours: 8,
  /** Keep the wind inside the city limits, or let it fill the grid. */
  inside: true,
  cuts: true,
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
  const palette = cuspPalette({ count: 3, ground: config.ground || undefined });
  const { high, mid, low } = palette.tiers;
  const windInks = [mid[1], mid[2], low[2]].map(({ css }) => css);

  const { middle, km, stroke, gap, streets: smallest } = places[config.place];
  const cell = SIZE / (config.cells + config.margin * 2);
  const metres = (km * 1000) / cell;
  const place = (flat: number[]): Vec2[] =>
    Array.from({ length: flat.length / 2 }, (_, i) => [
      SIZE / 2 + (flat[i * 2] - middle[0]) / metres,
      SIZE / 2 + (flat[i * 2 + 1] - middle[1]) / metres,
    ]);

  const { streets, bands } = fillWithBands({
    size: SIZE,
    gap,
    margin: config.margin * cell,
    outline: config.inside ? city.outline.map(place) : undefined,
    streets: city.streets
      .filter(([rank]) => rank <= smallest)
      .map(([rank, ...flat]) => ({
        points: place(flat),
        width: rank === 0 ? stroke * 1.33 : stroke,
      })),
    wind: createWind(config.date, { size: SIZE, metres, middle, turn: city.turn }),
    // The first lines start twice in every cell, and each finer grid doubles that.
    passes: [[1], [1], [1, 0.67], [0.53]].map((widths, i) => ({
      spacing: cell / 2 ** (i + 1),
      widths: widths.map((width) => width * stroke),
    })),
    lengths: [27, 13, 5.5, 2.2].map((length) => length * stroke),
    startHour: config.startHour,
    hours: config.hours,
  });
  console.log('seed:', config.seed, `${streets.length} pieces of street, ${bands.length} of wind`);

  const lines = [
    ...streets.map((band) => ({ ...band, ink: high[0].css })),
    ...bands.map((band) => ({ ...band, ink: Random.pick(windInks) as string })),
  ];
  return { palette, cell, gap, lines };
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
  wind.addBinding(config, 'inside', { label: 'inside city' }).on('change', onCompose);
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
    const { palette, cell, gap, lines } = piece;
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = palette.tiers.mid[0].css;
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

    // Clear the grid from around every line first, then draw the lines.
    lines.forEach(({ steps, width: lineWidth }) => {
      context.strokeStyle = palette.bg.css;
      context.lineWidth = lineWidth + gap * 2;
      context.beginPath();
      steps.forEach(({ at: [x, y] }) => context.lineTo(x, y));
      context.stroke();
    });

    context.lineCap = 'butt';
    const cut = Math.max(1, Math.round(gap / STRIDE));
    lines.forEach(({ steps, width: lineWidth, ink }) => {
      context.strokeStyle = ink;
      context.lineWidth = lineWidth;
      context.beginPath();
      let resume = 0;
      steps.forEach(({ at: [x, y], hour }, i) => {
        const struck = i > 0 && Math.floor(hour) !== Math.floor(steps[i - 1].hour);
        if (config.cuts && struck) resume = i + cut;
        if (i === resume) context.moveTo(x, y);
        else if (i > resume) context.lineTo(x, y);
      });
      context.stroke();
    });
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
