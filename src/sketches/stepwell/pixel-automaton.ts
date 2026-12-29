import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { logColors } from '../../colors';
import { cuspPalette } from '../../colors/cusphanger';
import type { PixelTarget } from '../../pixel-engine';
import { automaton } from './automaton';
import type { Start } from './automaton';
import { chandBaori, halfOf } from './well';
import type { WellShape } from './well';
import { createWell, drawWell, frameWell, wellColors } from './well-iso';
import type { Well, WellColors } from './well-iso';

/**
 * The pixel stepwell of `pixel.ts` with its stairs laid by an elementary cellular automaton. The rim
 * is the first generation and every tier down is the next; see `automaton.ts` for how cells become
 * stairs. Rule 32 is Chand Baori until a flaw in the top row unpicks it, and the other rules build
 * wells nobody has.
 */

/** Smaller steps than `pixel.ts` has, for more cells along a wall and more generations down it. */
const shape: WellShape = {
  ...chandBaori,
  rise: 1.3,
  steps: 4,
  tread: 0.44,
  landing: 0.36,
  stair: 0.75,
  ledge: 0.12,
  niches: false,
};

interface Saved {
  seed: string;
  rule: number;
  start: Start;
  density: number;
}

/** Wells worth keeping, by their rule. */
const saved: Record<string, Saved> = {
  'rule 32': { seed: '21', rule: 32, start: 'flawed', density: 0.04 },
  'rule 90': { seed: '17', rule: 90, start: 'random', density: 0.12 },
  'rule 110': { seed: '8', rule: 110, start: 'random', density: 0.5 },
  'rule 122': { seed: '14', rule: 122, start: 'flawed', density: 0.05 },
};

const config = {
  saved: 'rule 32',
  ...saved['rule 32'],
  resolution: 540,
  fps: 12,
  tiers: 14,
  hues: 4,
  sun: -64,
  height: 48,
  swing: 14,
  water: -0.3,
  ripple: 1.4,
  spacing: 8,
  weather: 0.4,
};

/** Everything built from the seed, the resolution and the size of the well. */
interface Scene {
  well: Well;
  colors: WellColors;
  target: PixelTarget;
  buffer: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  image: ImageData;
}

const DURATION = 10_000;

const pane = new Pane() as any;
pane.containerElem_.style.zIndex = 1;

/** Changing one of these rebuilds the scene; every other control is read live. */
const REBUILDS = new Set([
  'saved',
  'seed',
  'rule',
  'start',
  'density',
  'resolution',
  'hues',
  'tiers',
  'water',
]);

pane
  .addBinding(config, 'saved', {
    options: Object.fromEntries(Object.keys(saved).map((name) => [name, name])),
  })
  .on('change', () => {
    Object.assign(config, saved[config.saved]);
    pane.refresh();
  });
pane.addBinding(config, 'seed');
pane.addButton({ title: 'new seed' }).on('click', () => {
  config.seed = Random.getRandomSeed();
  pane.refresh();
});
pane.addBinding(config, 'resolution', { options: { '360 (3x)': 360, '540 (2x)': 540 } });
pane.addBinding(config, 'fps', { options: { '8': 8, '12': 12, '24': 24 } });
pane.addBinding(config, 'hues', { min: 1, max: 6, step: 1 });

const stairs = pane.addFolder({ title: 'Stairs' });
stairs.addBinding(config, 'rule', { min: 0, max: 255, step: 1 });
stairs.addBinding(config, 'start', {
  options: { 'flawed weave': 'flawed', 'single cell': 'single', random: 'random' },
});
stairs.addBinding(config, 'density', { min: 0, max: 1, step: 0.01 });

const place = pane.addFolder({ title: 'Well' });
place.addBinding(config, 'tiers', { min: 3, max: 24, step: 1 });
place.addBinding(config, 'water', { min: -0.9, max: 9, step: 0.05 });
place.addBinding(config, 'ripple', { min: 0, max: 4, step: 0.1 });
place.addBinding(config, 'spacing', { min: 0, max: 20, step: 0.5, label: 'people' });
place.addBinding(config, 'weather', { min: 0, max: 1, step: 0.01 });

const sun = pane.addFolder({ title: 'Sun' });
sun.addBinding(config, 'sun', { min: -120, max: 120, step: 1, label: 'side' });
sun.addBinding(config, 'height', { min: 15, max: 85, step: 1 });
sun.addBinding(config, 'swing', { min: 0, max: 60, step: 1 });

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

  let scene = buildScene();
  let drawn = -1;
  pane.on('change', (event: { target: { key?: string } }) => {
    if (REBUILDS.has(event.target.key ?? '')) scene = buildScene();
    drawn = -1;
  });

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    // hold each pose for a few display frames, like hand-drawn sprite animation
    const poses = Math.round((DURATION / 1000) * config.fps);
    const pose = Math.floor(playhead * poses + 1e-6) % poses;
    if (pose !== drawn) {
      drawScene(scene, pose / poses);
      drawn = pose;
    }
    context.imageSmoothingEnabled = false;
    context.drawImage(scene.buffer, 0, 0, width, height);
  };
};

function buildScene(): Scene {
  Random.setSeed(config.seed);
  const palette = cuspPalette({ count: config.hues });
  logColors(palette.colors);

  const size = config.resolution;
  const buffer = document.createElement('canvas');
  buffer.width = size;
  buffer.height = size;
  const context = buffer.getContext('2d', { colorSpace: 'display-p3' })!;
  const plain: WellShape = { ...shape, tiers: config.tiers };
  const visible = (side: string, j: number) => side[0] === '-' && j * halfOf(plain) < plain.pool;
  const laid = { ...plain, tops: automaton(plain, config, Random.value, visible) };
  const target = frameWell(laid, size);
  return {
    well: createWell(target, laid, config, Random.value),
    colors: wellColors(palette, 'display-p3'),
    target,
    buffer,
    context,
    // the engine's own canvas path is sRGB, so the P3 pixels are put up from here instead
    image: context.createImageData(size, size, { colorSpace: 'display-p3' }),
  };
}

function drawScene(scene: Scene, playhead: number): void {
  drawWell(scene.target, scene.well, config, scene.colors, playhead);
  new Uint32Array(scene.image.data.buffer).set(scene.target.pix);
  scene.context.putImageData(scene.image, 0, 0);
}

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: DURATION,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
