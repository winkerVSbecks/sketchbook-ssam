import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground, Tier } from '../../colors/cusphanger';
import { CELLS, GRID, INKS, closedLoop, turnOrder, turnsAt } from './yellow-to-violet-system';
import type { Cell, Ink } from './yellow-to-violet-system';

/**
 * Yellow to violet, after a François Morellet painting of nested squares, for GRAV.
 * One closed nalee fills the square. It leaves a solid yellow both ways, one way through blue
 * and the other through red, and both arrive at the same violet. No colour is ever blended:
 * there are three paints, and only the count of lines changes. The rule is in the system file.
 *
 * `?seed=` picks the path, `?motion=` still, draw or turn. `?colours=` is `cusp hanger`, hues
 * spaced as in the painting, with `?hue=` and `?ground=`; or `original`, Morellet's own paints.
 */

// Sampled from a photo of the painting.
type Paints = Record<Ink | 'ground', string>;
const PAINTING: Paints = { yellow: '#d4cf54', blue: '#4e7cb8', red: '#9d462c', ground: '#dadcd0' };

/**
 * The painting's hues are 149, 142 and 70 degrees apart (yellow to blue, blue to red, red to
 * yellow, in OKLCH). Every second hue on a ring of five gives 144, 144 and 72. Turning the ring
 * keeps those gaps, so the yellow, blue and red below are places in the triad, not names of hues.
 */
const RING_ANGLE = 72;
const PLACE: Record<Ink, number> = { yellow: 0, blue: 2, red: 4 };
/**
 * Contrast with the ground, by tier. Either way the paints keep the painting's order of lightness:
 * yellow lightest, then blue, then red. On light those contrasts are close to the painting's own.
 */
const CONTRAST: Record<Ground, { targets: Record<Tier, number>; tier: Record<Ink, Tier> }> = {
  light: {
    targets: { low: 1.6, mid: 3.1, high: 4.5 },
    tier: { yellow: 'low', blue: 'mid', red: 'high' },
  },
  dark: {
    targets: { low: 3.1, mid: 4.5, high: 9 },
    tier: { yellow: 'high', blue: 'mid', red: 'low' },
  },
};

/** `light` and `dark` are cusphanger's tinted grounds; `white` is the light paints on white. */
type Backdrop = 'white' | Ground;

const cuspPaints = (hue: number, backdrop: Backdrop, saturation: number): Paints => {
  const ground = backdrop === 'dark' ? 'dark' : 'light';
  Random.setSeed(1); // the ground's lightness is drawn at random; keep it put
  const { targets, tier } = CONTRAST[ground];
  const { bg, tiers, hues, ring } = cuspPalette({
    hue,
    ground,
    saturation,
    angle: RING_ANGLE,
    count: 5,
    jitter: 0,
    shuffle: false,
    targets,
  });
  const paint = (ink: Ink) => tiers[tier[ink]][hues.indexOf(ring[PLACE[ink]])].css;
  return {
    yellow: paint('yellow'),
    blue: paint('blue'),
    red: paint('red'),
    ground: backdrop === 'white' ? '#ffffff' : bg.css,
  };
};

/** Morellet's paints. Their `light` ground is the painting's own. */
const originalPaints = (backdrop: Backdrop): Paints => {
  if (backdrop === 'white') return { ...PAINTING, ground: '#ffffff' };
  return backdrop === 'dark' ? { ...PAINTING, ground: cuspPaints(107, 'dark', 0.6).ground } : PAINTING;
};

// As in the painting, the band, the space between bands and the margin are all one width.
const BAND = 48;
const PITCH = BAND * 2;
const SIZE = PITCH * GRID + BAND;

type Motion = 'still' | 'draw' | 'turn';
const query = new URLSearchParams(window.location.search);
const config = {
  seed: Number(query.get('seed') ?? 1),
  lines: 16,
  motion: (query.get('motion') ?? 'still') as Motion,
  colours: query.get('colours') ?? 'cusp hanger',
  hue: Number(query.get('hue') ?? 62), // 107 is the painting's yellow
  ground: (query.get('ground') ?? 'white') as Backdrop,
  saturation: Number(query.get('saturation') ?? 0.6),
};

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Yellow to violet' }) as any;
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

  let paints = PAINTING;
  const mix = () => {
    const original = config.colours === 'original';
    paints = original
      ? originalPaints(config.ground)
      : cuspPaints(config.hue, config.ground, config.saturation);
    // The dials that only steer cusphanger.
    dials.forEach((dial) => (dial.disabled = original));
  };
  pane.addBinding(config, 'colours', {
    options: { original: 'original', 'cusp hanger': 'cusp hanger' },
  });
  pane.addBinding(config, 'ground', { options: { white: 'white', light: 'light', dark: 'dark' } });
  const dials = [
    pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1 }),
    pane.addBinding(config, 'saturation', { min: 0, max: 1, step: 0.05 }),
  ];
  mix();
  pane.on('change', mix);
  pane.addBlade({ view: 'separator' });

  let loop = closedLoop(config.seed);
  pane
    .addBinding(config, 'seed', { min: 1, max: 999, step: 1 })
    .on('change', () => (loop = closedLoop(config.seed)));
  pane.addBinding(config, 'lines', { options: { 4: 4, 8: 8, 16: 16 } });
  pane.addBinding(config, 'motion', { options: { still: 'still', draw: 'draw', turn: 'turn' } });

  const cell = (i: number) => loop[((i % CELLS) + CELLS) % CELLS];
  const centre = ([x, y]: Cell): Cell => [BAND + BAND / 2 + x * PITCH, BAND + BAND / 2 + y * PITCH];

  /** One line's way through one square: in at an edge, perhaps a corner, out at an edge. */
  const through = (i: number, offset: number): Cell[] => {
    const [px, py] = cell(i - 1);
    const [x, y] = cell(i);
    const [nx, ny] = cell(i + 1);
    const [ax, ay] = [x - px, y - py];
    const [bx, by] = [nx - x, ny - y];
    const [cx, cy] = centre([x, y]);
    const half = PITCH / 2;
    const enter: Cell = [cx - ax * half - ay * offset, cy - ay * half + ax * offset];
    const leave: Cell = [cx + bx * half - by * offset, cy + by * half + bx * offset];
    if (ax === bx && ay === by) return [enter, leave];
    return [enter, [cx - (ay + by) * offset, cy + (ax + bx) * offset], leave];
  };

  /** Strokes one line from one place on the loop to another, both in squares. */
  const strokeLine = (from: number, to: number, offset: number) => {
    context.beginPath();
    // Square i covers the loop from i - 0.5 to i + 0.5.
    for (let i = Math.round(from); i - 0.5 < to; i++) {
      const points = through(i, offset);
      const lengths = points
        .slice(1)
        .map(([x, y], k) => Math.abs(x - points[k][0]) + Math.abs(y - points[k][1]));
      const total = lengths.reduce((a, b) => a + b, 0);
      const start = clamp(from - (i - 0.5)) * total;
      const stop = clamp(to - (i - 0.5)) * total;
      const at = (d: number): Cell => {
        const k = d > lengths[0] && lengths.length > 1 ? 1 : 0;
        const t = (d - (k ? lengths[0] : 0)) / lengths[k];
        const [a, b] = [points[k], points[k + 1]];
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      };
      if (i === Math.round(from)) context.moveTo(...at(start));
      if (points.length > 2 && start < lengths[0] && stop > lengths[0])
        context.lineTo(...points[1]);
      context.lineTo(...at(stop));
    }
    context.stroke();
  };

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = paints.ground;
    context.fillRect(0, 0, width, height);

    const { lines, motion } = config;
    const thickness = BAND / lines;
    const third = CELLS / 3;

    // draw: grow from the yellow both ways, meet at the violet, hold, then let go from the yellow.
    const half = CELLS / 2;
    const grown = motion === 'draw' ? ease(clamp(playhead / 0.42)) * half : half;
    const gone = motion === 'draw' ? ease(clamp((playhead - 0.58) / 0.42)) * half : 0;
    // The part of the loop on show, or null for all of it, which then has no ends to join.
    const shown = gone > 0 ? [gone, CELLS - gone] : grown < half ? [-grown, grown] : null;
    // turn: the colours travel once round the path.
    const turned = motion === 'turn' ? playhead * CELLS : 0;

    context.lineWidth = thickness;
    context.lineCap = 'butt';
    context.lineJoin = 'miter';

    turnOrder(lines).forEach((rank, line) => {
      const offset = (line + 0.5) * thickness - BAND / 2;
      INKS.forEach((ink, k) => {
        context.strokeStyle = paints[ink];
        const start = turnsAt(rank, lines) + (k - 1) * third + turned;
        if (!shown) {
          strokeLine(start, start + third, offset);
          return;
        }
        // The loop repeats every CELLS squares; show the part that has been drawn.
        for (const lap of [-1, 0, 1]) {
          const from = Math.max(shown[0], start + lap * CELLS);
          const to = Math.min(shown[1], start + third + lap * CELLS);
          if (to - from > 1e-6) strokeLine(from, to, offset);
        }
      });
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIZE, SIZE],
  // A whole number of pixels per line, so neighbours meet without a seam.
  pixelRatio: Math.max(2, Math.ceil(window.devicePixelRatio)),
  attributes: { colorSpace: 'display-p3' },
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
