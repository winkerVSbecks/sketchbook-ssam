/// <reference types="@webgpu/types" />
import { ssam } from 'ssam';
import type { Sketch, SketchSettings, WebGPUProps } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { converter, interpolate, wcagLuminance } from 'culori';
import { Pane } from 'tweakpane';
import { logColors } from '../../colors';
import { generateColors } from '../../subtractive-color';
import {
  CELLS,
  HUNTER_STRIDE,
  HUNTER_TAIL,
  MAX_HUNTERS,
  UNIFORM_FLOATS,
  drawWgsl,
  stepWgsl,
} from './gradient-hunt.wgsl';

/**
 * Fast and slow things share one space: boids/gradient in three dimensions, with something to fear.
 *
 * The flock still steers by Reynolds' three rules, and every bird is still an arrow head pulling a
 * gradient behind it. A few large, slow hunters now drift through. The flock bolts from them and
 * wraps round them, fear passes from bird to bird, and whatever a hunter reaches is gone. Every
 * tail covers the same stretch of time, so how long it is says how fast its bird is going.
 *
 * Birds are born small, grow, and in the end draw in their tails and shrink away, as they did in the
 * first sketch. There they did it together. Here each has its own years, which is also what lets the
 * loop close.
 *
 * Both the flock and the picture are worked out on the GPU.
 */

const GROUNDS = ['paper', 'night'] as const;
type Ground = (typeof GROUNDS)[number];
/** The palette each ground opens on. */
const PALETTES: Record<Ground, number> = { paper: 35, night: 12 };

const config = {
  seed: 5,
  paletteSeed: PALETTES.night,
  ground: 'night' as Ground,
  prey: 65536,
  hunters: 6,
  /** Closed: the same 14 seconds over and over, with no seam, on hunters that keep to a round. Open:
   * the hunters go after the flock, and it never repeats. */
  loop: true,
  /** Skip the first loop, where an empty space fills. Any 14 seconds after that join up, so this is
   * the setting to record a loop with. */
  warm: false,

  separation: 2,
  alignment: 1,
  cohesion: 1,
  /** The most one rule can bend a bird's path in a step. */
  turning: 0.0005,
  flow: 0.6,
  /** Speeds, in thousandths of the space's radius per step. */
  cruise: 5,
  sprint: 17,
  hunt: 3,

  fear: 3,
  /** How much the flock circles a hunter as it flees. */
  swirl: 0.9,
  /** How far off a hunter is noticed, and how much of its head is mouth. */
  sight: 0.42,
  bite: 1,

  size: 0.0065,
  thick: 0.29,
  hunterSize: 0.07,
  shade: 0.45,
  /** How much of the light the flock itself holds back. */
  shadow: 0.05,
  fog: 0.75,
  dots: 1,

  distance: 3.1,
  lens: 2.6,
  tilt: 14,
  turn: 0,
  /** Degrees the view swings to either side in a loop. */
  sway: 24,
};

// Any setting can also come from the address, such as ?prey=131072&ground=night.
const asked = new URLSearchParams(location.search);
for (const [key, value] of asked) {
  if (!(key in config)) continue;
  const now = (config as any)[key];
  (config as any)[key] =
    typeof now === 'number' ? Number(value) : typeof now === 'boolean' ? value === 'true' : value;
}
if (!asked.has('paletteSeed')) config.paletteSeed = PALETTES[config.ground] ?? PALETTES.night;

const STEPS_PER_SECOND = 60;
const DURATION = 14_000;
const LOOP = (DURATION / 1000) * STEPS_PER_SECOND;
/** Steps over which the birds of one loop give way to those of the next. */
const SEAM = 360;
/** Points in each bird's tail, and steps between them. */
const TAIL = 14;
const STRIDE = 3;
const HUNTER_STEPS = 2;
const GRID = 40;
/** How far a bird sees. The original's 60 pixels, drawn in for a flock this size. */
const CELL = 0.065;
/** Where birds turn back. */
const WALL = 1.05;

const toRgb = converter('rgb');
const rgba = (color: any) => {
  const { r, g, b } = toRgb(color)!;
  return [r, g, b, 1];
};

/** The same palette roles as boids/gradient: a ground, its dots, the heads, and a ramp between. */
function createColors(seed: number, ground: Ground) {
  Random.setSeed(seed);
  const all: string[] = generateColors();
  // The palettes run from light to dark, so turned round the ground is the dark end.
  if (ground === 'night') all.reverse();
  logColors(all);
  const [bg, dot, head, ...rest] = all;
  const at = interpolate([head, ...rest, bg]);
  const strong = [...rest].sort((a, b) => wcagLuminance(a) - wcagLuminance(b));
  const hunter = ground === 'night' ? strong[strong.length - 1] : strong[0];
  return { bg, dot, head, hunter, ramp: Array.from({ length: 16 }, (_, i) => at(i / 15)) };
}

function createFlock({ prey, hunters, seed }: typeof config) {
  const rng = Random.createRandom(seed);
  // Nobody is born yet.
  const boids = new Float32Array(prey * 12);
  for (let i = 0; i < prey; i++) boids[i * 12 + 8] = -1;
  const packs = new Float32Array(MAX_HUNTERS * HUNTER_STRIDE * 4);
  for (let h = 0; h < MAX_HUNTERS; h++) {
    // Spread evenly over a sphere, so none starts on top of another.
    const y = 1 - (2 * (h + 0.5)) / Math.max(hunters, 1);
    const a = h * 2.4 + rng.range(0, 0.5);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const p = [r * Math.cos(a), y, r * Math.sin(a)].map((n) => n * WALL * 0.6);
    const v = rng.onSphere(config.hunt / 1000);
    const o = h * HUNTER_STRIDE * 4;
    packs.set([...p, 0, ...v, 0], o);
    for (let k = 0; k < HUNTER_TAIL; k++) packs.set([...p, 1], o + (2 + k) * 4);
  }
  return { boids, packs };
}

function createPanel(restart: () => void, repaint: () => void) {
  const pane = new Pane({ title: 'gradient hunt' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane
    .addBinding(config, 'ground', { options: Object.fromEntries(GROUNDS.map((g) => [g, g])) })
    .on('change', () => {
      config.paletteSeed = PALETTES[config.ground];
      pane.refresh();
      repaint();
    });
  const counts = [8192, 16384, 32768, 65536, 131072, 262144];
  pane
    .addBinding(config, 'prey', { options: Object.fromEntries(counts.map((n) => [n, n])) })
    .on('change', restart);
  pane.addBinding(config, 'hunters', { min: 0, max: MAX_HUNTERS, step: 1 }).on('change', restart);
  pane.addBinding(config, 'loop').on('change', restart);
  pane.addBinding(config, 'warm').on('change', restart);
  pane.addBinding(config, 'seed', { min: 1, max: 99, step: 1 }).on('change', restart);
  pane.addBinding(config, 'paletteSeed', { min: 1, max: 200, step: 1 }).on('change', repaint);

  const flock = pane.addFolder({ title: 'flock' });
  flock.addBinding(config, 'separation', { min: 0, max: 5, step: 0.05 });
  flock.addBinding(config, 'alignment', { min: 0, max: 5, step: 0.05 });
  flock.addBinding(config, 'cohesion', { min: 0, max: 5, step: 0.05 });
  flock.addBinding(config, 'turning', { min: 0.0001, max: 0.002, step: 0.00005 });
  flock.addBinding(config, 'flow', { min: 0, max: 3, step: 0.05 });
  flock.addBinding(config, 'cruise', { min: 1, max: 15, step: 0.1 });
  flock.addBinding(config, 'sprint', { min: 1, max: 40, step: 0.1 });

  const hunt = pane.addFolder({ title: 'hunt' });
  hunt.addBinding(config, 'hunt', { min: 0, max: 12, step: 0.1 });
  hunt.addBinding(config, 'fear', { min: 0, max: 8, step: 0.1 });
  hunt.addBinding(config, 'swirl', { min: -3, max: 3, step: 0.05 });
  hunt.addBinding(config, 'sight', { min: 0.1, max: 1, step: 0.01 });
  hunt.addBinding(config, 'bite', { min: 0, max: 1.5, step: 0.05 });

  const look = pane.addFolder({ title: 'look', expanded: false });
  look.addBinding(config, 'size', { min: 0.002, max: 0.03, step: 0.0005 });
  look.addBinding(config, 'thick', { min: 0.05, max: 0.8, step: 0.01 });
  look.addBinding(config, 'hunterSize', { min: 0.01, max: 0.2, step: 0.005 });
  look.addBinding(config, 'shade', { min: 0, max: 1, step: 0.01 });
  look.addBinding(config, 'shadow', { min: 0, max: 0.3, step: 0.005 });
  look.addBinding(config, 'fog', { min: 0, max: 1, step: 0.01 });
  look.addBinding(config, 'dots', { min: 0, max: 3, step: 0.1 });

  const camera = pane.addFolder({ title: 'camera', expanded: false });
  camera.addBinding(config, 'distance', { min: 0.3, max: 6, step: 0.05 });
  camera.addBinding(config, 'lens', { min: 0.8, max: 6, step: 0.05 });
  camera.addBinding(config, 'tilt', { min: -85, max: 85, step: 1 });
  camera.addBinding(config, 'turn', { min: 0, max: 360, step: 1 });
  camera.addBinding(config, 'sway', { min: 0, max: 180, step: 1 });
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
  const { maxStorageBufferBindingSize, maxBufferSize } = adapter.limits;
  const device = await adapter.requestDevice({
    requiredLimits: { maxStorageBufferBindingSize, maxBufferSize },
  });
  device.addEventListener('uncapturederror', (e) =>
    console.error('[gradient-hunt]', (e as GPUUncapturedErrorEvent).error.message),
  );
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const { STORAGE, UNIFORM, COPY_DST } = GPUBufferUsage;
  const { COMPUTE, VERTEX, FRAGMENT } = GPUShaderStage;
  const layoutOf = (types: GPUBufferBindingType[], visibility: number) =>
    device.createBindGroupLayout({
      entries: types.map((type, binding) => ({
        binding,
        visibility: type === 'uniform' ? visibility : visibility & ~FRAGMENT,
        buffer: { type },
      })),
    });
  const stepLayout = layoutOf(['uniform', ...Array(7).fill('storage')], COMPUTE);
  const drawLayout = layoutOf(
    ['uniform', ...Array(3).fill('read-only-storage')],
    VERTEX | FRAGMENT,
  );

  const stepModule = device.createShaderModule({ code: stepWgsl });
  const compute = (entryPoint: string) =>
    device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [stepLayout] }),
      compute: { module: stepModule, entryPoint },
    });
  const passes = {
    count: compute('count'),
    sumBlocks: compute('sumBlocks'),
    sumSums: compute('sumSums'),
    addSums: compute('addSums'),
    sort: compute('sortBoids'),
    tidy: compute('tidy'),
    fly: compute('fly'),
    stalk: compute('stalk'),
  };

  const drawModule = device.createShaderModule({ code: drawWgsl });
  const SAMPLES = 4;
  const render = (vertex: string, fragment: string) =>
    device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [drawLayout] }),
      vertex: { module: drawModule, entryPoint: vertex },
      fragment: { module: drawModule, entryPoint: fragment, targets: [{ format }] },
      primitive: { topology: 'triangle-strip' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
      // Soft edges without sorting: how much of a pixel is covered becomes how many samples are.
      multisample: { count: SAMPLES, alphaToCoverageEnabled: true },
    });
  const pipes = {
    dots: render('dots', 'tail'),
    hunterTail: render('hunterTail', 'tail'),
    hunterHead: render('hunterHead', 'head'),
    preyHead: render('preyHead', 'head'),
    preyTail: render('preyTail', 'tail'),
  };

  const uniforms = device.createBuffer({ size: UNIFORM_FLOATS * 4, usage: UNIFORM | COPY_DST });
  const build = () => {
    const { prey, hunters, loop } = config;
    const start = createFlock(config);
    const buffer = (size: number, data?: Float32Array) => {
      const made = device.createBuffer({ size, usage: STORAGE | COPY_DST });
      if (data) device.queue.writeBuffer(made, 0, data);
      return made;
    };
    const boids = buffer(prey * 48, start.boids);
    const sorted = buffer(prey * 48);
    const counts = buffer((CELLS + MAX_HUNTERS) * 4);
    const starts = buffer(CELLS * 4);
    const sums = buffer((CELLS / 256) * 4);
    const tails = buffer(prey * TAIL * 16);
    const packs = buffer(start.packs.byteLength, start.packs);
    const bind = (layout: GPUBindGroupLayout, use: GPUBuffer[]) =>
      device.createBindGroup({
        layout,
        entries: use.map((b, binding) => ({ binding, resource: { buffer: b } })),
      });
    const all = [boids, sorted, counts, starts, sums, tails, packs];
    return {
      prey,
      hunters,
      loop,
      counts,
      /** The step it is at, or -1 before the first. */
      steps: -1,
      stepBind: bind(stepLayout, [uniforms, ...all]),
      drawBind: bind(drawLayout, [uniforms, boids, tails, packs]),
      destroy: () => all.forEach((b) => b.destroy()),
    };
  };
  let flock = build();
  let colors = createColors(config.paletteSeed, config.ground);

  let targets: { color: GPUTexture; depth: GPUTexture } | undefined;
  const targetsFor = (width: number, height: number) => {
    if (targets?.color.width !== width || targets?.color.height !== height) {
      targets?.color.destroy();
      targets?.depth.destroy();
      const texture = (f: GPUTextureFormat) =>
        device.createTexture({
          size: [width, height],
          format: f,
          sampleCount: SAMPLES,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
      targets = { color: texture(format), depth: texture('depth32float') };
    }
    return targets!;
  };

  const send = () => {
    const tilt = (config.tilt * Math.PI) / 180;
    const turn = (config.turn * Math.PI) / 180 + config.sway * (Math.PI / 180) * Math.sin((flock.steps / LOOP) * Math.PI * 2);
    const fwd = [-Math.cos(tilt) * Math.sin(turn), -Math.sin(tilt), -Math.cos(tilt) * Math.cos(turn)];
    const right = [Math.cos(turn), 0, -Math.sin(turn)];
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    const eye = fwd.map((n) => -n * config.distance);
    // Over the viewer's left shoulder, wherever they stand.
    const light = fwd.map((n, i) => -0.45 * n + 0.75 * up[i] - 0.48 * right[i]);
    const c = config;
    const data = new ArrayBuffer(UNIFORM_FLOATS * 4);
    const f32 = new Float32Array(data);
    const u32 = new Uint32Array(data);
    f32.set([canvas.width, canvas.height, flock.steps / STEPS_PER_SECOND, 0]);
    u32[3] = flock.steps;
    f32.set([...eye, 0, ...right, 0, ...up, 0, ...fwd, c.lens], 4);
    u32.set([flock.prey, flock.hunters, GRID, TAIL], 20);
    f32.set([CELL, 0, 0, WALL], 24);
    u32.set([STRIDE, HUNTER_STEPS], 25);
    f32.set([c.separation, c.alignment, c.cohesion, c.turning], 28);
    f32.set([c.cruise / 1000, c.sprint / 1000, c.hunt / 1000, c.flow], 32);
    f32.set([c.fear, c.swirl, c.sight, c.bite], 36);
    f32.set([c.size, c.thick, c.hunterSize, c.fog], 40);
    f32.set([c.shade, c.shadow, c.dots, c.distance + WALL * 1.5], 44);
    f32.set([...light, 0], 48);
    // What a colour is multiplied by where no light gets to it: never quite black.
    const dark = c.ground === 'night' ? [0.12, 0.13, 0.2, 1] : [0.3, 0.27, 0.4, 1];
    f32.set([colors.bg, colors.head, colors.hunter, colors.dot].flatMap(rgba), 52);
    f32.set([...dark, ...colors.ramp.flatMap(rgba)], 68);
    u32.set([flock.loop ? LOOP : 0xffffffff, SEAM, c.seed, flock.loop ? 1 : 0], 136);
    device.queue.writeBuffer(uniforms, 0, data);
  };

  const step = () => {
    flock.steps++;
    send();
    const encoder = device.createCommandEncoder();
    encoder.clearBuffer(flock.counts, 0, CELLS * 4);
    const pass = encoder.beginComputePass();
    pass.setBindGroup(0, flock.stepBind);
    const run = (pipe: GPUComputePipeline, groups: number) => {
      pass.setPipeline(pipe);
      if (groups) pass.dispatchWorkgroups(groups);
    };
    run(passes.count, Math.ceil(flock.prey / 256));
    run(passes.sumBlocks, CELLS / 256);
    run(passes.sumSums, 1);
    run(passes.addSums, CELLS / 256);
    run(passes.sort, Math.ceil(flock.prey / 256));
    if (flock.loop) run(passes.tidy, CELLS / 256);
    run(passes.stalk, flock.hunters);
    run(passes.fly, Math.ceil(flock.prey / 64));
    pass.end();
    // The uniforms are read when a submit runs, so each step is its own.
    device.queue.submit([encoder.finish()]);
  };

  const draw = () => {
    send();
    const { color, depth } = targetsFor(canvas.width, canvas.height);
    const [r, g, b] = rgba(colors.bg);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: color.createView(),
          resolveTarget: context.getCurrentTexture().createView(),
          clearValue: { r, g, b, a: 1 },
          loadOp: 'clear',
          storeOp: 'discard',
        },
      ],
      depthStencilAttachment: {
        view: depth.createView(),
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    });
    pass.setBindGroup(0, flock.drawBind);
    const put = (pipe: GPURenderPipeline, instances: number) => {
      pass.setPipeline(pipe);
      pass.draw(4, instances);
    };
    put(pipes.hunterHead, flock.hunters);
    put(pipes.hunterTail, flock.hunters * HUNTER_TAIL);
    put(pipes.preyHead, flock.prey);
    put(pipes.preyTail, flock.prey * TAIL);
    if (config.dots > 0) put(pipes.dots, 64 * 64);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };

  /** The flock being flown through its first loop, if any. The picture shows it hurrying by. */
  let warming: typeof flock | undefined;
  const warm = async () => {
    const mine = flock;
    warming = mine;
    while (flock === mine && mine.steps < LOOP) {
      step();
      if (mine.steps % 30 === 0) await device.queue.onSubmittedWorkDone();
    }
    if (warming === mine) warming = undefined;
  };
  if (config.warm) await warm();
  const restart = () => {
    flock.destroy();
    flock = build();
    warming = undefined;
    if (config.warm) void warm();
  };
  pane = createPanel(restart, () => {
    colors = createColors(config.paletteSeed, config.ground);
  });
  // Drawing here as well lets the panel work while the sketch is paused.
  pane.on('change', () => draw());
  // A WebGPU canvas can only be read in the task that drew it, so an export draws first.
  import.meta.hot?.on('mcp:export', () => {
    draw();
    props.exportFrame();
  });

  let last = 0;
  let owed = 0;
  wrap.render = ({ time }: WebGPUProps) => {
    // The flock keeps one pace however fast the screen is. If it falls behind, it slows down.
    let since = time - last;
    if (since < 0) {
      // Round the end of a loop, or sent back to the start by a recording, which begins from here.
      since += DURATION;
      if (since > 200) since = owed = 0;
    }
    last = time;
    if (!warming) {
      owed += (since / 1000) * STEPS_PER_SECOND;
      const due = Math.min(Math.floor(owed + 1e-3), 6);
      owed = Math.min(owed - due, 1);
      if (flock.steps < 0) step();
      for (let i = 0; i < due; i++) step();
    }
    draw();
  };
};

export const settings: SketchSettings = {
  mode: 'webgpu',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: DURATION,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch, settings);
