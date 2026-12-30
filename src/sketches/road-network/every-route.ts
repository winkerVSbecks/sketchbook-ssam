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
import { cut, distinct, layLanes, sortAcross } from './bundle';
import type { Lanes } from './bundle';
import { createNetwork, distancesFrom, findRoutes } from './routes';
import type { Network, Route } from './routes';

// Two spots in one Toronto postal area, and the routes between them. A route may be longer than
// the shortest one by the detour, and visits no crossing twice. For every street that such a
// route can use, the shortest route along it is drawn as one line. Lines on the same street lie
// side by side, so a street is as wide as the number of routes on it, and streets that no route
// uses are never drawn.
//
// A square at each spot is as wide as all the lanes that end there, so that none is left open.
//
// The streets are those of city-map/toronto-postal-code: © OpenStreetMap contributors (ODbL), via
// Overture Maps. They come without bridges or one-way signs, so a route may turn where two streets
// only pass over each other.

export const config = {
  /** Picks the area and the two spots. 0 opens on a new one, and so does a `colorSeed` of 0. */
  seed: 25,
  /** A postal area such as 'M4L'. Empty leaves it to the seed. */
  code: '',
  /** The two spots, as numbers of crossings in the area. -1 leaves them to the seed. */
  from: -1,
  to: -1,
  /** How much longer than the shortest route a route may be. */
  detour: 0.06,
  /** Whether routes may use the lanes behind houses. */
  alleys: false,

  /** `kept`: a route stays in its lane all the way. `packed`: lanes close up on every street. */
  lanes: 'kept' as Lanes,
  /** Width of all routes together, as a share of the page, and the most that one may take. */
  width: 0.2,
  widest: 12,
  /** Share of a lane that is line. */
  line: 0.72,
  /** `length`: the shortest routes share a colour. `across`: neighbours do. */
  color: 'length' as 'length' | 'across',
  colorSeed: 65,
  /** The squares at the two spots, which every line runs into. */
  squares: 'solid' as 'solid' | 'outline',
  margin: 0.07,

  /** Draws the routes from the shortest to the longest, then takes them away. */
  play: true,
};

const SIZE = 1080;
/** Metres within which street ends count as meeting. */
const REACH = 8;
/** Pairs of spots with fewer routes than this are passed over, if there is time to find better. */
const ENOUGH = 18;
const TRIES = 8;
/** The detour that pairs are judged by, so that changing the setting leaves the spots alone. */
const JUDGED_BY = 0.06;
/** Share of the loop spent drawing the routes, holding them and taking them away. */
const [GROW, HOLD] = [0.62, 0.2];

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

type Square = { middle: Vec2; half: number };

const extent = (points: Vec2[]) => {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return { middle: [(left + right) / 2, (top + bottom) / 2], size: Math.max(right - left, bottom - top) };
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
  const pitch = Math.min(config.widest, (SIZE * config.width) / routes.length);
  const first = Math.max(inner - pitch * routes.length, inner / 2) / streets.size;
  const lines = layLanes(
    network,
    routes,
    ([x, y]) => [(x - streets.middle[0]) * first, (y - streets.middle[1]) * first],
    pitch,
    config.lanes,
  );

  // A square covers every lane that ends at its spot, however the streets there are turned.
  const squareAt = (spot: number, streetOf: (r: Route) => number) => {
    const counts = new Map<number, number>();
    routes.forEach((r) => counts.set(streetOf(r), (counts.get(streetOf(r)) ?? 0) + 1));
    const across = config.lanes === 'kept' ? routes.length : Math.max(...counts.values());
    const [x, y] = network.nodes[spot];
    const middle: Vec2 = [(x - streets.middle[0]) * first, (y - streets.middle[1]) * first];
    return { middle, half: (Math.max(across, 3) * pitch) / 2 };
  };
  const squares = [squareAt(from, (r) => r.edges[0]), squareAt(to, (r) => r.edges[r.edges.length - 1])];
  // A lane on the inside of a bend beside the spot can start a little way off, so it is led in.
  const leadIn = (end: Vec2, { middle, half }: Square): Vec2[] => {
    const inside = end.map((v, i) => clamp(v, middle[i] - half, middle[i] + half)) as Vec2;
    return Math.hypot(inside[0] - end[0], inside[1] - end[1]) > 0.01 ? [inside] : [];
  };
  const joined = lines.map((line) => [
    ...leadIn(line[0], squares[0]),
    ...line,
    ...leadIn(line[line.length - 1], squares[1]),
  ]);

  const corners = squares.flatMap(({ middle: [x, y], half }): Vec2[] => [
    [x - half, y - half],
    [x + half, y + half],
  ]);
  const all = extent([...joined.flat(), ...corners]);
  const scale = inner / all.size;
  const fit = ([x, y]: Vec2): Vec2 => [
    SIZE / 2 + (x - all.middle[0]) * scale,
    SIZE / 2 + (y - all.middle[1]) * scale,
  ];
  /** Where on the page a crossing is, before its routes move into their lanes. */
  const place = (n: number) => {
    const [x, y] = network.nodes[n];
    return fit([(x - streets.middle[0]) * first, (y - streets.middle[1]) * first]);
  };

  const { bg, inks } = pickColors();
  const rank = routes.map((_, i) => i).sort((a, b) => routes[a].length - routes[b].length);
  const drawn = rank.map((lane, order) => {
    const at = config.color === 'length' ? order : lane;
    return { points: joined[lane].map(fit), ink: inks[Math.floor((at / routes.length) * inks.length)] };
  });
  const lengths = routes.map((r: Route) => r.length);
  console.log(
    `${code}, seed ${config.seed}, crossings ${from} to ${to}, colour seed ${config.colorSeed}: ` +
      `${routes.length} routes, the longest ${((Math.max(...lengths) / Math.min(...lengths) - 1) * 100).toFixed(1)}% longer`,
  );
  return {
    code,
    network,
    from,
    to,
    place,
    bg,
    drawn,
    squares: squares.map(({ middle, half }): Square => ({ middle: fit(middle), half: half * scale })),
    squareInk: [...inks].sort((a, b) => wcagContrast(b, bg) - wcagContrast(a, bg))[0],
    pitch: pitch * scale,
  };
}

type Piece = ReturnType<typeof compose>;

/** Every setting. `onCompose` ones work the routes out again. */
function createPanel(onCompose: () => Piece) {
  const pane = new Pane({ title: 'every-route' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const shown = { drawing: '', routes: 0 };

  // Refreshing reports every value that moved as a change, which must not start another round.
  let refreshing = false;
  const show = (piece: Piece) => {
    shown.drawing = `${piece.code}: ${piece.from} to ${piece.to}`;
    shown.routes = piece.drawn.length;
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
  spots.addBinding(shown, 'routes', { readonly: true, format: (n: number) => n.toFixed(0) });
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
  routes.addBinding(config, 'detour', { min: 0, max: 0.5, step: 0.005 }).on('change', onChange);
  // Alleys add crossings, so the numbers of the spots no longer hold.
  routes.addBinding(config, 'alleys').on('change', onArea);
  routes.addBinding(config, 'play');

  const lines = pane.addFolder({ title: 'lines' });
  lines
    .addBinding(config, 'lanes', { options: { kept: 'kept', packed: 'packed' } })
    .on('change', onChange);
  lines.addBinding(config, 'width', { min: 0.02, max: 0.5, step: 0.01 }).on('change', onChange);
  lines.addBinding(config, 'widest', { min: 2, max: 40, step: 1 }).on('change', onChange);
  lines.addBinding(config, 'line', { min: 0.1, max: 1, step: 0.01 });
  lines.addBinding(config, 'margin', { min: 0, max: 0.3, step: 0.01 }).on('change', onChange);
  lines.addBinding(config, 'squares', { options: { solid: 'solid', outline: 'outline' } });
  lines
    .addBinding(config, 'color', {
      label: 'color by',
      options: { length: 'length', 'place in the bundle': 'across' },
    })
    .on('change', onChange);
  lines.addBinding(config, 'colorSeed', { step: 1, label: 'palette' }).on('change', onChange);
  lines.addButton({ title: 'new palette' }).on('click', () => {
    config.colorSeed = anySeed();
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
    const { bg, drawn, pitch, squares, squareInk } = piece;
    context.fillStyle = bg;
    context.fillRect(0, 0, width, height);
    context.lineCap = 'butt';
    context.lineJoin = 'miter';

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
        const [on, off] = [stagger(0, GROW, order, 0.35), stagger(GROW + HOLD, 1, order, 0.6)];
        if (!on || off >= 1) continue;
        line = off ? cut([...points].reverse(), 1 - off) : cut(points, on);
      }
      context.beginPath();
      line.forEach(([x, y]) => context.lineTo(x, y));
      // A gap on both sides first, then the line.
      context.strokeStyle = bg;
      context.lineWidth = pitch * (2 - config.line);
      context.stroke();
      context.strokeStyle = ink;
      context.lineWidth = pitch * config.line;
      context.stroke();
    }

    squares.forEach(({ middle: [x, y], half }) => {
      // The same gap as around a line, so that nothing touches a square it only passes.
      const gap = pitch * (1 - config.line);
      context.fillStyle = bg;
      context.fillRect(x - half - gap, y - half - gap, (half + gap) * 2, (half + gap) * 2);
      context.fillStyle = squareInk;
      context.fillRect(x - half, y - half, half * 2, half * 2);
      if (config.squares === 'solid') return;
      const inner = half - pitch * config.line;
      context.fillStyle = bg;
      context.fillRect(x - inner, y - inner, inner * 2, inner * 2);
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
