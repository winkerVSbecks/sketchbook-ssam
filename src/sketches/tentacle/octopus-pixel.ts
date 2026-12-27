import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { logColors } from '../../colors';
import { cuspPalette } from '../../colors/cusphanger';
import { createTarget } from '../../pixel-engine';
import type { PixelTarget } from '../../pixel-engine';
import { createOctopus, createScratch, drawOctopus, octopusColors } from './octopus-iso';
import type { Octopus, OctopusColors, Scratch } from './octopus-iso';

/**
 * `octopus.ts` as isometric pixel art: the octopus sits on the seabed with its arms spread round it
 * and their tips rolled up. Posing, drawing and shading live in `octopus-iso.ts`; this file holds the
 * controls, the palette and the loop. Lengths are in world units, of which `view` span the canvas.
 */
const config = {
  seed: Random.getRandomSeed() as string,
  resolution: 540,
  fps: 12,
  view: 15,
  horizon: 0.67,
  hues: 4,
  armLength: 10.5,
  curl: 1.25,
  curlTightness: 2.6,
  lift: 1,
  rootWidth: 1.7,
  tipWidth: 0.16,
  wobble: 0.3,
  mantleHeight: 5.4,
  mantleWidth: 2.05,
  slump: 0.45,
  bob: 0.04,
  eyeSize: 0.5,
  cupSize: 0.36,
  cupSpacing: 1.35,
  cupRowGap: 0.5,
  cupStart: 0.1,
  cupEnd: 0.97,
  mottle: 0.36,
  shadow: 1,
};

/** Everything built from the seed and the resolution. */
interface Scene {
  octopus: Octopus;
  colors: OctopusColors;
  target: PixelTarget;
  scratch: Scratch;
  buffer: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  image: ImageData;
}

const DURATION = 8_000;

const pane = new Pane() as any;
pane.containerElem_.style.zIndex = 1;

/** Changing one of these rebuilds the scene; every other control is read live. */
const REBUILDS = new Set(['seed', 'resolution', 'hues', 'view', 'horizon']);

pane.addBinding(config, 'seed');
pane.addBinding(config, 'resolution', { options: { '360 (3x)': 360, '540 (2x)': 540 } });
pane.addBinding(config, 'fps', { options: { '8': 8, '12': 12, '24': 24, '60': 60 } });
pane.addBinding(config, 'view', { min: 12, max: 30, step: 0.5 });
pane.addBinding(config, 'horizon', { min: 0.4, max: 0.8, step: 0.01 });
pane.addBinding(config, 'hues', { min: 1, max: 6, step: 1 });

const arms = pane.addFolder({ title: 'Arms' });
arms.addBinding(config, 'armLength', { min: 4, max: 16, step: 0.1 });
arms.addBinding(config, 'curl', { min: 0, max: 2.5, step: 0.01 });
arms.addBinding(config, 'curlTightness', { min: 1, max: 8, step: 0.1 });
arms.addBinding(config, 'lift', { min: 0, max: 1.4, step: 0.01 });
arms.addBinding(config, 'rootWidth', { min: 0.4, max: 3, step: 0.05 });
arms.addBinding(config, 'tipWidth', { min: 0.05, max: 1, step: 0.01 });
arms.addBinding(config, 'wobble', { min: 0, max: 1, step: 0.01 });

const cups = pane.addFolder({ title: 'Cups' });
cups.addBinding(config, 'cupSize', { min: 0, max: 0.7, step: 0.01 });
cups.addBinding(config, 'cupSpacing', { min: 0.8, max: 5, step: 0.05 });
cups.addBinding(config, 'cupRowGap', { min: 0, max: 1.2, step: 0.01 });
cups.addBinding(config, 'cupStart', { min: 0, max: 1, step: 0.01 });
cups.addBinding(config, 'cupEnd', { min: 0, max: 1, step: 0.01 });

const body = pane.addFolder({ title: 'Body' });
body.addBinding(config, 'mantleHeight', { min: 1, max: 9, step: 0.1 });
body.addBinding(config, 'mantleWidth', { min: 0.8, max: 4, step: 0.05 });
body.addBinding(config, 'slump', { min: 0, max: 1.2, step: 0.01 });
body.addBinding(config, 'bob', { min: 0, max: 0.2, step: 0.005 });
body.addBinding(config, 'eyeSize', { min: 0, max: 1, step: 0.01 });
body.addBinding(config, 'mottle', { min: 0, max: 0.8, step: 0.01 });
body.addBinding(config, 'shadow', { min: 0, max: 1, step: 0.01 });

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
  const target = createTarget({
    width: size,
    height: size,
    scale: size / config.view,
    originY: size * config.horizon,
  });

  return {
    octopus: createOctopus(Random.range),
    colors: octopusColors(palette, 'display-p3'),
    target,
    scratch: createScratch(target),
    buffer,
    context,
    // the engine's own canvas path is sRGB, so the P3 pixels are put up from here instead
    image: context.createImageData(size, size, { colorSpace: 'display-p3' }),
  };
}

function drawScene(scene: Scene, playhead: number): void {
  drawOctopus(scene.target, scene.scratch, scene.octopus, config, scene.colors, playhead);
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
