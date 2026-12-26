import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { STRIDE, fillWithBands } from './bands';
import type { Pass } from './bands';
import { createWind, dates } from './field';

// Let nature finish it. Every band starts at a point of a strict grid laid over Toronto, north up.
// From there the wind of one real day carries it across the city, hour by hour and to scale, until
// it would touch another band. Each cut marks an hour, so a long piece is a fast wind. Where the air
// was almost still, nothing gets drawn.
//
// References:
//   - Tyler Hobbs, Fidenza: https://www.tylerxhobbs.com/works/fidenza
//
// Wind from NOAA's HRRR weather model. See scripts/toronto-wind.py.

/** Widths for each grid. */
const weights = {
  thin: [[9, 6], [6, 4, 2.4], [3.2, 2.4, 1.6], [2, 1.5], [1.4]],
  mixed: [[22, 14, 8], [12, 7, 4], [7, 4, 2.4], [4, 2.4, 1.6], [2, 1.4]],
};

/** Versions worth keeping. */
const saved = {
  day: { seed: '7', weight: 'thin' },
  night: { seed: '14', weight: 'thin' },
  wide: { seed: '1', weight: 'mixed' },
} as const;

const config = {
  /** Empty opens on a new one. */
  seed: '',
  date: '2026-01-06',
  /** Hours after midnight when the bands set off, and how long the wind has them for. */
  startHour: 0,
  hours: 8,
  weight: 'thin' as keyof typeof weights,
  /** Leave a cut in a band every hour. */
  cuts: true,
  /** Points across the coarsest grid. Each of the others has twice as many as the one before. */
  points: 11,
  gap: 2,
  margin: 45,
  /** Kilometres of the city across the canvas. */
  span: 46,
  /** Empty lets the seed decide. */
  ground: '' as Ground | '',
  /** Share of the bands in the main ink. */
  main: 0.5,
};

const SIZE = 1080;
const LENGTHS = [200, 90, 40, 14];

/** Everything the seed and the settings decide. */
function compose() {
  Random.setSeed(config.seed);
  const palette = cuspPalette({ count: 3, ground: config.ground || undefined });
  const { high, mid, low } = palette.tiers;
  const accents = Random.shuffle([...high.slice(1), ...mid, ...low]).map(
    ({ css }: { css: string }, i: number) => ({ value: css, weight: 0.75 ** i }),
  );
  const pickInk = (): string =>
    Random.chance(config.main) ? high[0].css : (Random.weightedSet(accents) as string);

  const coarsest = (SIZE - config.margin * 2) / config.points;
  const bands = fillWithBands({
    size: SIZE,
    gap: config.gap,
    margin: config.margin,
    wind: createWind(config.date, { size: SIZE, metres: (config.span * 1000) / SIZE }),
    passes: weights[config.weight].map((widths, i): Pass => ({ spacing: coarsest / 2 ** i, widths })),
    lengths: LENGTHS,
    startHour: config.startHour,
    hours: config.hours,
  }).bands.map((band) => ({ ...band, ink: pickInk() }));

  console.log('seed:', config.seed, `${bands.length} bands`);
  return { ground: palette.bg.css, bands };
}

/** Every setting. Only `onCompose` settings lay the bands again. */
function createPanel(onCompose: () => void, onDraw: () => void) {
  const pane = new Pane({ title: 'toronto-wind' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const jump = (version: Partial<typeof config>) => {
    Object.assign(config, version);
    // Refreshing reports the new values as changes, which composes them.
    pane.refresh();
  };

  pane.addBinding(config, 'seed').on('change', onCompose);
  pane.addButton({ title: 'new version' }).on('click', () => jump({ seed: Random.getRandomSeed() }));
  Object.entries(saved).forEach(([title, version]) =>
    pane.addButton({ title }).on('click', () => jump(version)),
  );

  const wind = pane.addFolder({ title: 'wind' });
  wind
    .addBinding(config, 'date', { options: Object.fromEntries(dates.map((d) => [d, d])) })
    .on('change', onCompose);
  wind
    .addBinding(config, 'startHour', { min: 0, max: 23, step: 1, label: 'from hour' })
    .on('change', onCompose);
  wind.addBinding(config, 'hours', { min: 1, max: 24, step: 1 }).on('change', onCompose);
  wind
    .addBinding(config, 'span', { min: 15, max: 60, step: 1, label: 'km across' })
    .on('change', onCompose);

  const bands = pane.addFolder({ title: 'bands' });
  bands
    .addBinding(config, 'weight', { options: { thin: 'thin', mixed: 'mixed' } })
    .on('change', onCompose);
  bands.addBinding(config, 'cuts').on('change', onDraw);
  bands.addBinding(config, 'points', { min: 4, max: 20, step: 1 }).on('change', onCompose);
  bands.addBinding(config, 'gap', { min: 1, max: 8, step: 0.1 }).on('change', onCompose);
  bands.addBinding(config, 'margin', { min: 0, max: 200, step: 5 }).on('change', onCompose);

  const colour = pane.addFolder({ title: 'colour' });
  colour
    .addBinding(config, 'ground', { options: { 'from the seed': '', light: 'light', dark: 'dark' } })
    .on('change', onCompose);
  colour.addBinding(config, 'main', { min: 0, max: 1, step: 0.05 }).on('change', onCompose);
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
    context.fillStyle = piece.ground;
    context.fillRect(0, 0, width, height);

    context.lineCap = 'butt';
    context.lineJoin = 'round';
    const cut = Math.max(1, Math.round(config.gap / STRIDE));
    piece.bands.forEach(({ steps, width: lineWidth, ink }) => {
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
