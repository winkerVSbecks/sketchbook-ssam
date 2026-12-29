/// <reference types="@webgpu/types" />
import { ssam } from 'ssam';
import type { Sketch, SketchSettings, WebGPUProps } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { converter, wcagContrast, wcagLuminance } from 'culori';
import { Pane } from 'tweakpane';
import { logColors, randomPalette } from '../../colors';
import {
  BID_BYTES,
  BIRD_BYTES,
  UNIFORM_BYTES,
  commitWgsl,
  drawWgsl,
  steerWgsl,
} from './flock-nalee.wgsl';

/**
 * Two different systems meet: boids/pipe on a nalee lattice.
 *
 * The birds steer by Reynolds' three rules, but every cell they cross is taken for good. A flock
 * wants to bunch up and follow; nalee never lets anyone fly where someone has flown. So nobody can
 * follow, a flock has to fly abreast, and it combs the page into bands that split round each other.
 * A bird that is boxed in goes up again beside its flock, until no cell is free.
 *
 * The whole fill is worked out on the GPU when a setting changes, and each cell remembers the step
 * it was claimed. Playing it back is then only a matter of which steps to draw, so the loop, the
 * scrubber and an export always agree.
 */

type Meeting = 'calm' | 'chase' | 'catching' | 'both';

export const config = {
  seed: 3,
  /** Cells along one side. */
  cells: 240,
  flocks: 26,
  /** Birds in each flock. */
  size: 30,
  directions: 8,

  separation: 0.6,
  alignment: 1.2,
  cohesion: 1.5,
  /** The most one rule can bend a heading in a step. */
  turning: 0.15,
  /** How far a bird sees, and how close is too close, in cells. */
  reach: 7,
  personal: 2.5,
  /** How much the lines a flock has left count as flockmates, and for how many steps. */
  wake: 0.5,
  wakeLength: 60,
  /** The turn a flock takes together. */
  wander: 0.25,

  /** How flocks meet. When calm they only get out of each other's way. `catching` is how much a
   * passing flock's heading rubs off, and `chase` how hard one flock in every `hunters` goes after
   * its nearest neighbour; each counts only in the versions that use it. */
  meeting: 'calm' as Meeting,
  catching: 2,
  chase: 2,
  hunters: 3,

  /** Turning away from cells that are taken. */
  walls: 0.5,
  /** Preferring a cell with taken cells round it. */
  hug: 0.35,
  /** Chance per step that a grounded bird rejoins its flock, or fills a hole elsewhere. */
  recruit: 0.5,
  settle: 0.015,
  /** A line shorter than this may grow from its other end when it gets stuck. */
  stub: 12,

  weight: 0.55,
  /** Steps for a bird's bright end to fade into its line. */
  glow: 5,
  /** How far the late lines, the ones that only fill holes, sink back into the paper. */
  quiet: 0.5,
  margin: 0.04,
  paletteSeed: 30,
};

const chases = () => config.meeting === 'chase' || config.meeting === 'both';
const catches = () => config.meeting === 'catching' || config.meeting === 'both';

/** Share of the loop spent filling, then holding the full page. The rest clears it. */
const FILL = 0.74;
const HOLD = 0.12;
/** Steps sent to the GPU between two looks at how many cells are left. */
const BATCH = 48;
const MAX_STEPS = 6000;

const toRgb = converter('rgb');
const rgba = (css: string) => {
  const { r, g, b } = toRgb(css)!;
  return [r, g, b, 1];
};

/** The paper is the palette's lightest or darkest colour, and the birds are the other end. */
function createColors(seed: number) {
  Random.setSeed(seed);
  const ramp = [...randomPalette()].sort((a, b) => wcagLuminance(a) - wcagLuminance(b));
  if (Random.chance(0.5)) ramp.reverse();
  const [bg, ...rest] = ramp;
  logColors(ramp);
  // an ink too close to the paper would leave its flocks reading as empty cells
  const clear = rest.filter((ink) => wcagContrast(ink, bg) > 1.6);
  const inks = clear.length > 1 ? clear : rest.slice(-2);
  return { bg, inks: Random.shuffle(inks) as string[], head: ramp[ramp.length - 1] };
}

/** Each flock starts as a loose huddle, facing one way and as far from the others as it can be. */
function createBirds({ cells, flocks, size, seed, hunters }: typeof config) {
  const rng = Random.createRandom(seed);
  const birds = new ArrayBuffer(flocks * size * BIRD_BYTES);
  const f32 = new Float32Array(birds);
  const u32 = new Uint32Array(birds);
  const lattice = new Uint32Array(cells * cells * 4);
  const heads = new Float32Array(cells * cells * 4);
  const middles: [number, number][] = [];
  const spread = Math.sqrt(size) * 0.9;

  for (let flock = 0; flock < flocks; flock++) {
    let middle: [number, number] = [0, 0];
    let clear = -1;
    for (let k = 0; k < 24; k++) {
      const p: [number, number] = [rng.range(0, cells), rng.range(0, cells)];
      const d = Math.min(cells * 2, ...middles.map(([x, y]) => Math.hypot(x - p[0], y - p[1])));
      if (d > clear) [middle, clear] = [p, d];
    }
    middles.push(middle);
    const heading = rng.range(0, Math.PI * 2);

    for (let n = 0; n < size; n++) {
      const i = flock * size + n;
      const o = (i * BIRD_BYTES) / 4;
      u32[o + 6] = flock;
      for (let tries = 0; tries < 40; tries++) {
        const a = rng.range(0, Math.PI * 2);
        const r = spread * Math.sqrt(rng.value()) * (1 + tries / 20);
        const x = Math.floor(middle[0] + Math.cos(a) * r);
        const y = Math.floor(middle[1] + Math.sin(a) * r);
        const c = y * cells + x;
        if (x < 0 || y < 0 || x >= cells || y >= cells || lattice[c * 4]) continue;
        const turn = heading + rng.range(-0.3, 0.3);
        const vel = [Math.cos(turn), Math.sin(turn)];
        f32.set([...vel, -vel[0], -vel[1]], o);
        // flipped already, so the huddle leaves together instead of bursting both ways
        u32.set([c, c, flock, 1, 1, 1, 1, 0], o + 4);
        lattice.set([flock + 1, 8, 1, 1], c * 4);
        heads.set([...vel, flock + 1, 0], c * 4);
        break;
      }
    }
  }

  // each hunter goes after the nearest flock that does not hunt
  for (let flock = 0; flock < flocks; flock += hunters) {
    const [x, y] = middles[flock];
    const away = (f: number) => Math.hypot(middles[f][0] - x, middles[f][1] - y);
    const prey = middles.map((_, f) => f).filter((f) => f % hunters !== 0);
    if (!prey.length) break;
    const nearest = prey.reduce((a, b) => (away(b) < away(a) ? b : a));
    for (let n = 0; n < size; n++) {
      u32[((flock * size + n) * BIRD_BYTES) / 4 + 11] = nearest + 1;
    }
  }
  return { birds, lattice, heads };
}

type Fill = {
  cells: GPUBuffer;
  bind: GPUBindGroup;
  grid: number;
  birds: number;
  chase: number;
  hunters: number;
  /** How many cells had been claimed by the end of each step. */
  claimed: Uint32Array;
  /** The steps by which the page was half full and nearly full. */
  early: number;
  late: number;
};

const simKeys = [
  ...['seed', 'cells', 'flocks', 'size', 'directions', 'separation', 'alignment', 'cohesion'],
  ...['turning', 'reach', 'personal', 'wake', 'wakeLength', 'wander', 'walls', 'hug', 'recruit'],
  ...['settle', 'stub', 'meeting', 'catching', 'chase', 'hunters'],
] as (keyof typeof config)[];
const simKey = () => simKeys.map((k) => config[k]).join();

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
    console.error('[flock-nalee]', (e as GPUUncapturedErrorEvent).error.message),
  );
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const compute = (code: string) =>
    device.createComputePipeline({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }), entryPoint: 'main' },
    });
  const [steerPipe, commitPipe] = [compute(steerWgsl), compute(commitWgsl)];
  const module = device.createShaderModule({ code: drawWgsl });
  const drawPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });

  const { STORAGE, UNIFORM, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;
  const buffer = (size: number, usage = STORAGE | COPY_DST | COPY_SRC) =>
    device.createBuffer({ size, usage });
  const bind = (pipe: GPUComputePipeline | GPURenderPipeline, ...buffers: GPUBuffer[]) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: buffers.map((b, binding) => ({ binding, resource: { buffer: b } })),
    });
  const simUniforms = buffer(UNIFORM_BYTES, UNIFORM | COPY_DST);
  const drawUniforms = buffer(UNIFORM_BYTES, UNIFORM | COPY_DST);
  const inkBuffer = buffer(16 * 32);

  const readBack = async (source: GPUBuffer) => {
    const copy = buffer(source.size, COPY_DST | MAP_READ);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(source, 0, copy, 0, source.size);
    device.queue.submit([encoder.finish()]);
    await copy.mapAsync(GPUMapMode.READ);
    const data = new Uint32Array(copy.getMappedRange().slice(0));
    copy.destroy();
    return data;
  };

  /** Flies the flock until no cell is free. */
  const simulate = async (): Promise<Fill> => {
    const c = {
      ...config,
      chase: chases() ? config.chase : 0,
      catching: catches() ? config.catching : 0,
    };
    const began = performance.now();
    const grid = c.cells;
    const total = grid * grid;
    const count = c.flocks * c.size;
    const start = createBirds(c);

    const birds = buffer(count * BIRD_BYTES);
    const cells = buffer(total * 16);
    const heads = buffer(total * 16);
    const corners = buffer((grid + 1) ** 2 * 4);
    const bids = buffer(count * BID_BYTES);
    const claims = buffer(total * 4);
    const cornerClaims = buffer((grid + 1) ** 2 * 4);
    device.queue.writeBuffer(birds, 0, start.birds);
    device.queue.writeBuffer(cells, 0, start.lattice);
    device.queue.writeBuffer(heads, 0, start.heads);

    const shared = [birds, cells, heads, corners, bids, claims, cornerClaims];
    const steerBind = bind(steerPipe, simUniforms, ...shared);
    const commitBind = bind(commitPipe, simUniforms, ...shared);
    const data = new ArrayBuffer(UNIFORM_BYTES);
    const [u32, f32] = [new Uint32Array(data), new Float32Array(data)];
    u32.set([grid, grid, count, 0, c.seed, c.reach, c.directions, c.stub]);
    f32.set([c.separation, c.alignment, c.cohesion, c.turning], 8);
    f32.set([c.wake, c.wakeLength, c.walls, c.hug], 12);
    f32.set([c.wander, c.recruit, c.settle, c.personal], 16);
    f32.set([c.catching, c.chase], 41);
    u32.set([c.hunters, c.size], 43);

    let lattice = start.lattice;
    let free = total;
    for (let step = 2; free > 0 && step < MAX_STEPS; ) {
      for (let n = 0; n < BATCH; n++, step++) {
        u32[3] = step;
        device.queue.writeBuffer(simUniforms, 0, data);
        const encoder = device.createCommandEncoder();
        encoder.clearBuffer(claims);
        encoder.clearBuffer(cornerClaims);
        const pass = encoder.beginComputePass();
        pass.setPipeline(steerPipe);
        pass.setBindGroup(0, steerBind);
        pass.dispatchWorkgroups(Math.ceil(count / 64));
        pass.setPipeline(commitPipe);
        pass.setBindGroup(0, commitBind);
        pass.dispatchWorkgroups(Math.ceil(count / 64));
        pass.end();
        // the step number is read when a submit runs, so each step is its own submit
        device.queue.submit([encoder.finish()]);
      }
      lattice = await readBack(cells);
      free = 0;
      for (let i = 0; i < total; i++) if (!lattice[i * 4]) free++;
    }
    for (const b of shared) if (b !== cells) b.destroy();

    let last = 1;
    for (let i = 0; i < total; i++) last = Math.max(last, lattice[i * 4 + 2]);
    const claimed = new Uint32Array(last + 1);
    for (let i = 0; i < total; i++) if (lattice[i * 4]) claimed[lattice[i * 4 + 2]]++;
    for (let i = 1; i <= last; i++) claimed[i] += claimed[i - 1];
    const ms = Math.round(performance.now() - began);
    console.log(
      `[flock-nalee] seed ${c.seed}: ${claimed[last]} of ${total} cells, ${last} steps, ${ms} ms`,
    );
    const drawBind = bind(drawPipe, drawUniforms, cells, inkBuffer);
    const [early, late] = [0.45, 0.9].map((share) => claimed.findIndex((n) => n >= total * share));
    return { cells, bind: drawBind, grid, birds: count, chase: c.chase, hunters: c.hunters, claimed, early, late };
  };

  let fill = await simulate();
  let built = simKey();
  let busy = false;
  /** Settings can change faster than a fill runs, so only the latest one is flown. */
  const refresh = async () => {
    if (busy) return;
    busy = true;
    while (built !== simKey()) {
      const key = simKey();
      const next = await simulate();
      fill.cells.destroy();
      fill = next;
      built = key;
    }
    busy = false;
  };

  let colors = createColors(config.paletteSeed);
  let painted = config.paletteSeed;

  const draw = (playhead: number) => {
    if (painted !== config.paletteSeed) {
      colors = createColors(config.paletteSeed);
      painted = config.paletteSeed;
    }
    const inks = colors.inks.slice(0, 32);
    device.queue.writeBuffer(inkBuffer, 0, new Float32Array(inks.flatMap(rgba)));

    const time = stepAt(fill, playhead / FILL);
    const full = FILL + HOLD;
    const wipe = playhead > full ? stepAt(fill, (playhead - full) / (1 - full)) : 0;
    const { width, height } = canvas;
    const side = Math.min(width, height) * (1 - config.margin * 2);
    const pitch = side / fill.grid;
    const data = new ArrayBuffer(UNIFORM_BYTES);
    const [u32, f32] = [new Uint32Array(data), new Float32Array(data)];
    u32.set([fill.grid, fill.grid]);
    f32.set([width, height, time, wipe], 20);
    f32.set([pitch, config.weight, config.glow, inks.length], 24);
    f32.set([...rgba(colors.bg), ...rgba(colors.head)], 28);
    f32.set([(width - side) / 2, (height - side) / 2, fill.early, fill.late], 36);
    f32[40] = config.quiet;
    f32[42] = fill.chase;
    u32[43] = fill.hunters;
    device.queue.writeBuffer(drawUniforms, 0, data);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(drawPipe);
    pass.setBindGroup(0, fill.bind);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };

  let now = 0;
  // Drawing here as well lets the panel work while the sketch is paused.
  pane = createPanel(() => {
    draw(now);
    void refresh().then(() => draw(now));
  });
  // A WebGPU canvas can only be read in the task that drew it, so an export draws first.
  import.meta.hot?.on('mcp:export', () => {
    draw(now);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: WebGPUProps) => {
    void refresh();
    now = playhead;
    draw(now);
  };
};

/**
 * The step to show at t from 0 to 1. Steps pass evenly while the flocks have room; the last holes
 * take many steps to claim few cells, so there the clock follows the cells instead.
 */
function stepAt({ claimed, birds }: Fill, t: number): number {
  const last = claimed.length - 1;
  if (t >= 1) return last + 1;
  // weight every step by its share of the birds in flight, with a floor so none is skipped
  const pace = (step: number) =>
    0.04 + Math.min(1, (claimed[step] - (claimed[step - 1] ?? 0)) / (birds * 0.5));
  let sum = 0;
  for (let s = 1; s <= last; s++) sum += pace(s);
  let left = Math.max(0, t) * sum;
  for (let s = 1; s <= last; s++) {
    const p = pace(s);
    if (left <= p) return s + left / p;
    left -= p;
  }
  return last + 1;
}

function createPanel(onChange: () => void) {
  const pane = new Pane({ title: 'Flocking meets nalee' }) as any;
  pane.containerElem_.style.zIndex = 1;

  const meeting = pane.addFolder({ title: 'when flocks meet' });
  meeting.addBinding(config, 'meeting', {
    label: 'version',
    options: { calm: 'calm', chase: 'chase', 'catch headings': 'catching', both: 'both' },
  });
  const chase = [
    meeting.addBinding(config, 'chase', { min: 0, max: 4, step: 0.01 }),
    meeting.addBinding(config, 'hunters', { label: 'one hunts in', min: 2, max: 8, step: 1 }),
  ];
  const catching = [
    meeting.addBinding(config, 'catching', { label: 'catch headings', min: 0, max: 3, step: 0.01 }),
  ];
  // only the sliders the chosen version uses are live
  const showUsed = () => {
    for (const b of chase) b.disabled = !chases();
    for (const b of catching) b.disabled = !catches();
  };
  showUsed();

  const page = pane.addFolder({ title: 'page' });
  page.addBinding(config, 'seed', { min: 1, max: 9999, step: 1 });
  page.addBinding(config, 'cells', { min: 40, max: 480, step: 1 });
  page.addBinding(config, 'directions', { options: { 'eight ways': 8, 'square grid': 4 } });
  page.addBinding(config, 'weight', { min: 0.15, max: 0.7, step: 0.01 });
  page.addBinding(config, 'glow', { min: 0, max: 30, step: 0.5 });
  page.addBinding(config, 'quiet', { label: 'quiet late lines', min: 0, max: 1, step: 0.01 });
  page.addBinding(config, 'margin', { min: 0, max: 0.2, step: 0.005 });
  page.addBinding(config, 'paletteSeed', { label: 'colours', min: 1, max: 999, step: 1 });

  const flock = pane.addFolder({ title: 'flocking' });
  flock.addBinding(config, 'flocks', { min: 1, max: 120, step: 1 });
  flock.addBinding(config, 'size', { min: 1, max: 200, step: 1 });
  flock.addBinding(config, 'separation', { min: 0, max: 2, step: 0.01 });
  flock.addBinding(config, 'alignment', { min: 0, max: 2, step: 0.01 });
  flock.addBinding(config, 'cohesion', { min: 0, max: 2, step: 0.01 });
  flock.addBinding(config, 'turning', { min: 0.02, max: 1, step: 0.01 });
  flock.addBinding(config, 'reach', { min: 2, max: 14, step: 1 });
  flock.addBinding(config, 'personal', { label: 'personal space', min: 1, max: 8, step: 0.1 });
  flock.addBinding(config, 'wander', { min: 0, max: 0.6, step: 0.01 });
  flock.addBinding(config, 'wake', { min: 0, max: 3, step: 0.01 });
  flock.addBinding(config, 'wakeLength', { label: 'wake length', min: 1, max: 400, step: 1 });

  const nalee = pane.addFolder({ title: 'nalee' });
  nalee.addBinding(config, 'walls', { min: 0, max: 2, step: 0.01 });
  nalee.addBinding(config, 'hug', { min: 0, max: 2, step: 0.01 });
  nalee.addBinding(config, 'recruit', { min: 0, max: 1, step: 0.01 });
  nalee.addBinding(config, 'settle', { min: 0.005, max: 1, step: 0.005 });
  nalee.addBinding(config, 'stub', { min: 0, max: 60, step: 1 });

  const reroll = (title: string, key: 'seed' | 'paletteSeed', max: number) =>
    pane.addButton({ title }).on('click', () => {
      config[key] = 1 + Math.floor(Math.random() * max);
      pane.refresh();
    });
  reroll('New flocks', 'seed', 9999);
  reroll('New colours', 'paletteSeed', 999);

  pane.on('change', () => {
    showUsed();
    onChange();
  });
  return pane;
}

export const settings: SketchSettings = {
  mode: 'webgpu',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 16_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch, settings);
