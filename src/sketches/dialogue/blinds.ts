/// <reference types="@webgpu/types" />
import { ssam } from 'ssam';
import type { Sketch, SketchSettings, WebGPUProps } from 'ssam';
import { converter } from 'culori';
import { BLOCKS, VIEW, drawWgsl, lookWgsl } from './blinds.wgsl';

// Dialogue with light, in the round. The seven blocks of the 2020 "Torsions" animation hang in a
// window like blinds, a lamp stands behind them, and the air in the room shows what gets through.
// The blocks move as they did in 2020; every twist opens or closes the light beside it.
//
// The geometry is signed distance fields. Each frame a compute pass first records what the lamp
// can see through the blinds, so the air can look light up instead of marching to the lamp again.

const config = {
  /** Behind the window and high. */
  lamp: [-0.5, 7.5, -6.5],
  /** How far the lamp drifts to either side in a loop. */
  drift: 3.2,
  eye: [6.4, 1.5, 12.6],
  target: [0.1, 3.0, 0.5],
  /** Longer is closer. */
  lens: 2.2,
  haze: 0.11,
  /** How quickly the haze thins away from the window. */
  settle: 0.42,
  exposure: 1.25,
};

/** The colours of 2020; the room is the outline's, darkened. */
const inks = {
  front: '#9c94cc',
  back: '#f1c3d0',
  edge: '#ffffff',
  light: '#ffe6c4',
  room: '#8d82b8',
};
const linear = converter('lrgb');
const rgb = (css: string) => {
  const { r, g, b } = linear(css)!;
  return [r, g, b];
};

export const sketch: Sketch<'webgpu'> = async ({ wrap, context, canvas, ...props }) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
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
    size: 48 * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const look = device.createBuffer({
    size: VIEW[0] * VIEW[1] * 16,
    usage: GPUBufferUsage.STORAGE,
  });
  const lookPipe = device.createComputePipeline({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code: lookWgsl }), entryPoint: 'main' },
  });
  const module = device.createShaderModule({ code: drawWgsl });
  const drawPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });
  const bind = (pipe: GPUComputePipeline | GPURenderPipeline) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [uniforms, look].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  const [lookBind, drawBind] = [bind(lookPipe), bind(drawPipe)];

  const draw = (playhead: number) => {
    // The 2020 motion: there and back once a loop, each block an eighth of a turn behind in all.
    const twists = Array.from({ length: BLOCKS }, (_, i) =>
      Math.abs(Math.sin(playhead * Math.PI + ((Math.PI / 4) * i) / 6)),
    );
    const [x, y, z] = config.lamp;
    const lamp = [x - config.drift * Math.cos(playhead * Math.PI * 2), y, z];
    device.queue.writeBuffer(
      uniforms,
      0,
      new Float32Array([
        ...[canvas.width, canvas.height, playhead, config.haze],
        ...[...lamp, 0],
        ...[...config.eye, config.settle],
        ...[...config.target, config.lens],
        ...[...rgb(inks.front), 0],
        ...[...rgb(inks.back), 0],
        ...[...rgb(inks.edge), 0],
        ...[...rgb(inks.light), config.exposure],
        ...[...rgb(inks.room), 0],
        ...[...twists, 0],
      ]),
    );
    const encoder = device.createCommandEncoder();
    const first = encoder.beginComputePass();
    first.setPipeline(lookPipe);
    first.setBindGroup(0, lookBind);
    first.dispatchWorkgroups(VIEW[0] / 8, VIEW[1] / 8);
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
  pixelRatio: 1,
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch, settings);
