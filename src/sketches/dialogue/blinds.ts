/// <reference types="@webgpu/types" />
import { ssam } from 'ssam';
import type { Sketch, SketchSettings, WebGPUProps } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { converter } from 'culori';
import { Pane } from 'tweakpane';
import { BLOCKS, VIEW, SPOTS, drawWgsl, lookWgsl, spotsWgsl } from './blinds.wgsl';

// Dialogue with light, in the round. The seven blocks of the 2020 "Torsions" animation are one
// whole wall of a dark room, like blinds. The only light is outside, and the hazy air shows what
// gets through. The blocks move as they did in 2020; every twist opens or closes the light beside it.
//
// The geometry is signed distance fields. Each frame a compute pass first records what the lamp
// can see through the blinds, so the air can look light up instead of marching to the lamp again.
// A second one gathers what lands on the floor, which is all that lights the rest of the room.

const config = {
  /** Behind the window and high. */
  lamp: { x: -0.5, y: 7.5, z: -7 },
  /** How much of the light on the floor comes back into the room. */
  bounce: 7.5,
  /** How uneven the air, the blocks and the film are, from 0 to 1. */
  rough: 0.5,
  /** How far the lamp drifts to either side in a loop. */
  drift: 3.2,
  eye: { x: 3.7, y: 1.7, z: 13.6 },
  target: { x: -0.6, y: 3.2, z: 0 },
  /** Longer is closer. */
  lens: 1.75,
  haze: 0.08,
  /** How quickly the haze thins away from the window. */
  settle: 0.42,
  /** How many times a ray stops to look at the air. Fewer is faster and grainier. */
  steps: 56,
  exposure: 1.38,
};

/** No colour. The two faces of a block are told apart by tone, and the room is black: it only
 * shows where the light lands. */
const inks = {
  front: '#505050',
  back: '#a8a8a8',
  edge: '#ffffff',
  light: '#ffffff',
  room: '#484848',
};
const linear = converter('lrgb');
const rgb = (css: string) => {
  const { r, g, b } = linear(css)!;
  return [r, g, b];
};
const xyz = ({ x, y, z }: { x: number; y: number; z: number }) => [x, y, z];

function createPanel(onChange: () => void) {
  const pane = new Pane({ title: 'blinds' }) as any;
  pane.containerElem_.style.zIndex = 1;

  // The lamp has to stay outside the blinds, and the eye inside the room and behind its target.
  const lamp = pane.addFolder({ title: 'lamp' });
  lamp.addBinding(config, 'lamp', {
    label: 'place',
    x: { min: -10, max: 10, step: 0.1 },
    y: { min: 0.5, max: 16, step: 0.1 },
    z: { min: -20, max: -1.5, step: 0.1 },
  });
  lamp.addBinding(config, 'drift', { min: 0, max: 8, step: 0.1 });
  lamp.addBinding(config, 'bounce', { min: 0, max: 20, step: 0.1 });

  const camera = pane.addFolder({ title: 'camera' });
  camera.addBinding(config, 'eye', {
    x: { min: -4.9, max: 4.9, step: 0.1 },
    y: { min: 0.1, max: 7.2, step: 0.1 },
    z: { min: 2, max: 14.9, step: 0.1 },
  });
  camera.addBinding(config, 'target', {
    x: { min: -5, max: 5, step: 0.1 },
    y: { min: 0, max: 7.3, step: 0.1 },
    z: { min: -5, max: 1.5, step: 0.1 },
  });
  camera.addBinding(config, 'lens', { min: 0.6, max: 5, step: 0.05 });
  camera.addBinding(config, 'exposure', { min: 0.1, max: 4, step: 0.01 });

  const air = pane.addFolder({ title: 'air' });
  air.addBinding(config, 'haze', { min: 0, max: 0.4, step: 0.005 });
  air.addBinding(config, 'settle', { min: 0, max: 2, step: 0.01 });
  air.addBinding(config, 'steps', { min: 8, max: 160, step: 1 });
  air.addBinding(config, 'rough', { min: 0, max: 1, step: 0.01 });

  const tones = pane.addFolder({ title: 'inks' });
  for (const ink of Object.keys(inks)) tones.addBinding(inks, ink);

  pane.on('change', onChange);
  return pane;
}

export const sketch: Sketch<'webgpu'> = async ({ wrap, context, canvas, ...props }) => {
  let pane: ReturnType<typeof createPanel> | undefined;
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane?.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('WebGPU is not available in this browser');
  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (e) =>
    console.error('[blinds]', (e as GPUUncapturedErrorEvent).error.message),
  );
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const uniforms = device.createBuffer({
    size: 76 * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const look = device.createBuffer({
    size: VIEW[0] * VIEW[1] * 8,
    usage: GPUBufferUsage.STORAGE,
  });
  const spots = device.createBuffer({
    size: SPOTS[0] * SPOTS[1] * 16,
    usage: GPUBufferUsage.STORAGE,
  });
  const compute = (code: string) =>
    device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
    });
  const [lookPipe, spotsPipe] = [compute(lookWgsl), compute(spotsWgsl)];
  const module = device.createShaderModule({ code: drawWgsl });
  const drawPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });
  const bind = (pipe: GPUComputePipeline | GPURenderPipeline, ...buffers: GPUBuffer[]) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  const lookBind = bind(lookPipe, uniforms, look);
  const spotsBind = bind(spotsPipe, uniforms, look, spots);
  const drawBind = bind(drawPipe, uniforms, look, spots);

  // No two blocks hang, or keep time, quite alike.
  const rng = Random.createRandom('blinds');
  const odd = Array.from({ length: BLOCKS }, () => ({
    shift: rng.range(-0.05, 0.05),
    lean: rng.range(-0.16, 0.16),
    wide: rng.range(-0.035, 0.02),
    wobble: rng.range(0, Math.PI * 2),
    late: rng.range(-0.3, 0.3),
  }));

  const draw = (playhead: number) => {
    // The 2020 motion: there and back once a loop, each block an eighth of a turn behind in all.
    const twists = Array.from({ length: BLOCKS }, (_, i) =>
      Math.abs(Math.sin(playhead * Math.PI + ((Math.PI / 4) * i) / 6 + odd[i].late * config.rough)),
    );
    const { x, y, z } = config.lamp;
    const lamp = [x - config.drift * Math.cos(playhead * Math.PI * 2), y, z];
    device.queue.writeBuffer(
      uniforms,
      0,
      new Float32Array([
        ...[canvas.width, canvas.height, playhead, config.haze],
        ...[...lamp, config.bounce],
        ...[...xyz(config.eye), config.settle],
        ...[...xyz(config.target), config.lens],
        ...[...rgb(inks.front), 0],
        ...[...rgb(inks.back), 0],
        ...[...rgb(inks.edge), 0],
        ...[...rgb(inks.light), config.exposure],
        ...[...rgb(inks.room), 0],
        ...[...twists, 0],
        ...[config.rough, config.steps, 0, 0],
        ...odd.flatMap(({ shift, lean, wide, wobble }) => [
          ...[shift, lean, wide].map((v) => v * config.rough),
          wobble,
        ]),
      ]),
    );
    const encoder = device.createCommandEncoder();
    const first = encoder.beginComputePass();
    first.setPipeline(lookPipe);
    first.setBindGroup(0, lookBind);
    first.dispatchWorkgroups(VIEW[0] / 8, VIEW[1] / 8);
    first.setPipeline(spotsPipe);
    first.setBindGroup(0, spotsBind);
    first.dispatchWorkgroups(SPOTS[0], SPOTS[1]);
    first.end();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(drawPipe);
    pass.setBindGroup(0, drawBind);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };

  // A WebGPU canvas can only be read in the task that drew it, so an export draws first.
  let now = 0;
  // Drawing here as well lets the panel work while the sketch is paused.
  pane = createPanel(() => draw(now));
  import.meta.hot?.on('mcp:export', () => {
    draw(now);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: WebGPUProps) => {
    now = playhead;
    draw(now);
  };
};

export const settings: SketchSettings = {
  mode: 'webgpu',
  dimensions: [1080, 1080],
  // dimensions: [1920, 1080],
  pixelRatio: 1,
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch, settings);
