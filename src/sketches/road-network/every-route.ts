import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { clamp, mapRange } from 'canvas-sketch-util/math';
import eases from 'eases';
import { wcagContrast, wcagLuminance } from 'culori';
import { Pane } from 'tweakpane';
import { logColors, randomPalette } from '../../colors';
import type { Vec2 } from '../city-map/packing';
import { busyCodes, codes, layArea } from '../city-map/postal';
import { cut, distinct, layLanes, ribbon, sortAcross } from './bundle';
import type { LanePoint, Lanes } from './bundle';
import { layOnGrid } from './grid';
import { createNetwork, distancesFrom, findRoutes } from './routes';
import type { Network, Route } from './routes';

// Two spots in one Toronto postal area, and the routes between them. A route may be longer than
// the shortest one by the detour, and visits no crossing twice. For every street that such a
// route can use, the shortest route along it is drawn as one line. Lines on the same street lie
// side by side, so a street is as wide as the number of routes on it, and streets that no route
// uses are never drawn.
//
// The routes are redrawn on a coarse grid, from straight runs and arcs only (grid.ts), or follow the
// streets with every bend evened out (bundle.ts). Near a spot the lines narrow until together they
// are as wide as the small square that marks it, and stop just short of it.
//
// The streets are those of city-map/toronto-postal-code: © OpenStreetMap contributors (ODbL), via
// Overture Maps. They come without bridges or one-way signs, so a route may turn where two streets
// only pass over each other.

export const config = {
  /** Picks the area and the two spots. 0 opens on a new one, and so does a `colorSeed` of 0. */
  seed: 21,
  /** A postal area such as 'M4L'. Empty leaves it to the seed. */
  code: '',
  /** The two spots, as numbers of crossings in the area. -1 leaves them to the seed. */
  from: -1,
  to: -1,
  /** How much longer than the shortest route a route may be. */
  detour: 0.06,
  /** Whether routes may use the lanes behind houses. */
  alleys: false,

  /** `grid`: straight runs along a grid, joined by arcs. `smooth`: the streets, evened out. */
  path: 'grid' as 'grid' | 'smooth',
  /** Size of the squares at the two spots, and the gap between them and the lines. */
  square: 0.03,
  padding: 0.014,
  /** Radius of the corners of the squares, as a share of their size. 0.5 makes them circles. */
  corner: 0.3,
  /** Width of all lines together where they end. */
  neck: 0.03,
  /** The most that one route may take of the page, and the share of that which is line. */
  widest: 30,
  line: 0.82,
  margin: 0.06,

  // For `grid`.
  /** Squares along the longer side of the drawing. There are more if it takes that to get `fewest`
   * lines, because on a coarse grid some routes become the same. */
  cells: 4,
  fewest: 6,
  /** The share of a square that all lines together fill. */
  bundle: 0.94,
  /** Draw routes that end up on the same grid lines all the way as one line. */
  merge: true,

  // For `smooth`.
  /** `kept`: a route stays in its lane all the way. `packed`: lanes close up on every street. */
  lanes: 'kept' as Lanes,
  /** Width of all routes together, as a share of the page. */
  width: 0.2,
  /** Length of street over which bends are evened out, as a share of the page. */
  smooth: 0.03,
  /** How far from a spot the lines begin to narrow into its square. */
  taper: 0.16,

  /** `length`: the shortest routes share a colour. `across`: neighbours do. */
  color: 'length' as 'length' | 'across',
  colorSeed: 61,

  /** Draws the routes from the shortest to the longest, then takes them away. */
  play: true,
  /** Shares of the loop spent drawing the routes and holding them. The rest takes them away. */
  drawing: 0.62,
  holding: 0.2,
};
/** What the reset button goes back to. */
const defaults = { ...config };

const SIZE = 1080;
/** Metres within which street ends count as meeting. */
const REACH = 8;
/** Pairs of spots with fewer routes than this are passed over, if there is time to find better. */
const ENOUGH = 18;
const TRIES = 8;
/** How many squares may be added to the grid to get enough lines. */
const FINER = 5;
/** The detour that pairs are judged by, so that changing the setting leaves the spots alone. */
const JUDGED_BY = 0.06;

/** Not from `Random`, which is seeded and would offer the same one every time. */
const anySeed = () => 1 + Math.floor(Math.random() * 9999);

const networks = new Map<string, Network>();
function networkOf(code: string): Network {
  const key = `${code} ${config.alleys}`;
  if (!networks.has(key)) {
    const { streets, metres } = layArea(code, SIZE, 0);
    const lines = streets.filter(({ rank }) => rank < 2 || config.alleys);
    networks.set(key, createNetwork(lines.map(({ points }) => points), REACH / metres));
  }
  return networks.get(key)!;
}

function routesBetween(network: Network, from: number, to: number, detour: number) {
  const shortest = distancesFrom(network, from)[to];
  return distinct(findRoutes(network, from, to, shortest * (1 + detour)));
}

/** Two crossings far from each other, with a fair number of routes between them. */
function pickSpots(network: Network): [number, number] {
  const crossings = network.nodes.map((_, i) => i).filter((i) => network.at[i].length > 2);
  let best: [number, number] = [0, 0];
  let most = 0;
  for (let i = 0; i < TRIES && most < ENOUGH; i++) {
    const from = Random.pick(crossings);
    const far = distancesFrom(network, from);
    const limit = Math.max(...crossings.map((n) => far[n])) * 0.7;
    const to = Random.pick(crossings.filter((n) => far[n] >= limit));
    const count = routesBetween(network, from, to, JUDGED_BY).length;
    if (count > most) [best, most] = [[from, to], count];
  }
  return best;
}

/** The paper is one end of the palette's range from dark to light. */
function pickColors() {
  Random.setSeed(config.colorSeed);
  let bg = '';
  let inks: string[] = [];
  // Lines in a colour close to the paper would read as gaps, and with fewer than three colours the
  // groups are hard to tell apart.
  for (let i = 0; i < 40 && inks.length < 3; i++) {
    const ramp = [...randomPalette()].sort((a, b) => wcagLuminance(a) - wcagLuminance(b));
    if (Random.chance(0.5)) ramp.reverse();
    bg = ramp[0];
    inks = ramp.filter((ink) => wcagContrast(ink, bg) > 1.8);
  }
  inks = Random.shuffle(inks);
  logColors([bg, ...inks]);
  return { bg, inks };
}

const extent = (points: Vec2[]) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return {
    left,
    top,
    middle: [(left + right) / 2, (top + bottom) / 2], 
    size: Math.max(right - left, bottom - top),
  };
};

/** Everything the settings decide. */
function compose() {
  Random.setSeed(config.seed);
  const picked: string = Random.pick(busyCodes);
  const code = config.code || picked;
  const network = networkOf(code);
  const valid = (n: number) => n >= 0 && n < network.nodes.length;
  const chosen = valid(config.from) && valid(config.to) && config.from !== config.to;
  const [from, to] = chosen ? [config.from, config.to] : pickSpots(network);
  const routes = sortAcross(network, routesBetween(network, from, to, config.detour));

  // The streets fill the page first, then the lines are laid, then all of it is fitted once more,
  // because outer lanes stick out.
  const inner = SIZE * (1 - config.margin * 2);
  const streets = extent(routes.flatMap((r) => r.edges.flatMap((e) => network.edges[e].points)));
  const block = (config.square + config.padding * 2) * SIZE;
  type Laid = { lines: LanePoint[][]; spots: Vec2[] };
  const extentOf = ({ lines, spots }: Laid) =>
    extent([...spots, ...lines.flat().map(([x, y]): Vec2 => [x, y])]);
  // The squares stick out past the ends of the lines by half their size.
  const scaleOf = (laid: Laid) => (inner - block) / extentOf(laid).size;
  const layGrid = () => {
    // Spots that would share a crossing of the grid need a finer one.
    const [a, b] = [network.nodes[from], network.nodes[to]];
    const apart = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) / streets.size;
    const cells = Math.max(config.cells, Math.ceil(1.01 / apart));
    const layWith = (count: number, scale: number) => {
      const first = count / streets.size;
      const cell = inner / (count + 1);
      const { lines, routes: sorted, pitch, spots } = layOnGrid(
        network,
        routes,
        ([x, y]) => [(x - streets.left) * first, (y - streets.top) * first],
        {
          cell,
          bundle: config.bundle,
          widest: config.widest,
          block: block / scale,
          neck: (config.neck * SIZE) / scale,
          merge: config.merge,
        },
      );
      const origin = [streets.left, streets.top];
      return { lines, sorted, pitch, spots, first: first * cell, origin };
    };
    let count = cells;
    let best = layWith(count, 1);
    for (let more = 1; more <= FINER && best.lines.length < config.fewest; more++) {
      const next = layWith(cells + more, 1);
      if (next.lines.length > best.lines.length) [best, count] = [next, cells + more];
    }
    // The squares have a fixed size on the page, so they have to allow for how the rest is fitted.
    return layWith(count, scaleOf(best));
  };
  const laySmooth = () => {
    const pitch = Math.min(config.widest, (SIZE * config.width) / routes.length);
    const first = Math.max(inner - pitch * routes.length, inner / 2) / streets.size;
    const origin = streets.middle;
    const lines = layLanes(
      network,
      routes,
      ([x, y]) => [(x - origin[0]) * first, (y - origin[1]) * first],
      {
        pitch,
        lanes: config.lanes,
        smooth: config.smooth * SIZE,
        taper: config.taper * SIZE,
        neck: config.neck * SIZE,
      },
    );
    const spots = [lines[0][0], lines[0][lines[0].length - 1]].map(([x, y]): Vec2 => [x, y]);
    return { lines, sorted: routes, pitch, spots, first, origin };
  };
  const { lines, sorted, pitch, spots, first, origin } = config.path === 'grid' ? layGrid() : laySmooth();
  const all = extentOf({ lines, spots });
  const scale = scaleOf({ lines, spots });
  const fit = ([x, y]: Vec2): Vec2 => [
    SIZE / 2 + (x - all.middle[0]) * scale,
    SIZE / 2 + (y - all.middle[1]) * scale,
  ];
  /** Where on the page a crossing is, before its routes move onto the grid or into their lanes. */
  const place = (n: number) => {
    const [x, y] = network.nodes[n];
    return fit([(x - origin[0]) * first, (y - origin[1]) * first]);
  };

  const { bg, inks } = pickColors();
  const rank = sorted.map((_, i) => i).sort((a, b) => sorted[a].length - sorted[b].length);
  const drawn = rank.map((lane, order) => {
    const at = config.color === 'length' ? order : lane;
    return {
      points: lines[lane].map(([x, y, share]): LanePoint => [...fit([x, y]), share]),
      ink: inks[Math.floor((at / sorted.length) * inks.length)],
    };
  });
  const lengths = routes.map((r: Route) => r.length);
  console.log(
    `${code}, seed ${config.seed}, crossings ${from} to ${to}, colour seed ${config.colorSeed}: ` +
      `${routes.length} routes on ${lines.length} lines, the longest ${((Math.max(...lengths) / Math.min(...lengths) - 1) * 100).toFixed(1)}% longer`,
  );
  return {
    code,
    network,
    from,
    to,
    place,
    spots: spots.map(fit),
    bg,
    drawn,
    squareInk: [...inks].sort((a, b) => wcagContrast(b, bg) - wcagContrast(a, bg))[0],
    pitch: pitch * scale,
  };
}

type Piece = ReturnType<typeof compose>;

/** Every setting. `onCompose` ones work the routes out again. */
function createPanel(onCompose: () => Piece) {
  const pane = new Pane({ title: 'every-route' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const shown = { drawing: '', lines: 0 };

  // Refreshing reports every value that moved as a change, which must not start another round.
  let refreshing = false;
  const show = (piece: Piece) => {
    shown.drawing = `${piece.code}: ${piece.from} to ${piece.to}`;
    shown.lines = piece.drawn.length;
    // Only the settings of the path in use.
    grid.hidden = config.path !== 'grid';
    smooth.hidden = config.path !== 'smooth';
    refreshing = true;
    pane.refresh();
    refreshing = false;
  };
  const onChange = () => {
    if (!refreshing) show(onCompose());
  };
  const forgetSpots = () => Object.assign(config, { from: -1, to: -1 });
  const onArea = () => {
    if (!refreshing) forgetSpots();
    onChange();
  };

  const spots = pane.addFolder({ title: 'spots: click to move one' });
  spots.addBinding(shown, 'drawing', { readonly: true });
  spots.addBinding(shown, 'lines', { readonly: true, format: (n: number) => n.toFixed(0) });
  spots.addBinding(config, 'seed', { step: 1 }).on('change', onArea);
  spots
    .addBinding(config, 'code', {
      label: 'area',
      options: { 'from the seed': '', ...Object.fromEntries([...codes].sort().map((c) => [c, c])) },
    })
    .on('change', onArea);
  spots.addButton({ title: 'new spots, same area' }).on('click', () => {
    config.code ||= shown.drawing.slice(0, 3);
    config.seed = anySeed();
    forgetSpots();
    onChange();
  });
  spots.addButton({ title: 'new area' }).on('click', () => {
    config.code = '';
    config.seed = anySeed();
    forgetSpots();
    onChange();
  });

  const routes = pane.addFolder({ title: 'routes' });
  routes
    .addBinding(config, 'detour', { label: 'longest detour', min: 0, max: 0.5, step: 0.005 })
    .on('change', onChange);
  // Alleys add crossings, so the numbers of the spots no longer hold.
  routes.addBinding(config, 'alleys').on('change', onArea);
  routes
    .addBinding(config, 'path', { options: { grid: 'grid', smooth: 'smooth' } })
    .on('change', onChange);

  const slider = (folder: any, key: string, label: string, min: number, max: number, step: number) =>
    folder.addBinding(config, key, { label, min, max, step }).on('change', onChange);

  const grid = pane.addFolder({ title: 'grid' });
  slider(grid, 'cells', 'cells across', 2, 30, 1);
  slider(grid, 'fewest', 'fewest lines', 1, 30, 1);
  slider(grid, 'bundle', 'street width', 0.1, 0.95, 0.01);
  grid.addBinding(config, 'merge', { label: 'merge same' }).on('change', onChange);

  const smooth = pane.addFolder({ title: 'smooth' });
  smooth
    .addBinding(config, 'lanes', { options: { kept: 'kept', packed: 'packed' } })
    .on('change', onChange);
  slider(smooth, 'width', 'street width', 0.02, 0.5, 0.01);
  slider(smooth, 'smooth', 'smoothing', 0, 0.1, 0.002);
  slider(smooth, 'taper', 'taper length', 0, 0.5, 0.01);

  const lines = pane.addFolder({ title: 'lines' });
  slider(lines, 'widest', 'widest line', 2, 60, 1);
  lines.addBinding(config, 'line', { label: 'line to gap', min: 0.1, max: 1, step: 0.01 });
  slider(lines, 'margin', 'page margin', 0, 0.3, 0.01);

  const squares = pane.addFolder({ title: 'squares' });
  slider(squares, 'square', 'size', 0.01, 0.2, 0.005);
  squares.addBinding(config, 'corner', { label: 'corner radius', min: 0, max: 0.5, step: 0.01 });
  slider(squares, 'padding', 'padding', 0, 0.1, 0.002);
  slider(squares, 'neck', 'width of lines', 0.01, 0.2, 0.002);

  const color = pane.addFolder({ title: 'color' });
  color
    .addBinding(config, 'color', {
      label: 'color by',
      options: { length: 'length', 'place in the bundle': 'across' },
    })
    .on('change', onChange);
  color.addBinding(config, 'colorSeed', { step: 1, label: 'palette' }).on('change', onChange);
  color.addButton({ title: 'new palette' }).on('click', () => {
    config.colorSeed = anySeed();
    onChange();
  });

  const loop = pane.addFolder({ title: 'loop' });
  loop.addBinding(config, 'play');
  loop.addBinding(config, 'drawing', { label: 'time drawing', min: 0.1, max: 0.7, step: 0.01 });
  loop.addBinding(config, 'holding', { label: 'time holding', min: 0, max: 0.25, step: 0.01 });

  pane.addButton({ title: 'reset everything' }).on('click', () => {
    Object.assign(config, defaults);
    onChange();
  });

  return { pane, show };
}

export const sketch = ({ wrap, context, canvas, ...props }: SketchProps) => {
  config.seed ||= anySeed();
  config.colorSeed ||= anySeed();
  let piece = compose();
  const { pane, show } = createPanel(() => (piece = compose()));
  show(piece);

  const onClick = ({ clientX, clientY }: MouseEvent) => {
    const box = canvas.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * SIZE;
    const y = ((clientY - box.top) / box.height) * SIZE;
    const far = (n: number) => {
      const [px, py] = piece.place(n);
      return Math.hypot(px - x, py - y);
    };
    const nearest = piece.network.nodes.reduce((best, _, n) => (far(n) < far(best) ? n : best), 0);
    const { from, to } = piece;
    const next = far(from) < far(to) ? { from: nearest, to } : { from, to: nearest };
    if (next.from === next.to) return;
    // The numbers only mean something in this area.
    Object.assign(config, next, { code: piece.code });
    show((piece = compose()));
  };
  canvas.addEventListener('click', onClick);

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      canvas.removeEventListener('click', onClick);
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    const { bg, drawn, pitch, squareInk, spots } = piece;
    const { drawing, holding } = config;
    context.fillStyle = bg;
    context.fillRect(0, 0, width, height);

    // Each route sets off a little after the one before it, and takes as long.
    const stagger = (from: number, to: number, order: number, each: number) => {
      const start = from + (to - from) * (1 - each) * (order / Math.max(1, drawn.length - 1));
      const t = mapRange(playhead, start, start + (to - from) * each, 0, 1);
      return eases.sineInOut(clamp(t, 0, 1));
    };
    // The longest go down first, so that the short ones are never covered.
    for (let order = drawn.length - 1; order >= 0; order--) {
      const { points, ink } = drawn[order];
      let line = points;
      if (config.play) {
        const [on, off] = [stagger(0, drawing, order, 0.35), stagger(drawing + holding, 1, order, 0.6)];
        if (!on || off >= 1) continue;
        line = off ? cut([...points].reverse(), 1 - off) : cut(points, on);
      }
      // A gap on both sides first, then the line.
      const fill = (color: string, share: number) => {
        context.fillStyle = color;
        context.beginPath();
        ribbon(line, pitch * share).forEach(([x, y]) => context.lineTo(x, y));
        context.fill();
      };
      fill(bg, 2 - config.line);
      fill(ink, config.line);
    }

    const size = config.square * SIZE;
    const block = size + config.padding * SIZE * 2;
    spots.forEach(([x, y]) => {
      // On the grid the lines end short of the square by themselves.
      context.fillStyle = bg;
      if (config.path === 'smooth') context.fillRect(x - block / 2, y - block / 2, block, block);
      context.fillStyle = squareInk;
      context.beginPath();
      context.roundRect(x - size / 2, y - size / 2, size, size, size * config.corner);
      context.fill();
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIZE, SIZE],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 16_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
