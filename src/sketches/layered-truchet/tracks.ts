import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { wcagContrast } from 'culori';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { bilbao, ellsworthKelly, kaleidoscopic, warm } from '../../colors/found';
import { relax } from './relax';
import { CAP, cutRibbon, makePattern, makeRides, placeWalkers, ribbonOf } from './tracks-system';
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
 * `?look=` loose or packed, `?palette=` and `?ground=` for packed.
 * `?outlines=false` hides the lane edges in the packed look. `?geometry=true` shows only
 * the edges, with the holes between them in pink.
 * `?seed=` picks the pattern and the walkers, `?style=` solid or sleepers, `?colours=` mono or cusp.
 */

/** For the packed look. `cusp` is made from the hue instead. */
const PALETTES = { kelly: ellsworthKelly, kaleidoscopic, bilbao, warm, cusp: null };
type PaletteName = keyof typeof PALETTES;

const query = new URLSearchParams(window.location.search);
const config = {
  // loose: walkers with open track between them. packed: no gaps, every walker a colour.
  look: query.get('look') ?? 'packed',
  palette: (query.get('palette') ?? 'kelly') as PaletteName,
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
/** How much of a lane is drawn again with its round end, to hide the line the end grows out of. */
const END = 0.6;

type Paints = { ground: string; rail: string; inks: string[] };
const MONO: Paints = { ground: '#000000', rail: '#9a9a9a', inks: Array(INKS).fill('#ffffff') };

const cuspPaints = (hue: number): Paints => {
  Random.setSeed(1); // the ground's lightness is drawn at random; keep it put
  const { bg, tiers } = cuspPalette({ hue, ground: 'dark', angle: 72, count: INKS, jitter: 0, targets: { low: 3 } });
  return { ground: bg.css, rail: tiers.low[0].css, inks: tiers.high.map((swatch) => swatch.css) };
};

const packedPaints = (): Paints => {
  const ground = config.ground === 'white' ? '#ffffff' : '#000000';
  const palette = PALETTES[config.palette];
  // A colour that matches the ground would eat into the outline.
  if (palette) {
    const inks = palette.filter((ink) => wcagContrast(ink, ground) > 1.1);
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
    // The shapes never change, so they are worked out once: both edges of every lane.
    const half = packed ? 0.5 : config.band / 2;
    const ribbons = new Map(
      pattern.tracks.map((track) => [track, ribbonOf(track, shape, half)])
    );
    const holes = pattern.tiles.map((tile) => shape.holeOf(tile));
    const edges = pattern.tracks.map((track) => ribbonOf(track, shape, 0.5));
    return { pattern, paints, rides, ribbons, holes, edges };
  };
  let { pattern, paints, rides, ribbons, holes, edges } = build();

  pane.addBinding(config, 'look', { options: { loose: 'loose', packed: 'packed' } });
  pane.addBinding(config, 'seed', { min: 1, max: 999, step: 1 });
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
  packedFolder.addBinding(config, 'outlines');
  packedFolder.addBinding(config, 'line', { min: 1, max: 10, step: 0.5, label: 'outline width' });
  packedFolder.addBinding(config, 'longest', { min: 6, max: 40, step: 1, label: 'longest walker' });
  packedFolder.addBinding(config, 'palette', {
    options: {
      'Ellsworth Kelly': 'kelly',
      kaleidoscopic: 'kaleidoscopic',
      bilbao: 'bilbao',
      warm: 'warm',
      'cusp hanger': 'cusp',
    },
  });
  packedFolder.addBinding(config, 'ground', { options: { black: 'black', white: 'white' } });

  const hue = pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1, label: 'cusp hue' });
  const showControls = () => {
    const packed = config.look === 'packed';
    looseFolder.hidden = packed;
    packedFolder.hidden = !packed;
    hue.hidden = packed ? config.palette !== 'cusp' : config.colours !== 'cusp';
  };
  showControls();
  pane.on('change', () => {
    ({ pattern, paints, rides, ribbons, holes, edges } = build());
    showControls();
  });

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

  /** Where lanes end: the last of the lane, and the round end that lies over the turn beside it. */
  const endsOf = (list: Iterable<Ribbon>) =>
    [...list].flatMap((ribbon) => {
      const { closed, length } = ribbon.track;
      if (closed) return [];
      return [
        { ribbon, from: -CAP, to: END, tip: [-CAP, 0] },
        { ribbon, from: length - END, to: length + CAP, tip: [length, length + CAP] },
      ];
    });
  type End = ReturnType<typeof endsOf>[number];

  /** The line round an end, open where the lane carries on. */
  const traceEnd = ({ ribbon, from, to }: End) => {
    const { left, right } = cutRibbon(ribbon, from, to);
    if (from < 0) trace([...left.reverse(), ...right]);
    else trace([...left, ...right.reverse()]);
  };

  /** The part of each walker that lies in one end. */
  const inEnd = ({ ribbon: { track }, from, to }: End, bodies: Body[]) =>
    bodies.flatMap((body) => {
      const [a, b] = [Math.max(from, body.from), Math.min(to, body.to)];
      return body.track === track && b - a > 1e-3 ? [{ ...body, from: a, to: b }] : [];
    });

  /** Both edges of every lane, but not its ends. */
  const strokeSides = (list: Iterable<Ribbon>) => {
    context.lineJoin = 'round';
    for (const ribbon of list) {
      const { closed, length } = ribbon.track;
      const { left, right } = closed ? ribbon : cutRibbon(ribbon, 0, length);
      [left, right].forEach((side) => (trace(side, closed), context.stroke()));
    }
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
      strokeSides(edges);
      context.fillStyle = '#ffffff';
      endsOf(edges).forEach((end) => {
        traceEnd(end);
        context.fill();
        context.stroke();
      });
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
      const outline = () => {
        context.strokeStyle = '#000000';
        context.lineWidth = config.line / scale;
      };
      const bodies = placeWalkers(rides, playhead);
      bodies.forEach(paint);
      if (config.outlines) {
        outline();
        strokeSides(edges);
      }
      endsOf(ribbons.values()).forEach((end) => {
        inEnd(end, bodies).forEach(paint);
        if (!config.outlines) return;
        // A little longer than what was painted over, so the line it joins has no nick in it.
        outline();
        const more = 0.1;
        traceEnd({ ...end, from: end.from + (end.from < 0 ? 0 : -more), to: end.to + (end.from < 0 ? more : 0) });
        context.lineCap = 'round';
        context.stroke();
        context.lineCap = 'butt';
      });
      context.restore();
      return;
    }

    const rails = () => {
      context.strokeStyle = paints.rail;
      context.lineWidth = rail;
    };
    const paint = ({ track, from, to, walker, ahead }: Body, whole: Body) => {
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
      for (let back = 0; back < whole.to - whole.from - 0.02; back += SLEEPER_GAP) {
        const at = ahead ? whole.to - back - 0.02 : whole.from + back;
        if (at < from || at > to) continue;
        const { left, right } = cutRibbon(ribbon, at, at + 0.01);
        trace([left[0], right[0]]);
        context.stroke();
      }
    };
    const bodies = placeWalkers(rides, playhead);
    rails();
    strokeSides(ribbons.values());
    bodies.forEach((body) => paint(body, body));
    endsOf(ribbons.values()).forEach((end) => {
      // The same gap round the tip as between lanes, so it stands clear of the turn below it.
      context.strokeStyle = context.fillStyle = paints.ground;
      context.lineWidth = (1 - config.band) * 2;
      const [from, to] = end.tip;
      traceEnd({ ...end, from, to });
      context.stroke();
      traceEnd(end);
      context.fill();
      rails();
      context.stroke();
      bodies.forEach((body) => inEnd(end, [body]).forEach((part) => paint(part, body)));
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
