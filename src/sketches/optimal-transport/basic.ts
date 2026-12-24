import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { interpolate, formatCss } from 'culori';
import { cuspPalette } from '../../colors/cusphanger';

// Optimal transport. The cells of one picture move to make another, with as little
// travel as possible. The technique is in `assign`.

const config = {
  /** Cells along each side. */
  grid: 48,
  /** How much a cell's travel counts against matching the target's tone. */
  travel: 0.5,
  /** Swaps to try. More gets closer to the cheapest assignment, with less gained each time. */
  tries: 4_000_000,
};

type Cell = { x: number; y: number; tone: number };

Random.setSeed(Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 2 });
const ramp = interpolate(
  [palette.tiers.low[0].css, palette.tiers.mid[0].css, palette.tiers.high[1].css],
  'oklch',
);

/** A picture is a grid of tones from 0 to 1; positions run from 0 to 1 too. */
function picture(toneAt: (x: number, y: number) => number): Cell[] {
  const n = config.grid;
  return Array.from({ length: n * n }, (_, i) => {
    const x = ((i % n) + 0.5) / n;
    const y = (Math.floor(i / n) + 0.5) / n;
    return { x, y, tone: Math.min(1, Math.max(0, toneAt(x, y))) };
  });
}

// Swap either of these for sampled images later.
const source = picture((x, y) => 0.5 + 0.5 * Random.noise2D(x, y, 2.5));
const target = picture((x, y) => 0.5 + 0.5 * Math.sin((x * 2 + y) * Math.PI * 2));

/** The price of moving a source cell to a target cell's place. */
function cost(from: Cell, to: Cell): number {
  const tone = (from.tone - to.tone) ** 2;
  const distance = (from.x - to.x) ** 2 + (from.y - to.y) ** 2;
  return tone + config.travel * distance;
}

// Find a cheap assignment: result[i] is the target cell that source cell i moves to, and every
// target is used exactly once. Start with everyone staying put, then keep picking two cells and
// swapping their targets whenever that lowers the total cost. Swapping keeps the one-to-one
// match intact, and only the two cells involved need checking, so each try is very cheap.
// It settles close to the best answer; the exact one (the Hungarian algorithm) is far slower.
function assign(from: Cell[], to: Cell[]): number[] {
  const result = from.map((_, i) => i);
  for (let n = 0; n < config.tries; n++) {
    const a = Math.floor(Random.value() * from.length);
    const b = Math.floor(Random.value() * from.length);
    const now = cost(from[a], to[result[a]]) + cost(from[b], to[result[b]]);
    const swapped = cost(from[a], to[result[b]]) + cost(from[b], to[result[a]]);
    if (swapped < now) [result[a], result[b]] = [result[b], result[a]];
  }
  return result;
}

const assignment = assign(source, target);
const total = assignment.reduce((sum, t, i) => sum + cost(source[i], target[t]), 0);
console.log('total cost:', total.toFixed(2));

const cellColors = source.map((cell) => formatCss(ramp(cell.tone)));

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    // There and back over one loop, easing to a stop at each picture.
    const t = 0.5 - 0.5 * Math.cos(playhead * Math.PI * 2);
    const size = width / config.grid;
    source.forEach((from, i) => {
      const to = target[assignment[i]];
      const x = (from.x + (to.x - from.x) * t) * width;
      const y = (from.y + (to.y - from.y) * t) * height;
      context.fillStyle = cellColors[i];
      context.fillRect(x - size / 2, y - size / 2, size + 0.5, size + 0.5);
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 8000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
