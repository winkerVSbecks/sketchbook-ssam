import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { wcagContrast } from 'culori';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { bilbao, ellsworthKelly, kaleidoscopic, warm } from '../../colors/found';
import { ON_GROUND, randomInks } from './inks';
import { relax } from './relax';
import { TIP, closeBends, cutRibbon, findEyes, makePattern, makeRides, newSeed, placeWalkers, ribbonOf } from './tracks-system';
import type { Shape } from './relax';
import type { Body, Pattern, Point, Ribbon } from './tracks-system';

/**
 * Moving lines: nalee walkers riding layered truchet tiles of mixed sizes. The tiles stay still.
 * Each corner has layers of arcs, and the arcs spiral, so a walker that follows its lane passes
 * through every layer: out of one spiral's eye, across the tiles and into another.
 * The pattern and the walkers' rules are in the system file.
 *
 * Two looks: `loose` leaves open track between the walkers, `packed` covers everything with them,
 * in colours. The star-shaped holes between the layers stay empty, so the ground shows there.
 *
 * `?look=` loose or packed, `?palette=` and `?ground=` for packed. `?palette=random` draws a palette
 * from the sketchbook's collections, and `?colourSeed=` picks which.
 * `?outlines=false` hides the lane edges in the packed look. `?geometry=true` shows only
 * the edges, with the holes between them in pink.
 * `?seed=` picks the pattern and the walkers, `?style=` solid or sleepers, `?colours=` mono or cusp.
 */

/** For the packed look. `random` is drawn by seed and `cusp` is made from the hue instead. */
const PALETTES = { kelly: ellsworthKelly, random: null, kaleidoscopic, bilbao, warm, cusp: null };
type PaletteName = keyof typeof PALETTES;

const query = new URLSearchParams(window.location.search);
const config = {
  // loose: walkers with open track between them. packed: no gaps, every walker a colour.
  look: query.get('look') ?? 'packed',
  palette: (query.get('palette') ?? 'kelly') as PaletteName,
  colourSeed: Number(query.get('colourSeed') ?? 1),
  ground: (query.get('ground') ?? 'black') as 'black' | 'white',
  longest: Number(query.get('longest') ?? 12),
  seed: Number(query.get('seed') ?? 21),
  size: Number(query.get('size') ?? 4),
  lanes: Number(query.get('lanes') ?? 6),
  maxTile: Number(query.get('maxTile') ?? 2),
  spiral: query.get('spiral') !== 'false',
  fill: Number(query.get('fill') ?? 0.55),
  distance: Number(query.get('distance') ?? 80),
  style: query.get('style') ?? 'solid',
  colours: query.get('colours') ?? 'mono',
  hue: Number(query.get('hue') ?? 30),
  band: Number(query.get('band') ?? 0.74),
  outlines: query.get('outlines') !== 'false',
  line: Number(query.get('line') ?? 3),
  // For checking the pattern: the lanes without the walkers, and the holes marked.
  geometry: query.get('geometry') === 'true',
};

const MARGIN = 72;
const INKS = 4;
const SLEEPER_GAP = 0.9;

type Paints = { ground: string; rail: string; inks: string[] };
const MONO: Paints = { ground: '#000000', rail: '#9a9a9a', inks: Array(INKS).fill('#ffffff') };

const cuspPaints = (hue: number): Paints => {
  Random.setSeed(1); // the ground's lightness is drawn at random; keep it put
  const { bg, tiers } = cuspPalette({ hue, ground: 'dark', angle: 72, count: INKS, jitter: 0, targets: { low: 3 } });
  return { ground: bg.css, rail: tiers.low[0].css, inks: tiers.high.map((swatch) => swatch.css) };
};

const packedPaints = (): Paints => {
  const ground = config.ground === 'white' ? '#ffffff' : '#000000';
  if (config.palette === 'random') {
    return { ground, rail: ground, inks: randomInks(config.colourSeed, ground) };
  }
  const palette = PALETTES[config.palette];
  // A colour that matches the ground would eat into the outline.
  if (palette) {
    const inks = palette.filter((ink) => wcagContrast(ink, ground) > ON_GROUND);
    return { ground, rail: ground, inks };
  }
  Random.setSeed(1);
  const { tiers } = cuspPalette({
    hue: config.hue,
    ground: config.ground === 'white' ? 'light' : 'dark',
    angle: 72,
    count: 3,
    jitter: 0,
    targets: { high: 10, mid: 5, low: 2.2 },
  });
  const inks = [...tiers.high, ...tiers.mid, ...tiers.low].map((swatch) => swatch.css);
  return { ground, rail: ground, inks };
};

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Moving lines' }) as any;
  if (pane.containerElem_) pane.containerElem_.style.zIndex = '1';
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

  // Settling the lanes takes most of a second, so it only happens when the pattern itself changes.
  let drawn: { name: string; pattern: Pattern; shape: Shape } | undefined;
  const draw = () => {
    const { seed, size, lanes, maxTile, spiral } = config;
    const name = JSON.stringify([seed, size, lanes, maxTile, spiral]);
    if (drawn?.name !== name) {
      const pattern = makePattern(config);
      drawn = { name, pattern, shape: relax(pattern) };
    }
    return drawn;
  };

  const build = () => {
    const { pattern, shape } = draw();
    const packed = config.look === 'packed';
    const loose = () => (config.colours === 'mono' ? MONO : cuspPaints(config.hue));
    const paints = packed ? packedPaints() : loose();
    const rides = makeRides(pattern.tracks, { ...config, packed, inks: paints.inks.length });
    // The shapes never change, so they are worked out once: both edges of every lane. Packed lanes
    // leave no room free beside the round ends, and loose ones do.
    const eyes = findEyes(pattern.tracks);
    const edges = closeBends(pattern.tracks.map((track) => ribbonOf(track, shape, 0.5, eyes)), shape);
    const ribbons = new Map(
      edges.map((edge) => [edge.track, packed ? edge : ribbonOf(edge.track, shape, config.band / 2, eyes)])
    );
    const holes = pattern.tiles.map((tile) => shape.holeOf(tile));
    return { pattern, paints, rides, ribbons, holes, edges };
  };
  let { pattern, paints, rides, ribbons, holes, edges } = build();

  pane.addBinding(config, 'look', { options: { loose: 'loose', packed: 'packed' } });
  pane.addBinding(config, 'seed', { min: 1, max: 999, step: 1 });
  pane.addButton({ title: 'New random seed' }).on('click', () => set({ seed: newSeed(config) }));
  pane.addBinding(config, 'size', { min: 2, max: 6, step: 1 });
  pane.addBinding(config, 'lanes', { options: { 4: 4, 6: 6, 8: 8 } });
  pane.addBinding(config, 'maxTile', { min: 1, max: 3, step: 1, label: 'largest tile' });
  pane.addBinding(config, 'spiral');
  pane.addBinding(config, 'geometry', { label: 'lanes only' });
  pane.addBinding(config, 'distance', { min: 20, max: 160, step: 10, label: 'speed' });

  const looseFolder = pane.addFolder({ title: 'Loose' });
  looseFolder.addBinding(config, 'style', { options: { solid: 'solid', sleepers: 'sleepers' } });
  looseFolder.addBinding(config, 'fill', { min: 0, max: 1, step: 0.05 });
  looseFolder.addBinding(config, 'band', { min: 0.3, max: 1, step: 0.02, label: 'lane width' });
  looseFolder.addBinding(config, 'colours', { options: { mono: 'mono', 'cusp hanger': 'cusp' } });

  const packedFolder = pane.addFolder({ title: 'Packed' });
  packedFolder.addBinding(config, 'palette', {
    options: {
      'Ellsworth Kelly': 'kelly',
      random: 'random',
      kaleidoscopic: 'kaleidoscopic',
      bilbao: 'bilbao',
      warm: 'warm',
      'cusp hanger': 'cusp',
    },
  });
  const colourSeed = packedFolder.addBinding(config, 'colourSeed', { min: 1, max: 999, step: 1, label: 'colour seed' });
  packedFolder.addButton({ title: 'New random colours' }).on('click', () => {
    const now = String(packedPaints().inks);
    let next = config.colourSeed;
    // Several seeds draw the same palette.
    do next = 1 + Math.floor(Math.random() * 999);
    while (String(randomInks(next, packedPaints().ground)) === now);
    set({ palette: 'random', colourSeed: next });
  });
  packedFolder.addBinding(config, 'outlines');
  packedFolder.addBinding(config, 'line', { min: 1, max: 10, step: 0.5, label: 'outline width' });
  packedFolder.addBinding(config, 'longest', { min: 6, max: 40, step: 1, label: 'longest walker' });
  packedFolder.addBinding(config, 'ground', { options: { black: 'black', white: 'white' } });

  const hue = pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1, label: 'cusp hue' });
  const showControls = () => {
    const packed = config.look === 'packed';
    looseFolder.hidden = packed;
    packedFolder.hidden = !packed;
    colourSeed.hidden = config.palette !== 'random';
    hue.hidden = packed ? config.palette !== 'cusp' : config.colours !== 'cusp';
  };
  showControls();
  const update = () => {
    ({ pattern, paints, rides, ribbons, holes, edges } = build());
    showControls();
  };
  let setting = false;
  pane.on('change', () => !setting && update());
  /** For the buttons: changes settings, shows them in the panel, and builds once. */
  const set = (changes: Partial<typeof config>) => {
    Object.assign(config, changes);
    setting = true;
    pane.refresh();
    setting = false;
    update();
  };

  const trace = (points: Point[], close = false) => {
    context.beginPath();
    points.forEach((point) => context.lineTo(...point));
    if (close) context.closePath();
  };

  /** One unbroken line round a stretch of lane, or round all of it. */
  const traceLane = (ribbon: Ribbon, from: number, to: number) => {
    const { left, right } = cutRibbon(ribbon, from, to);
    trace([...left, ...right.reverse()], true);
  };

  /** The outlines of lanes: both edges and the round ends, but not where a lane joins an eye. */
  const strokeLanes = (list: Iterable<Ribbon>) => {
    context.lineJoin = context.lineCap = 'round';
    for (const { left, right, joined, track } of list) {
      [left, right].forEach((side) => {
        context.beginPath();
        let down = false;
        side.forEach((point, i) => {
          const hidden = joined[i] === (side === left ? 1 : -1);
          if (!hidden) down ? context.lineTo(...point) : context.moveTo(...point);
          down = !hidden;
        });
        if (track.closed && down) context.closePath();
        context.stroke();
      });
    }
    context.lineCap = 'butt';
  };

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = config.geometry ? '#ffffff' : paints.ground;
    context.fillRect(0, 0, width, height);

    const [x0, y0, x1, y1] = pattern.bounds;
    // A whole number of pixels per lane, so that tiles meet without a seam.
    const scale = Math.floor(
      Math.min((width - MARGIN * 2) / (x1 - x0), (height - MARGIN * 2) / (y1 - y0))
    );
    const rail = 1.5 / scale;
    const { style } = config;

    context.save();
    context.translate(
      Math.round((width - (x0 + x1) * scale) / 2),
      Math.round((height - (y0 + y1) * scale) / 2)
    );
    context.scale(scale, scale);
    context.lineCap = 'butt';

    if (config.geometry) {
      context.strokeStyle = '#000000';
      context.lineWidth = 2 / scale;
      strokeLanes(edges);
      context.strokeStyle = '#ff2fb3';
      context.fillStyle = '#ffc4ea';
      context.lineWidth = 4 / scale;
      holes.forEach((outline) => {
        trace(outline, true);
        context.fill();
        context.stroke();
      });
      context.restore();
      return;
    }

    if (config.look === 'packed') {
      // A hair of overlap, so no ground shows through where two edges meet.
      const lap = 0.05;
      context.lineJoin = 'round';
      const paint = ({ track, from, to, walker }: Body) => {
        context.strokeStyle = context.fillStyle = paints.inks[walker.ink];
        context.lineWidth = lap;
        traceLane(ribbons.get(track)!, from, to);
        context.fill();
        context.stroke();
      };
      const bodies = placeWalkers(rides, playhead);
      bodies.forEach(paint);
      // The round ends again, on top of the turns that reach in beside them.
      bodies.forEach((body) => {
        const { closed, length } = body.track;
        if (closed) return;
        for (const [a, b] of [[0, TIP * 1.2], [length - TIP * 1.2, length]]) {
          const [from, to] = [Math.max(a, body.from), Math.min(b, body.to)];
          if (to - from > 1e-3) paint({ ...body, from, to });
        }
      });
      if (config.outlines) {
        context.strokeStyle = '#000000';
        context.lineWidth = config.line / scale;
        strokeLanes(edges);
      }
      context.restore();
      return;
    }

    context.strokeStyle = paints.rail;
    context.lineWidth = rail;
    strokeLanes(ribbons.values());

    placeWalkers(rides, playhead).forEach(({ track, from, to, walker, ahead }) => {
      const ribbon = ribbons.get(track)!;
      context.strokeStyle = context.fillStyle = paints.inks[walker.ink];
      if (style === 'solid') {
        context.lineWidth = rail;
        traceLane(ribbon, from, to);
        context.fill();
        context.stroke();
        return;
      }
      // Sleepers are counted back from the head and ride with it.
      context.lineWidth = rail * 3;
      for (let back = 0; back < to - from - 0.02; back += SLEEPER_GAP) {
        const at = ahead ? to - back - 0.02 : from + back;
        const { left, right } = cutRibbon(ribbon, at, at + 0.01);
        trace([left[0], right[0]]);
        context.stroke();
      }
    });
    context.restore();
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: Math.max(2, Math.ceil(window.devicePixelRatio)),
  attributes: { colorSpace: 'display-p3' },
  animate: true,
  duration: 20_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
