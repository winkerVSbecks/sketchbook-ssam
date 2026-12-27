import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { busyCodes, codes, layArea } from '../city-map/postal';
import { createWind, dates } from './field';
import type { Vec2 } from './field';
import places from './places.json';
import { contour, solveEddies, solveStream } from './stream';
import type { Ground, Raster } from './stream';

// Let nature finish it, with nothing drawn but the wind. One Toronto postal area is only the place
// where the lines have to give way, like a stone in a stream. They never cross or break.
//
// Which way the wind blows, and how hard, is one real hour over the area: the harder, the closer
// the lines. What the city does to it is made up, in one of four ways:
//   around   the area is solid. Lines split in front of it, crowd past and close behind it.
//   wake     as around, with swirls left turning behind it.
//   creases  the wind goes through, but every block between the streets turns it its own way.
//   eddies   as around, and the air caught in each block goes round and round. The streets are
//            where it is still.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py.
// Wind from NOAA's HRRR weather model. See scripts/toronto-wind.py.

type Take = 'around' | 'wake' | 'creases' | 'eddies';
/** One ink, one for each side of the city (and each way an eddy turns), or a mix. */
type Inks = 'one' | 'sides' | 'mixed';

const jan6 = { seed: '47', date: '2026-01-06', hour: 15 };
const around = {
  take: 'around',
  gap: 24,
  crowd: 0.1,
  width: 1.6,
  edge: 200,
  upwind: 0,
  inks: 'sides',
  colour: true,
} as const;
const eddies = { ...around, take: 'eddies', crowd: 0.25, edge: 130, spin: 3 } as const;
const wake = { ...around, take: 'wake', crowd: 0.2, edge: 330, upwind: 220, spin: 3 } as const;
const creases = { ...around, take: 'creases', gap: 12, crowd: 1, edge: 130, inks: 'one' } as const;

/** Versions worth keeping. */
const saved = {
  eddies: { ...jan6, ...eddies, code: 'M9A', ground: 'dark' },
  'eddies, light': { ...jan6, ...eddies, seed: '5', code: 'M4X', edge: 150, ground: 'light' },
  around: { ...jan6, ...around, code: 'M9A', ground: 'dark' },
  wake: { ...jan6, ...wake, seed: '12', code: 'M4X', ground: 'light' },
  creases: { ...jan6, ...creases, code: 'M4X', bend: 10, ground: 'dark', colour: false },
} as const;

const config = {
  seed: '47',
  /** A postal area such as 'M5V'. Empty lets the seed decide. */
  code: 'M9A',
  date: '2026-01-06',
  /** Hour of the day, from midnight to midnight. */
  hour: 15,
  take: 'eddies' as Take,
  /** Space between lines in a wind of 1 m/s. It shrinks with the root of the speed. */
  gap: 24,
  /** How much of that is left between the lines that pass closest to the city. */
  crowd: 0.25,
  width: 1.6,
  /** Space between the area and the edge of the canvas. */
  edge: 130,
  /** How far the area is moved from the middle, against the wind. */
  upwind: 0,
  /** Strength of the swirls behind the city, and of the air going round in the blocks. */
  spin: 3,
  /** How much stiffer a block is along its own direction than across it. */
  bend: 10,
  ground: 'dark' as 'light' | 'dark',
  inks: 'sides' as Inks,
  colour: true,
};

const SIZE = 1080;
const FRAME = 40;
/** Air past the edges of the canvas, so that the wind has bent by the time it comes in. */
const BEYOND = 160;
/** Degrees that postal.json is turned, so that the city's grid is upright. */
const TURN = 18.1;
const COUNT = 701;
const STEP = (SIZE + BEYOND * 2) / (COUNT - 1);
const raster: Raster = { count: COUNT, step: STEP, start: -BEYOND };
const AIR: Ground = { angle: 0, along: 1, across: 1 };
/** Shortest line to draw, in points. */
const SPECK = 16;
/** Width of the still air between eddies. */
const STREET = 5;

type Block = { angle: number; area: number };

/** The area as cells: which are in it, and which block between the streets each belongs to. */
function layCells({ outline, streets }: Pick<ReturnType<typeof layArea>, 'outline' | 'streets'>) {
  const context = new OffscreenCanvas(COUNT, COUNT).getContext('2d', { willReadFrequently: true })!;
  const covers = (paint: () => void) => {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, COUNT, COUNT);
    context.setTransform(1 / STEP, 0, 0, 1 / STEP, BEYOND / STEP, BEYOND / STEP);
    paint();
    const { data } = context.getImageData(0, 0, COUNT, COUNT);
    return Uint8Array.from({ length: COUNT * COUNT }, (_, i) => (data[i * 4 + 3] > 127 ? 1 : 0));
  };
  const path = (points: Vec2[]) => {
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x, y));
  };
  const isCity = covers(() => {
    for (const ring of outline) {
      path(ring);
      context.fill();
    }
  });
  const isStreet = covers(() => {
    context.lineWidth = STREET;
    outline.forEach((ring) => {
      path([...ring, ring[0]]);
      context.stroke();
    });
    streets.forEach(({ points }) => {
      path(points);
      context.stroke();
    });
  });

  // Each patch of cells that streets close off is a block.
  const blockOf = new Int32Array(COUNT * COUNT);
  const sides = [1, -1, COUNT, -COUNT];
  const blocks: Block[] = [{ angle: 0, area: 1 }];
  for (let first = 0; first < blockOf.length; first++) {
    if (!isCity[first] || isStreet[first] || blockOf[first]) continue;
    const cells = [first];
    blockOf[first] = blocks.length;
    for (const cell of cells) {
      for (const side of sides) {
        const next = cell + side;
        if (!isCity[next] || isStreet[next] || blockOf[next]) continue;
        blockOf[next] = blocks.length;
        cells.push(next);
      }
    }
    // The way the block is longest.
    const xs = cells.map((cell) => cell % COUNT);
    const ys = cells.map((cell) => Math.floor(cell / COUNT));
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    const [mx, my] = [mean(xs), mean(ys)];
    const spread = mean(xs.map((x, i) => (x - mx) ** 2 - (ys[i] - my) ** 2));
    const lean = mean(xs.map((x, i) => (x - mx) * (ys[i] - my)));
    blocks.push({ angle: Math.atan2(2 * lean, spread) / 2, area: cells.length * STEP * STEP });
  }
  // The streets between blocks go to whichever is nearest.
  const nearest = blockOf.slice();
  for (let grown = true; grown;) {
    grown = false;
    const before = nearest.slice();
    for (let i = 0; i < nearest.length; i++) {
      if (!isCity[i] || before[i]) continue;
      nearest[i] = sides.map((side) => before[i + side]).find((block) => block > 0) ?? 0;
      if (nearest[i]) grown = true;
    }
  }
  return { isCity, blockOf, nearest, blocks };
}

const cellAt = ([x, y]: Vec2) =>
  Math.floor((y + BEYOND) / STEP) * COUNT + Math.floor((x + BEYOND) / STEP);

type Swirl = { at: Vec2; radius: number; turn: number };

/** Swirls that leave a city's two sides in turn, and grow as the wind carries them off. */
function shed(outline: Vec2[][], angle: number): Swirl[] {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const corners = outline.flat().map(([x, y]) => [x * cos + y * sin, y * cos - x * sin]);
  const [along, across] = [0, 1].map((axis) => corners.map((corner) => corner[axis]));
  const [top, bottom, back] = [Math.min(...across), Math.max(...across), Math.max(...along)];
  const tall = bottom - top;
  const swirls: Swirl[] = [];
  let distance = tall * 0.12;
  for (let i = 0; distance < SIZE; i++) {
    const side = i % 2 ? 1 : -1;
    const radius = tall * (0.17 + 0.03 * Math.min(i, 3)) * Random.range(0.9, 1.1);
    const a = back + distance;
    const b = (top + bottom) / 2 + side * tall * 0.2;
    swirls.push({ at: [a * cos - b * sin, b * cos + a * sin], radius, turn: -side });
    distance += tall * Random.range(0.42, 0.55);
  }
  return swirls;
}

/** Rounds off the steps that the cells leave in a line. The ends stay, and loops stay closed. */
function smooth(points: Vec2[]): Vec2[] {
  const last = points.length - 1;
  const isLoop = Math.hypot(points[0][0] - points[last][0], points[0][1] - points[last][1]) < 0.01;
  const reach = 3;
  if (last < reach * 4) return points;
  const at = (i: number) =>
    isLoop ? points[(i + last) % last] : points[Math.min(last, Math.max(0, i))];
  return points.map((point, i) => {
    if (!isLoop && (i < reach || i > last - reach)) return point;
    const near = Array.from({ length: reach * 2 + 1 }, (_, j) => at(i + j - reach));
    return [0, 1].map((axis) => near.reduce((sum, p) => sum + p[axis], 0) / near.length) as Vec2;
  });
}

type Line = { points: Vec2[]; width: number; ink: string };

/** Everything the settings decide. */
function compose() {
  Random.setSeed(config.seed);
  const picked = Random.pick(busyCodes) as string;
  const code = config.code || picked;
  const palette = cuspPalette({ count: 3, ground: config.ground });
  const { high, mid } = palette.tiers;
  const dark = config.ground === 'dark';
  const inks = config.colour
    ? [high[0].css, mid[1].css, mid[2].css]
    : [dark ? 'white' : 'black'];
  const ground = config.colour ? palette.bg.css : dark ? 'black' : 'white';

  const { metres, ...middled } = layArea(code, SIZE, config.edge);
  const blow = createWind(config.date, {
    size: SIZE,
    metres,
    middle: (places as unknown as Record<string, Vec2>)[code],
    turn: TURN,
  });
  const [vx, vy] = blow([SIZE / 2, SIZE / 2], config.hour);
  const angle = Math.atan2(vy, vx);
  const speed = (Math.hypot(vx, vy) * metres) / 3600;
  const gap = config.gap / Math.sqrt(Math.max(0.3, speed));

  // Upwind of the middle, to leave room for what happens behind it.
  const shift: Vec2 = [-Math.cos(angle) * config.upwind, -Math.sin(angle) * config.upwind];
  const move = (points: Vec2[]) => points.map(([x, y]): Vec2 => [x + shift[0], y + shift[1]]);
  const outline = middled.outline.map(move);
  const streets = middled.streets.map((street) => ({ ...street, points: move(street.points) }));
  const { isCity, blockOf, nearest, blocks } = layCells({ outline, streets });

  const { take } = config;
  const swirls = take === 'wake' ? shed(outline, angle) : [];
  const height = solveStream(raster, angle, {
    ...(take === 'creases'
      ? {
          groundAt: (at) => {
            const cell = cellAt(at);
            if (!isCity[cell]) return AIR;
            const stiff = Math.sqrt(config.bend);
            return { angle: blocks[nearest[cell]].angle, along: stiff, across: 1 / stiff };
          },
        }
      : { isWall: (i) => isCity[i] === 1 }),
    spinAt: (at) =>
      swirls.reduce((sum, { at: [x, y], radius, turn }) => {
        const near = ((at[0] - x) ** 2 + (at[1] - y) ** 2) / radius ** 2;
        return near > 6 ? sum : sum + ((turn * config.spin * 6) / radius) * Math.exp(-near * 2);
      }, 0),
  });
  if (take === 'eddies') {
    const eddies = solveEddies(raster, {
      isWall: (i) => blockOf[i] === 0,
      spinAt: (at) => {
        const block = blocks[blockOf[cellAt(at)]];
        // The way a block leans to the wind is the way the wind turns the air in it.
        const turn = Math.sin(2 * (block.angle - angle)) < 0 ? -1 : 1;
        // Weaker in a large block, so that the lines along every edge are as far apart.
        return (turn * config.spin * 6) / Math.sqrt(block.area);
      },
    });
    eddies.forEach((value, i) => (height[i] += value));
  }

  const lines: Line[] = [];
  for (const side of [1, -1]) {
    let space = gap * config.crowd;
    for (let away = space / 2; away < SIZE; away += space) {
      const ink = { one: inks[0], sides: inks[side > 0 ? 0 : 1], mixed: Random.pick(inks) }[
        config.inks
      ] as string;
      const width = (config.width * Random.pick([1, 0.75, 0.55])) as number;
      contour(height, raster, away * side)
        // The smallest loops, in the middle of an eddy, read as specks.
        .filter((points) => points.length > SPECK)
        .forEach((points) =>
          lines.push({ points: smooth(smooth(points)), width, ink: ink ?? inks[0] }),
        );
      space = Math.min(gap, space * 1.08);
    }
  }
  console.log(code, `${lines.length} lines, ${speed.toFixed(1)} m/s`);
  return { code, ground, lines, speed };
}

function createPanel(compose: () => string) {
  const pane = new Pane({ title: 'toronto-wind-only' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const shown = { wind: '' };
  // Refreshing reports every value that moved as a change, and one composition covers them all.
  let refreshing = false;
  const refresh = () => {
    refreshing = true;
    pane.refresh();
    refreshing = false;
  };
  const onCompose = () => {
    if (refreshing) return;
    shown.wind = compose();
    refresh();
  };
  const jump = (version: Partial<typeof config>) => {
    Object.assign(config, version);
    onCompose();
  };
  const optionsOf = (names: string[]) => Object.fromEntries(names.map((name) => [name, name]));

  pane.addBinding(shown, 'wind', { readonly: true, label: 'drawing' });
  Object.entries(saved).forEach(([title, version]) =>
    pane.addButton({ title }).on('click', () => jump(version)),
  );
  pane
    .addButton({ title: 'new version' })
    .on('click', () => jump({ seed: Random.getRandomSeed(), code: '' }));
  const bind = (key: keyof typeof config, options = {}) =>
    // Laying the lines takes a second or two, so only once a slider is let go.
    pane.addBinding(config, key, options).on('change', ({ last }: { last: boolean }) => {
      if (last) onCompose();
    });
  bind('seed');
  bind('take', { options: optionsOf(['around', 'wake', 'creases', 'eddies']) });
  bind('code', {
    label: 'area',
    options: { 'from the seed': '', ...optionsOf([...codes].sort()) },
  });
  bind('date', { options: optionsOf(dates) });
  bind('hour', { min: 0, max: 24, step: 0.5 });
  bind('gap', { min: 6, max: 60, step: 1 });
  bind('crowd', { min: 0.05, max: 1, step: 0.01 });
  bind('width', { min: 0.4, max: 5, step: 0.1 });
  bind('edge', { min: 60, max: 400, step: 10 });
  bind('upwind', { min: 0, max: 300, step: 10 });
  bind('spin', { min: 0, max: 8, step: 0.1 });
  bind('bend', { min: 1, max: 60, step: 1 });
  bind('inks', { options: optionsOf(['one', 'sides', 'mixed']) });
  bind('colour');
  bind('ground', { options: optionsOf(['light', 'dark']) });

  return {
    pane,
    show: (wind: string) => {
      shown.wind = wind;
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

  const describe = () => `${piece.code}, ${piece.speed.toFixed(1)} m/s`;
  let piece = compose();
  const { pane, show } = createPanel(() => {
    piece = compose();
    props.render();
    return describe();
  });
  show(describe());

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = piece.ground;
    context.fillRect(0, 0, width, height);
    context.save();
    context.beginPath();
    context.rect(FRAME, FRAME, SIZE - FRAME * 2, SIZE - FRAME * 2);
    context.clip();
    context.lineJoin = 'round';
    piece.lines.forEach(({ points, width: lineWidth, ink }) => {
      context.strokeStyle = ink;
      context.lineWidth = lineWidth;
      context.beginPath();
      points.forEach(([x, y]) => context.lineTo(x, y));
      context.stroke();
    });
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
