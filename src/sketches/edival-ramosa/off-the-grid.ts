import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Tier } from '../../colors/cusphanger';
import {
  INK_NAMES,
  layFigures,
  makeFigures,
  makeMap,
  makeSheet,
  makeStops,
  widthsAt,
} from './off-the-grid-system';
import type { Ink, Point } from './off-the-grid-system';

/**
 * Off the grid, after Edival Ramosa's untitled print of 1971. Targets, bowls, wedges and bars are
 * composed on a strict grid, and all the figures share its lines. Then the columns and rows drift to
 * uneven widths. Each axis moves on its own, so every quarter of a circle becomes a quarter of its
 * own ellipse, and the rings still meet on the lines. Diagonals stay true inside a cell and break at
 * the centre. The loop opens loose, passes once through the strict grid, and drifts off again.
 *
 * `?seed=` picks the figures and the drift; seed 0 is the print's own four. `?drift=` is how far the
 * lines go, 0 for the strict grid. `?colours=` is `original` or `cusp hanger` with `?hue=`.
 */

type Paints = Record<Ink | 'paper' | 'line', string>;

// Sampled from a photo of the print.
const PRINT: Paints = {
  lilac: '#8d7dc0',
  violet: '#483c94',
  orange: '#f27b4b',
  red: '#a83624',
  green: '#2f7466',
  gold: '#b3ae67',
  sky: '#5fa3c4',
  black: '#1d1d1f',
  paper: '#e2dcd7',
  line: '#1d1d1f',
};

/** Where each ink sits on a ring of five hues, starting from orange, and how dark it is. */
const PLACE: Record<Exclude<Ink, 'black'>, [number, Tier]> = {
  orange: [0, 'mid'],
  red: [0, 'high'],
  gold: [1, 'low'],
  green: [2, 'high'],
  sky: [3, 'low'],
  lilac: [4, 'mid'],
  violet: [4, 'high'],
};

const cuspPaints = (hue: number): Paints => {
  Random.setSeed(1); // the ground's lightness is drawn at random; keep it put
  const { tiers, hues, ring } = cuspPalette({
    hue,
    ground: 'light',
    saturation: 0.7,
    angle: 72,
    count: 5,
    jitter: 0,
    shuffle: false,
    targets: { low: 1.7, mid: 2.7, high: 6 },
  });
  const paint = (ink: Ink) => {
    if (ink === 'black') return PRINT.black;
    const [place, tier] = PLACE[ink];
    return tiers[tier][hues.indexOf(ring[place])].css;
  };
  const inks = Object.fromEntries(INK_NAMES.map((ink) => [ink, paint(ink)])) as Record<Ink, string>;
  return { ...inks, paper: '#ffffff', line: PRINT.line };
};

const COLS = 2;
const ROWS = 2;
const CELL = 180;
const sheet = makeSheet(COLS, ROWS);

const query = new URLSearchParams(window.location.search);
const config = {
  seed: Number(query.get('seed') ?? 1),
  drift: Number(query.get('drift') ?? 1),
  line: 1.25,
  colours: query.get('colours') ?? 'original',
  hue: Number(query.get('hue') ?? 40),
};

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Off the grid' }) as any;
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

  const compose = () => ({
    ...layFigures(makeFigures(config.seed, COLS * ROWS), COLS),
    xs: makeStops(config.seed, 'x', sheet.x),
    ys: makeStops(config.seed, 'y', sheet.y),
  });
  let scene = compose();
  let paints = PRINT;

  pane
    .addBinding(config, 'seed', { min: 0, max: 999, step: 1 })
    .on('change', () => (scene = compose()));
  pane.addBinding(config, 'drift', { min: 0, max: 1, step: 0.01 });
  pane.addBinding(config, 'line', { min: 0, max: 4, step: 0.25 });
  const colours = pane.addBinding(config, 'colours', {
    options: { original: 'original', 'cusp hanger': 'cusp hanger' },
  });
  const hue = pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1 });
  const mix = () => {
    hue.disabled = config.colours === 'original';
    paints = config.colours === 'original' ? PRINT : cuspPaints(config.hue);
  };
  colours.on('change', mix);
  hue.on('change', mix);
  mix();

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = paints.paper;
    context.fillRect(0, 0, width, height);

    const mapX = makeMap(sheet.x.widths, widthsAt(sheet.x, scene.xs, playhead, config.drift));
    const mapY = makeMap(sheet.y.widths, widthsAt(sheet.y, scene.ys, playhead, config.drift));
    const trace = (points: Point[]) => {
      context.beginPath();
      points.forEach(([x, y]) => context.lineTo(mapX(x) * CELL, mapY(y) * CELL));
    };

    context.strokeStyle = paints.line;
    context.lineWidth = config.line;
    context.lineJoin = 'round';
    scene.shapes.forEach(({ points, fill }) => {
      trace(points);
      if (fill) {
        context.closePath();
        context.fillStyle = paints[fill];
        context.fill();
      }
      if (config.line > 0) context.stroke();
    });
    if (config.line > 0) {
      scene.rules.forEach((points) => {
        trace(points);
        context.stroke();
      });
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [Math.round(sheet.width * CELL), Math.round(sheet.height * CELL)],
  pixelRatio: Math.max(2, window.devicePixelRatio),
  attributes: { colorSpace: 'display-p3' },
  animate: true,
  duration: 16_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
