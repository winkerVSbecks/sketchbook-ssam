import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { converter } from 'culori';
import { cuspPalette } from '../../colors/cusphanger';

// Quasicrystal. Plane waves at evenly spaced angles are added together and cut into
// flat bands, giving an ordered pattern that never repeats.
// The learning part is `field`.

const config = {
  /** Waves to add. 5 and 7 never repeat; 2, 3, 4 and 6 give ordinary repeating patterns. */
  waves: 7,
  /** Wave crests across the canvas. */
  frequency: 24,
  /** Pixels computed along each side. */
  resolution: 1080,
};

Random.setSeed(Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const toRgb = converter('rgb');
const palette = cuspPalette({ count: 2, gamut: 'srgb' });
const bands = [palette.bg, palette.tiers.low[0], palette.tiers.mid[0], palette.tiers.high[1]].map(
  (s) => {
    const c = toRgb(s.hex)!;
    return [c.r * 255, c.g * 255, c.b * 255];
  },
);

/** A random starting point for each wave, so the pattern's centre isn't in the middle. */
const phases = Array.from({ length: config.waves }, () => Random.range(0, Math.PI * 2));

// TODO(varun): add up all the waves.
//   Wave i travels at angle Math.PI * i / config.waves. Its height at x, y is
//   Math.cos((x * cos(angle) + y * sin(angle)) * k + phases[i]).
//   Return the average of all of them, which stays between -1 and 1.
// Stand-in: only the first wave, so you get plain stripes.
function field(x: number, y: number): number {
  const k = config.frequency * Math.PI * 2;
  return Math.cos((x * Math.cos(0) + y * Math.sin(0)) * k + phases[0]);
}

/** Which band a height falls in. The sum bunches near 0, so uneven cuts are worth trying. */
function bandOf(value: number): number {
  const i = Math.floor(((value + 1) / 2) * bands.length);
  return Math.min(bands.length - 1, Math.max(0, i));
}

function renderField(): HTMLCanvasElement {
  const n = config.resolution;
  const canvas = document.createElement('canvas');
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [r, g, b] = bands[bandOf(field(x / n - 0.5, y / n - 0.5))];
      image.data.set([r, g, b, 255], (y * n + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const picture = renderField();

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  wrap.render = ({ width, height }: SketchProps) => {
    context.drawImage(picture, 0, 0, width, height);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
};

ssam(sketch as Sketch<'2d'>, settings);
