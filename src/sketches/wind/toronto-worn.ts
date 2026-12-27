import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { createPacking } from '../city-map/packing';
import { busyCodes, codes, deadEnds, layArea } from '../city-map/postal';
import { createWind, dates } from './field';
import type { Vec2 } from './field';
import places from './places.json';
import { wear } from './worn';
import type { Landing } from './worn';

// Let nature finish it. One Toronto postal area, packed with strokes as in
// city-map/toronto-postal-code.ts, and then left out in the wind of one real day. The side the
// wind comes from stays whole. On the other side strokes come loose, swing round and blow away, and
// the further one has gone the later in the day it is: the stream bends where the wind changed.
// Blown strokes can also leave a trail of themselves, or pile up in a drift at the edge of the grid.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py.
// Wind from NOAA's HRRR weather model. See scripts/toronto-wind.py.

type Inks = 'colour' | 'black and white';

/** One day in August the wind turned half a circle. On both January 6ths here it blew west. */
const august = { date: '2024-08-18', hour: 8, hours: 9 };

/** What every saved version starts from, so that one leaves nothing behind for the next. */
const usual = { landing: 'spread', hold: 0.3, swing: 60, piled: 0.85, stroke: 4.4, gap: 1.9 };
const ink = { inks: 'black and white', ground: 'light', gridLine: 0.6 };
const inkM9A = {
  ...usual,
  ...august,
  ...ink,
  ...{ seed: '47', code: 'M9A' },
  ...{ scale: 0.72, reach: 0.8, fray: 0.45, gusts: 0.3, gustWidth: 110, flight: 800 },
};

/** Versions worth keeping. */
const saved = {
  M9A: {
    ...usual,
    ...august,
    seed: '47',
    code: 'M9A',
    ...{ scale: 0.72, reach: 0.8, fray: 0.45, gusts: 0.3, gustWidth: 110, flight: 800 },
    ...{ inks: 'colour', ground: '', gridLine: 1.2 },
  },
  'M9A, black on white': inkM9A,
  M4L: {
    ...usual,
    ...{ date: '2024-01-06', hour: 11, hours: 14 },
    seed: '7',
    code: 'M4L',
    ...{ scale: 0.8, reach: 1, fray: 0.6, gusts: 0.3, gustWidth: 110, flight: 900 },
    ...{ inks: 'colour', ground: '', gridLine: 1.2 },
  },
  M2H: {
    ...usual,
    ...august,
    hours: 8,
    seed: '43',
    code: 'M2H',
    ...{ scale: 0.72, reach: 0.7, fray: 0.45, gusts: 0.25, gustWidth: 110, flight: 700 },
    ...{ inks: 'colour', ground: '', gridLine: 1.2 },
  },
  'M2H, white on black': {
    ...usual,
    ...{ date: '2026-01-06', hour: 12, hours: 13 },
    seed: '43',
    code: 'M2H',
    ...{ scale: 0.72, reach: 1, fray: 0.6, gusts: 0.35, gustWidth: 110, flight: 900 },
    ...{ inks: 'black and white', ground: 'dark', gridLine: 0.6 },
  },
  'M4L, trails': {
    ...usual,
    ...{ date: '2024-01-06', hour: 11, hours: 14 },
    seed: '7',
    code: 'M4L',
    landing: 'trail',
    ...{ scale: 0.8, reach: 0.8, fray: 0.45, gusts: 0.35, gustWidth: 110, flight: 800 },
    ...{ inks: 'colour', ground: '', gridLine: 1.2 },
  },
  'M9A, trails': { ...inkM9A, landing: 'trail' },
  'M9A, drift': {
    ...inkM9A,
    landing: 'drift',
    ...{ swing: 3000, piled: 0.93, reach: 0.95, fray: 0.4, gusts: 0.25 },
  },
  'M9A, bones': { ...inkM9A, hold: 3, reach: 1.2, fray: 0.4, gusts: 0.2 },
  'M9A, big': {
    ...inkM9A,
    ...{ stroke: 9, gap: 3.4, scale: 0.9, reach: 0.85, gustWidth: 150 },
  },
} as const;

const config = {
  seed: '47',
  /** A postal area such as 'M5V'. Empty lets the seed decide. */
  code: 'M9A',
  date: '2024-08-18',
  /** When the wind reaches the city, and how many hours pass on its way across the paper. */
  hour: 8,
  hours: 9,
  /** Room for the area as a share of the grid, and how far it sits towards the wind, 0 to 1. */
  scale: 0.72,
  shift: 1,
  reach: 0.8,
  fray: 0.45,
  gusts: 0.3,
  gustWidth: 110,
  flight: 800,
  hold: 0.3,
  swing: 60,
  /** Where blown strokes end up, and the share of them that a drift gathers. */
  landing: 'spread' as Landing,
  piled: 0.85,
  cells: 24,
  margin: 1,
  gridLine: 1.2,
  stroke: 4.4,
  gap: 1.9,
  inks: 'colour' as Inks,
  /** Empty lets the seed decide. */
  ground: '' as Ground | '',
};
declare global {
  interface Window {
    /** Settings to open with instead, for rendering several versions from a script. */
    __worn?: Partial<typeof config>;
  }
}

const SIZE = 1080;
/** Degrees that postal.json is turned, so that the city's grid is upright. */
const TURN = 18.1;

function compose() {
  Random.setSeed(config.seed);
  const picked = Random.pick(busyCodes) as string;
  const code = config.code || picked;
  const palette = cuspPalette({ count: 3, ground: config.ground || undefined });
  const { high, mid, low } = palette.tiers;
  const inks = [high[0], mid[1], low[2]].map(({ css }) => css);

  const cell = SIZE / (config.cells + config.margin * 2);
  const margin = (config.margin + 0.5) * cell;
  const inner = SIZE - margin * 2;
  const laid = layArea(code, SIZE, (SIZE - inner * config.scale) / 2);

  const blow = createWind(config.date, {
    size: SIZE,
    metres: laid.metres,
    middle: (places as unknown as Record<string, Vec2>)[code],
    turn: TURN,
  });
  const centre: Vec2 = [SIZE / 2, SIZE / 2];
  const windFrom = (hour: number) => {
    const [x, y] = blow(centre, Math.min(23.9, hour));
    return Math.atan2(y, x);
  };
  const towards = windFrom(config.hour);

  // Slide the area towards the wind, as far as the grid allows, to leave room for the stream.
  const corners = laid.outline.flat();
  const slack = [0, 1].map((axis) => {
    const values = corners.map((at) => at[axis]);
    const go = -[Math.cos(towards), Math.sin(towards)][axis];
    const free = go < 0 ? Math.min(...values) - margin : SIZE - margin - Math.max(...values);
    // An axis that the wind hardly blows along keeps the area near the middle.
    return Math.sign(go) * Math.min(free, free * Math.abs(go) * 1.2) * config.shift;
  });
  const slide = ([x, y]: Vec2): Vec2 => [x + slack[0], y + slack[1]];
  const outline = laid.outline.map((ring) => ring.map(slide));
  const streets = laid.streets.map(({ rank, points }) => ({ rank, points: points.map(slide) }));
  const middle = slide(centre);

  /** The hour passes with distance from the city, so that neighbouring strokes agree. */
  const windAt = ([x, y]: Vec2) => {
    const distance = Math.hypot(x - middle[0], y - middle[1]);
    return windFrom(config.hour + (distance / SIZE) * config.hours);
  };

  const pitch = config.stroke + config.gap;
  const packing = createPacking(outline, {
    size: SIZE,
    pitch,
    length: [2, 11],
    cross: 0.25,
    bend: 0.15,
  });
  const ringRadius = pitch * 0.9;
  const rings = deadEnds(streets, outline, config.stroke).filter((end) =>
    packing.addRing(end, ringRadius),
  );
  streets.forEach(({ points }) => packing.addStreet(points));
  packing.fill();

  const worn = wear(packing.strokes, rings, {
    ...config,
    size: SIZE,
    pitch,
    outline,
    windAt,
    towards,
    wall: config.margin * cell + pitch,
  });
  const blown = worn.strokes.filter((stroke) => stroke.blown > 0).length;
  console.log(
    'seed:',
    config.seed,
    code,
    `${worn.strokes.length} strokes, ${blown} blown, ${worn.gone} gone`,
  );

  // A trail is one stroke seen again and again, so it keeps its ink.
  const trailInks = new Map<number, string>();
  const strokes = worn.strokes.map(({ points, kind, trail }) => {
    const known = trail === undefined ? undefined : trailInks.get(trail);
    const ink =
      known ?? (Random.pick(kind === 'street' ? [inks[0], inks[0], inks[1]] : inks) as string);
    if (trail !== undefined) trailInks.set(trail, ink);
    return { points, ink };
  });

  const colours = { ground: palette.bg.css, grid: palette.tiers.mid[0].css, ring: inks[0] };
  if (config.inks === 'black and white') {
    const [ground, ink] =
      palette.options.ground === 'dark' ? ['black', 'white'] : ['white', 'black'];
    strokes.forEach((stroke) => (stroke.ink = ink));
    Object.assign(colours, { ground, grid: ink, ring: ink });
  }
  return {
    code,
    cell,
    strokes,
    rings: worn.rings.map(({ points }) => points[0]),
    ringRadius,
    colours,
  };
}

/** Every setting, and the versions worth keeping. */
function createPanel(compose: () => string) {
  const pane = new Pane({ title: 'toronto-worn' }) as any;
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
  const slider = (folder: any, key: keyof typeof config, min: number, max: number, step: number) =>
    folder.addBinding(config, key, { min, max, step }).on('change', onCompose);

  pane.addBinding(shown, 'area', { readonly: true, label: 'drawing' });
  pane.addBinding(config, 'seed').on('change', onCompose);
  pane
    .addButton({ title: 'new version' })
    .on('click', () => jump({ seed: Random.getRandomSeed(), code: '' }));
  Object.entries(saved).forEach(([title, version]) =>
    pane.addButton({ title }).on('click', () => jump(version as Partial<typeof config>)),
  );
  pane
    .addBinding(config, 'code', {
      label: 'area',
      options: { 'from the seed': '', ...optionsOf([...codes].sort()) },
    })
    .on('change', onCompose);

  const wind = pane.addFolder({ title: 'wind' });
  wind.addBinding(config, 'date', { options: optionsOf(dates) }).on('change', onCompose);
  slider(wind, 'hour', 0, 23, 1);
  slider(wind, 'hours', 0, 24, 1);
  slider(wind, 'reach', 0, 1.5, 0.01);
  slider(wind, 'fray', 0.05, 1.5, 0.01);
  slider(wind, 'gusts', 0, 0.6, 0.01);
  slider(wind, 'gustWidth', 20, 400, 5);
  slider(wind, 'flight', 20, 900, 10);
  slider(wind, 'hold', 0, 3, 0.01);
  slider(wind, 'swing', 5, 3000, 5);
  wind
    .addBinding(config, 'landing', { options: optionsOf(['spread', 'trail', 'drift']) })
    .on('change', onCompose);
  slider(wind, 'piled', 0, 1, 0.01);

  const city = pane.addFolder({ title: 'city' });
  slider(city, 'scale', 0.3, 1, 0.01);
  slider(city, 'shift', 0, 1, 0.05);
  slider(city, 'stroke', 2, 16, 0.1);
  slider(city, 'gap', 0.5, 10, 0.1);
  slider(city, 'cells', 4, 60, 1);
  slider(city, 'gridLine', 0.1, 6, 0.1);
  city
    .addBinding(config, 'inks', { options: optionsOf(['colour', 'black and white']) })
    .on('change', onCompose);
  city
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

  Object.assign(config, window.__worn);
  config.seed ||= Random.getRandomSeed();
  let piece = compose();
  const { pane, show } = createPanel(() => {
    piece = compose();
    props.render();
    return piece.code;
  });
  show(piece.code);

  wrap.render = ({ width, height }: SketchProps) => {
    const { cell, strokes, rings, ringRadius, colours } = piece;
    const [near, far] = [config.margin * cell, SIZE - config.margin * cell];
    context.fillStyle = colours.ground;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = colours.grid;
    context.lineWidth = config.gridLine;
    context.lineCap = 'square';
    context.lineJoin = 'miter';
    context.beginPath();
    for (let i = 0; i <= config.cells; i++) {
      const at = near + i * cell;
      context.moveTo(at, near);
      context.lineTo(at, far);
      context.moveTo(near, at);
      context.lineTo(far, at);
    }
    context.stroke();

    // The gap around every stroke first, then the strokes.
    const draw = (lineWidth: number, ink?: string) => {
      context.lineWidth = lineWidth;
      strokes.forEach((stroke) => {
        context.strokeStyle = ink ?? stroke.ink;
        context.beginPath();
        stroke.points.forEach(([x, y]) => context.lineTo(x, y));
        context.stroke();
      });
      rings.forEach(([x, y]) => {
        context.strokeStyle = ink ?? colours.ring;
        context.beginPath();
        context.arc(x, y, ringRadius, 0, Math.PI * 2);
        context.stroke();
      });
    };
    context.lineJoin = 'round';
    draw(config.stroke + config.gap * 2, colours.ground);
    draw(config.stroke);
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
