/// <reference types="@webgpu/types" />
import { ssam } from 'ssam';
import type { Sketch, SketchSettings, WebGPUProps } from 'ssam';
import { converter, interpolate } from 'culori';
import { Pane } from 'tweakpane';
import { FRUITS } from './anatomy.wgsl';
import type { Fruit } from './anatomy.wgsl';
import { drawWgsl, scanWgsl, slopeWgsl } from './scan.wgsl';

// A slice of 3D. Fruit in a micro-CT scanner. Each fruit is built from signed distance fields all
// the way through: skin, pith, juice sacs, seeds. A compute pass scans it into voxels, as a scanner
// would, and every pixel then follows a ray through them. Where the ray crosses the cut it reads
// the distance fields again, so the slice is as sharp as the screen.

const VIEWS = { cut: 0, stack: 1, film: 2, 'x-ray': 3 } as const;
type View = keyof typeof VIEWS;

/** Sliced across, most fruit shows its segments. These show more when they lie on their side. */
const LYING: Partial<Record<Fruit, number>> = {
  nectarine: 90,
  strawberry: 90,
  apple: 90,
  fig: 90,
  physalis: 90,
};

/** How far from its middle the cut has to go to clear each fruit at both ends. */
const REACHES: Record<Fruit, number> = {
  orange: 0.94,
  clementine: 0.83,
  nectarine: 1.01,
  pomegranate: 1.2,
  kiwi: 1.13,
  strawberry: 0.72,
  apple: 1.01,
  fig: 0.93,
  physalis: 0.95,
};

/**
 * Where each view is seen from, in degrees. The cut is faced straight on, and a fruit that lies on its
 * side has its stem at the top.
 */
const POSES: Record<View, { tilt: number; turn: number }> = {
  cut: { tilt: 90, turn: 0 },
  stack: { tilt: 38, turn: 34 },
  film: { tilt: 38, turn: 34 },
  'x-ray': { tilt: 38, turn: 34 },
};

const PALETTES = {
  film: ['#000000', '#ffffff'],
  bone: ['#05070a', '#2b3440', '#8d99a3', '#f7f1e3'],
  ember: ['#050306', '#4a1030', '#c4402a', '#f5a540', '#fff6d8'],
  juice: ['#04060c', '#143a5a', '#1f8f86', '#c9d665', '#fffbe6'],
  negative: ['#f4f3ee', '#8f9296', '#0b0c0f'],
};
type Palette = keyof typeof PALETTES;

const config = {
  fruit: 'orange' as Fruit,
  /** Another number is another fruit of the same kind. */
  specimen: 1,
  view: 'cut' as View,
  palette: 'film' as Palette,
  /** Degrees the fruit is laid over before it is sliced. */
  lean: 0,
  /** How far the cut goes to either side of the middle. */
  reach: REACHES.orange,
  /** How much the fruit slows down half way through the scanner: 0 is a steady pace, 1 a full stop. */
  linger: 0.8,
  /** Whether the fruit under the cut shows, or only the slice. */
  body: false,
  /** Slices in a stack, and along each side of the film. */
  slices: 7,
  tiles: 5,
  gap: 0.3,
  ...POSES.cut,
  /** One turn of the fruit in a loop. */
  spin: false,
  lens: 3,
  /** How much each part holds back the light. */
  flesh: 5,
  surface: 1.6,
  seeds: 1,
  ghost: 0,
  /** The densities that come out black and white. */
  black: 0.02,
  white: 0.88,
  grain: 0.5,
  rings: 0.5,
  exposure: 1.1,
  steps: 220,
  voxels: 256,
};

/** The view to open on can also come from the address, such as ?fruit=kiwi&view=stack. */
const asked = new URLSearchParams(location.search);
for (const [key, value] of asked) {
  if (!(key in config)) continue;
  const now = (config as any)[key];
  (config as any)[key] =
    typeof now === 'number' ? Number(value) : typeof now === 'boolean' ? value === 'true' : value;
}
if (!asked.has('lean')) config.lean = LYING[config.fruit] ?? 0;
if (!asked.has('reach')) config.reach = REACHES[config.fruit];
if (!asked.has('tilt')) config.tilt = POSES[config.view].tilt;
if (!asked.has('turn')) config.turn = POSES[config.view].turn;

const linear = converter('lrgb');
function rampOf(palette: Palette): number[] {
  const at = interpolate(PALETTES[palette], 'oklab');
  return Array.from({ length: 8 }, (_, i) => {
    const { r, g, b } = linear(at(i / 7));
    return [r, g, b, 1];
  }).flat();
}

const options = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, name]));

function createPanel(rescan: () => void, redraw: () => void) {
  const pane = new Pane({ title: 'ct scan' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane.addBinding(config, 'fruit', { options: options(FRUITS) }).on('change', () => {
    config.lean = LYING[config.fruit] ?? 0;
    config.reach = REACHES[config.fruit];
    pane.refresh();
    rescan();
  });
  pane.addBinding(config, 'specimen', { min: 1, max: 99, step: 1 }).on('change', rescan);
  pane.addBinding(config, 'view', { options: options(Object.keys(VIEWS)) }).on('change', () => {
    Object.assign(config, POSES[config.view]);
    pane.refresh();
  });
  pane.addBinding(config, 'palette', { options: options(Object.keys(PALETTES)) });

  const slice = pane.addFolder({ title: 'slice' });
  slice.addBinding(config, 'lean', { min: 0, max: 90, step: 1 });
  slice.addBinding(config, 'reach', { min: 0, max: 1.25, step: 0.01 });
  slice.addBinding(config, 'linger', { min: 0, max: 1, step: 0.01 });
  slice.addBinding(config, 'body');
  slice.addBinding(config, 'slices', { min: 2, max: 14, step: 1 });
  slice.addBinding(config, 'gap', { min: 0, max: 0.6, step: 0.01 });
  slice.addBinding(config, 'tiles', { min: 2, max: 10, step: 1 });

  const tissue = pane.addFolder({ title: 'tissue' });
  tissue.addBinding(config, 'flesh', { min: 0, max: 30, step: 0.1 });
  tissue.addBinding(config, 'surface', { min: 0, max: 5, step: 0.05 });
  tissue.addBinding(config, 'seeds', { min: 0, max: 3, step: 0.05 });
  tissue.addBinding(config, 'ghost', { min: 0, max: 4, step: 0.05 });

  const scan = pane.addFolder({ title: 'scan' });
  scan.addBinding(config, 'black', { min: 0, max: 0.95, step: 0.01 });
  scan.addBinding(config, 'white', { min: 0.05, max: 1.5, step: 0.01 });
  scan.addBinding(config, 'grain', { min: 0, max: 2, step: 0.05 });
  scan.addBinding(config, 'rings', { min: 0, max: 2, step: 0.05 });
  scan.addBinding(config, 'exposure', { min: 0.2, max: 3, step: 0.05 });
  scan.addBinding(config, 'steps', { min: 40, max: 600, step: 10 });
  scan
    .addBinding(config, 'voxels', { options: { 128: 128, 192: 192, 256: 256, 384: 384 } })
    .on('change', rescan);

  const camera = pane.addFolder({ title: 'camera', expanded: false });
  camera.addBinding(config, 'tilt', { min: 5, max: 90, step: 1 });
  camera.addBinding(config, 'turn', { min: 0, max: 360, step: 1 });
  camera.addBinding(config, 'spin');
  camera.addBinding(config, 'lens', { min: 1.5, max: 8, step: 0.05 });
  pane.on('change', redraw);
  return pane;
}

/**
 * Where the cut is, from 1 at the top of the fruit to -1 at the bottom. The fruit comes in fast, slows
 * down through the middle and leaves fast. The loop starts half way, on the widest slice, so that a
 * still of the first frame has something in it; the jump back to the top falls between two fruits.
 */
function passOf(playhead: number, linger: number): number {
  const t = ((playhead + 0.5) % 1) * 2 - 1;
  return -(t * (1 - linger) + t ** 3 * linger);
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
    console.error('[ct-scan]', (e as GPUUncapturedErrorEvent).error.message),
  );
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const uniforms = device.createBuffer({
    size: 64 * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const compute = (code: string) =>
    device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
    });
  const slopePipe = compute(slopeWgsl);
  const build = (fruit: Fruit) => {
    const module = device.createShaderModule({ code: drawWgsl(fruit) });
    return {
      fruit,
      scanPipe: compute(scanWgsl(fruit)),
      drawPipe: device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      }),
    };
  };
  let built = build(config.fruit);
  const linearSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

  let volume: GPUTexture | undefined;
  let drawBind: GPUBindGroup;

  /** Fill the voxels a few layers at a time, so that no one job holds up the screen. */
  const scan = () => {
    if (built.fruit !== config.fruit) built = build(config.fruit);
    const { scanPipe, drawPipe } = built;
    send(0);
    const n = Number(config.voxels);
    const texture = (textureFormat: GPUTextureFormat) =>
      device.createTexture({
        size: [n, n, n],
        dimension: '3d',
        format: textureFormat,
        usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
      });
    const raw = texture('r32float');
    volume?.destroy();
    volume = texture('rgba16float');
    const layers = 8;
    for (let from = 0; from < n; from += layers) {
      const slab = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(slab, 0, new Uint32Array([from]));
      run(scanPipe, [{ buffer: uniforms }, { buffer: slab }, raw.createView()], n / 4, layers / 4);
    }
    run(slopePipe, [raw.createView(), volume.createView()], n / 4, n / 4);
    drawBind = device.createBindGroup({
      layout: drawPipe.getBindGroupLayout(0),
      entries: [{ buffer: uniforms }, volume.createView(), linearSampler].map(
        (resource, binding) => ({ binding, resource }),
      ),
    });
    device.queue.onSubmittedWorkDone().then(() => raw.destroy());
  };
  const run = (pipe: GPUComputePipeline, use: GPUBindingResource[], wide: number, deep: number) => {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipe.getBindGroupLayout(0),
        entries: use.map((resource, binding) => ({ binding, resource })),
      }),
    );
    pass.dispatchWorkgroups(wide, wide, deep);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };

  const send = (playhead: number) => {
    const turn = playhead * Math.PI * 2;
    const tilt = (config.tilt * Math.PI) / 180;
    const around = (config.turn * Math.PI) / 180 + (config.spin ? turn : 0);
    const lean = (config.lean * Math.PI) / 180;
    // Far enough back for the stack to fit when it is open.
    const open = config.view === 'stack' ? config.gap * (config.slices - 1) : 0;
    const away = 6 + 1.7 * open;
    const data = new ArrayBuffer(64 * 4);
    const floats = new Float32Array(data);
    floats.set([
      ...[canvas.width, canvas.height, config.specimen, config.body ? 1 : 0],
      away * Math.cos(tilt) * Math.cos(around),
      away * Math.sin(tilt),
      away * Math.cos(tilt) * Math.sin(around),
      config.lens,
      ...[Math.cos(lean), Math.sin(lean), 0, config.steps],
      config.reach * passOf(playhead, config.linger),
      config.view === 'film' ? config.tiles : config.slices,
      config.gap * (0.5 - 0.5 * Math.cos(turn)),
      // The film slides by one slice and back.
      0.5 * Math.sin(turn),
      ...[config.flesh, config.surface, config.seeds, config.ghost],
      ...[config.black, config.white, config.grain, config.rings],
      ...[config.exposure, Number(config.voxels), Math.sin(around), -Math.cos(around)],
      ...rampOf(config.palette),
    ]);
    const ints = new Uint32Array(data);
    ints[10] = VIEWS[config.view];
    device.queue.writeBuffer(uniforms, 0, data);
  };

  const draw = (playhead: number) => {
    send(playhead);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(built.drawPipe);
    pass.setBindGroup(0, drawBind);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
  scan();

  // A WebGPU canvas can only be read in the task that drew it, so an export draws first.
  let now = 0;
  // Drawing here as well lets the panel work while the sketch is paused.
  pane = createPanel(scan, () => draw(now));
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
