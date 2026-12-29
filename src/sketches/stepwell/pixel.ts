import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { logColors } from '../../colors';
import { cuspPalette } from '../../colors/cusphanger';
import { createTarget } from '../../pixel-engine';
import type { PixelTarget } from '../../pixel-engine';
import { chandBaori } from './well';
import type { WellShape } from './well';
import { createWell, drawWell, rimOf, wellColors } from './well-iso';
import type { Well, WellColors } from './well-iso';

/**
 * A stepwell as isometric pixel art, in the manner of `tentacle/octopus-pixel.ts`: Chand Baori with
 * its near half cut away, people going down for water, and the sun swinging across the stairs. The
 * well is in `well.ts` and the drawing in `well-iso.ts`; this file holds the controls, the palette and
 * the loop.
 */

/**
 * Longer treads than the real well. In this view a flight that comes down away from the viewer is
 * hidden behind its own steps if it is any steeper, and with it every second side of the diamonds.
 */
const isoBaori: WellShape = {
  ...chandBaori,
  rise: 1.7,
  steps: 5,
  tread: 0.62,
  landing: 0.9,
  stair: 0.85,
  ledge: 0.2,
};

/** Seeds worth keeping, by the colour of the stone. */
const saved = { coral: '3', olive: '6', teal: '11', violet: '17' };

const config = {
  seed: saved.coral,
  resolution: 540,
  fps: 12,
  tiers: 8,
  hues: 4,
  sun: -64,
  height: 48,
  swing: 14,
  water: -0.3,
  ripple: 1.4,
  spacing: 5,
  weather: 0.5,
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
const REBUILDS = new Set(['seed', 'resolution', 'hues', 'tiers', 'water']);

pane.addBinding(config, 'seed', { options: saved, label: 'saved' });
pane.addBinding(config, 'seed');
pane.addButton({ title: 'new seed' }).on('click', () => {
  config.seed = Random.getRandomSeed();
  pane.refresh();
});
pane.addBinding(config, 'resolution', { options: { '360 (3x)': 360, '540 (2x)': 540 } });
pane.addBinding(config, 'fps', { options: { '8': 8, '12': 12, '24': 24 } });
pane.addBinding(config, 'hues', { min: 1, max: 6, step: 1 });

const place = pane.addFolder({ title: 'Well' });
place.addBinding(config, 'tiers', { min: 3, max: 13, step: 1 });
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
  const shape: WellShape = { ...isoBaori, tiers: config.tiers };
  const target = frameWell(shape, size);
  return {
    well: createWell(target, shape, config, Random.value),
    colors: wellColors(palette, 'display-p3'),
    target,
    buffer,
    context,
    // the engine's own canvas path is sRGB, so the P3 pixels are put up from here instead
    image: context.createImageData(size, size, { colorSpace: 'display-p3' }),
  };
}

/** A target whose camera fits the whole block, however many tiers it has. */
function frameWell(shape: WellShape, size: number): PixelTarget {
  const rim = rimOf(shape);
  const wide = (rim + shape.pool) * Math.SQRT2;
  const scale = (size * 0.86) / wide;
  // the back corner of the rim is the highest point on screen, the front of the base the lowest
  const top = -rim * Math.SQRT2 * 0.5 - shape.tiers * shape.rise * (Math.sqrt(3) / 2);
  const bottom = shape.pool * Math.SQRT2 * 0.5 + 2 * (Math.sqrt(3) / 2);
  return createTarget({
    width: size,
    height: size,
    scale,
    originY: size / 2 - ((top + bottom) / 2) * scale,
  });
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
