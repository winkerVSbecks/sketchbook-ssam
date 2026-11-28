import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { clampRgb, formatHex, oklch, parse } from 'culori';
import { logColors } from '../../../colors';
import { palettes as albersPalettes } from '../../../colors/auto-albers';
import { clrs } from '../../../colors/clrs';
import { palettes as mindfulPalettes } from '../../../colors/mindful-palettes';
import {
  bayerAt,
  clear,
  COS,
  createTarget,
  cylinder,
  hexColor,
  present,
  project,
  R2,
  rgb,
  shadeEdges,
  SIN,
  sphere,
} from '../../../pixel-engine';
import type { Color, Vec3 } from '../../../pixel-engine';
import { DIRECTIONS, simulateNalee3d } from '../nalee-3d';
import type { Lattice, Node3, SteerContext, Walker3 } from '../nalee-3d';

/**
 * Nalee pipes over a layered-noise landscape, after Matt DesLauriers' Serac:
 * strokes trace a 3D terrain along its slope and hide behind its hills.
 *
 * A height field is summed from three seeded noise layers (broad hills, ridged
 * mid-scale ridges, fine detail) plus a few emphasised peaks, then quantised to
 * whole lattice levels. The lattice is only the terrain's skin: the top cell of
 * every column, plus the riser cells down to its lowest neighbour's top, so the
 * skin is six-connected and a walker can climb or drop a step. Walkers are
 * steered (nalee-3d `steer`) along the slope, each one either up or down it,
 * easing into a gentle noise flow field where the ground is nearly flat.
 *
 * Each pipe takes the colour of the noise layer that dominates the height where
 * it starts: the layer whose signed term in the height sum has the largest
 * magnitude there.
 *
 * Fixed isometric view, the whole landscape in frame with a small margin. The
 * pixel engine draws cylinders and ball joints into a 360² depth-buffered
 * buffer shown at 3× with nearest-neighbour sampling; the depth buffer hides
 * pipes behind nearer hills.
 *
 * Loop: grow (0 → GROW), hold (→ HOLD), then a top-down Bayer-threshold
 * dissolve, so playhead 0 is an empty ground again. Nothing moves once grown,
 * so the finished frame is cached for hold and dissolve.
 */

/** Every palette `randomPalette()` draws from: clrs, auto-albers and mindful. */
const PALETTES = [...clrs, ...albersPalettes, ...mindfulPalettes];

/**
 * The palettes mix hex, `rgb()`, `oklab()` and `oklch()`; the pixel engine
 * reads hex only, so each entry is parsed and clamped into sRGB.
 */
const toHex = (css: string): string => formatHex(clampRgb(parse(css)!));
const lightness = (hex: string): number => oklch(hex)!.l;

/** A palette picked with the seeded stream; the darkest entry (OKLCH L) is the ground. */
function pickPalette(rng: typeof Random): { bgHex: string; fgHex: string[] } {
  const palette: string[] = rng.pick(PALETTES);
  const hexes = palette.map(toHex);
  const bgHex = [...hexes].sort((a, b) => lightness(a) - lightness(b))[0];
  const bgIndex = hexes.indexOf(bgHex);
  const fgHex = hexes.filter((_, i) => i !== bgIndex);
  logColors([bgHex, ...fgHex]);
  return { bgHex, fgHex };
}

const SIZE = 1080;
/** Canvas pixels per buffer pixel. */
const PIXEL = 3;
const BUFFER = SIZE / PIXEL;
/** Columns along x and y of the ground plane. */
const GRID = 28;
/** Height levels: the lattice is GRID × GRID × LEVELS. */
const LEVELS = 12;
/** Share of the buffer left empty on each side of the landscape's bounds. */
const MARGIN = 0.05;
const PIPE_RADIUS = 0.27;

/** One octave of the height field; its term is `amp × n(x·freq, y·freq)`, n in [-1, 1]. */
type NoiseLayer = {
  name: string;
  /** Cycles per lattice cell. */
  freq: number;
  amp: number;
  /** Ridged: 1 − 2|n|, sharp crests along the noise's zero lines. */
  ridged: boolean;
  /** Noise-space offset so layers sharing the seeded noise don't correlate. */
  offset: number;
};

type PeakLayer = {
  name: string;
  count: number;
  /** Gaussian radius in cells. */
  radius: number;
  amp: number;
  /** Peaks keep this many cells away from the edge. */
  inset: number;
};

/**
 * The terrain recipe. The layers are summed in height units, then the total is
 * stretched to the LEVELS lattice levels. Layer order is colour order: layer i
 * takes pipe colour i (wrapping when the palette has fewer).
 */
const TERRAIN: { layers: NoiseLayer[]; peaks: PeakLayer } = {
  layers: [
    { name: 'hills', freq: 0.045, amp: 1, ridged: false, offset: 0 },
    { name: 'ridges', freq: 0.09, amp: 0.35, ridged: true, offset: 37.1 },
    { name: 'detail', freq: 0.22, amp: 0.14, ridged: false, offset: 71.3 },
  ],
  peaks: { name: 'peaks', count: 3, radius: 3.2, amp: 0.9, inset: 5 },
};

/** Steering: how walkers read the slope. */
const STEER = {
  /** Share of walkers that climb; the rest descend. */
  uphill: 0.5,
  /** Gradient (levels per cell) at which the slope fully takes over from the flow field. */
  flat: 0.35,
  /** Flow-field frequency (cycles per cell). */
  flowFreq: 0.04,
  /** Bonus for carrying straight on, so runs are long enough to read as cylinders. */
  straight: 0.1,
  /** Random jitter added to every weight, from the system's seeded stream. */
  jitter: 0.1,
};

/** Walkers that start at once; fill is the whole skin, pockets refill by respawn. */
const WALKERS = 40;

/**
 * Growth clock: how much weight the step count gets against the amount of pipe
 * laid. A pure step clock rushes the opening burst and stalls on the refill
 * tail; a pure pipe clock hides the tail entirely.
 */
const STEP_WEIGHT = 0.5;

/** Loop phases as fractions of the playhead. */
const GROW = 0.62;
const HOLD = 0.76;

/**
 * Render-only override: `VITE_PIPES_PLAYHEAD=0.7 npm run cloud:render -- …`
 * freezes the loop at that playhead so a specific phase can be exported.
 */
const frozenPlayhead: number | null = import.meta.env.VITE_PIPES_PLAYHEAD
  ? Number(import.meta.env.VITE_PIPES_PLAYHEAD)
  : null;

/**
 * Render-only override: `VITE_PIPES_SEED=<seed>` pins the seed (terrain, pipes
 * and palette), so renders can compare the same landscape.
 */
const frozenSeed: string | undefined = import.meta.env.VITE_PIPES_SEED || undefined;

type Terrain = {
  /** Continuous height in lattice levels, per column (x + GRID × y). */
  height: Float32Array;
  /** Quantised top level per column. */
  top: Int32Array;
  /** Index into [...layers, peaks] of the term with the largest |term|, per column. */
  dominant: Uint8Array;
  /** Height gradient in levels per cell, per column. */
  gx: Float32Array;
  gy: Float32Array;
};

type Pipe = {
  color: Color;
  /** Lattice cells in world space, centred on the origin. */
  points: Vec3[];
  /** Global step each point was laid at. */
  steps: number[];
};

/** One primitive to draw: a cylinder from a to b, or a ball at a (b === a). */
type Stroke = { a: Vec3; b: Vec3; color: Color; depth: number; ball: boolean };

type Frame = { scale: number; originX: number; originY: number };

export const sketch = ({ wrap, context, canvas, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => { props.exportFrame(); });

  const seed = frozenSeed ?? Random.getRandomSeed();
  console.log('serac-pipes seed', seed);
  const rng = Random.createRandom(seed);
  const { bgHex, fgHex } = pickPalette(rng);

  const terrain = buildTerrain(rng);
  const flowAngle = (x: number, y: number): number =>
    rng.noise2D(x + 113.7, y + 113.7, STEER.flowFreq) * Math.PI;

  /**
   * Walker id → +1 (climbs) or −1 (descends), drawn on its first step and
   * flipped at a local extreme, so a climber that tops out comes back down the
   * other side and a descender that bottoms out climbs again.
   */
  const heading = new Map<number, number>();
  function steer({ walker, node, previous, random }: SteerContext): number[] {
    if (!heading.has(walker.id)) heading.set(walker.id, random.value() < STEER.uphill ? 1 : -1);
    let sign = heading.get(walker.id)!;
    if (isExtreme(terrain, node.x, node.y, sign)) {
      sign = -sign;
      heading.set(walker.id, sign);
    }
    const c = node.x + GRID * node.y;
    const gx = terrain.gx[c];
    const gy = terrain.gy[c];
    const mag = Math.hypot(gx, gy);
    // slope takes over from the flow field as the ground steepens
    const slope = smoothstep(0, STEER.flat, mag);
    const a = flowAngle(node.x, node.y);
    const fx = Math.cos(a);
    const fy = Math.sin(a);
    return DIRECTIONS.map((d) => {
      // a vertical step is always up or down the slope (it's a riser); a
      // horizontal one is weighted by cos·|cos| to its angle with the
      // gradient, which favours the axis nearest the fall line
      const cos = (d.x * gx + d.y * gy) / (mag || 1);
      const along = d.z !== 0 ? d.z : slope * cos * Math.abs(cos);
      let w = sign * along + (1 - slope) * (d.x * fx + d.y * fy);
      if (
        previous &&
        d.x === node.x - previous.x &&
        d.y === node.y - previous.y &&
        d.z === node.z - previous.z
      )
        w += STEER.straight;
      return w + random.value() * STEER.jitter;
    });
  }

  const system = simulateNalee3d(
    [GRID, GRID, LEVELS],
    { seed, fill: 1, walkerCount: WALKERS, steer },
    (x, y, z) => onSkin(terrain, x, y, z),
  );
  const { lattice } = system;

  const colors = fgHex.map(hexColor);
  const layerCount = TERRAIN.layers.length + 1;
  if (colors.length < layerCount)
    console.warn(`serac-pipes: ${colors.length} pipe colours for ${layerCount} layers, reused`);
  const pipes = system.walkers.map((w) => {
    const start = lattice.nodes[w.path[0]];
    const layer = terrain.dominant[start.x + GRID * start.y];
    return toPipe(w, lattice, colors[layer % colors.length]);
  });
  const totalSteps = system.totalSteps;
  console.log('serac-pipes skin cells', lattice.nodes.length, 'walkers', pipes.length);

  /**
   * `clock[s]` (0–1) is the growth fraction at which step s is complete: a mix of
   * s / totalSteps and the share of path entries laid by step s.
   */
  const laid = new Array<number>(totalSteps + 1).fill(0);
  for (const w of system.walkers) for (const s of w.steps) laid[s]++;
  const entries = laid.reduce((a, b) => a + b, 0);
  const clock = new Array<number>(totalSteps + 1);
  for (let s = 0, acc = 0; s <= totalSteps; s++) {
    acc += laid[s];
    clock[s] = s === 0 ? 0 : STEP_WEIGHT * (s / totalSteps) + (1 - STEP_WEIGHT) * (acc / entries);
  }

  /** Inverts `clock`: the fractional step reached at growth fraction g. */
  function stepAt(g: number): number {
    if (g <= 0) return 0;
    if (g >= 1) return totalSteps;
    let s = 0;
    while (clock[s + 1] < g) s++;
    return s + (g - clock[s]) / (clock[s + 1] - clock[s]);
  }

  const frame = fitFrame(lattice);
  const bgColor = hexColor(bgHex);
  const bg = rgb(bgColor[0], bgColor[1], bgColor[2]);
  const buffer = document.createElement('canvas');
  const target = createTarget({
    width: BUFFER,
    height: BUFFER,
    scale: frame.scale,
    originX: frame.originX,
    originY: frame.originY,
    canvas: buffer,
  });
  canvas.style.imageRendering = 'pixelated';

  /**
   * Strokes laid by fractional global step `upTo`; the newest segment grows in.
   * Collinear segments merge into one cylinder per straight run; balls go where
   * a run starts or ends (the pipe's start, each turn, the tip), so a lone cell
   * is just its ball.
   */
  function strokes(upTo: number): Stroke[] {
    const out: Stroke[] = [];
    const add = (a: Vec3, b: Vec3, color: Color, ball: boolean) =>
      out.push({ a, b, color, ball, depth: project(target, ...a).d + project(target, ...b).d });
    for (const { points, steps, color } of pipes) {
      if (steps[0] >= upTo) continue;
      let runStart = points[0];
      add(runStart, runStart, color, true);
      let end = runStart;
      for (let i = 1; i < points.length; i++) {
        // segment i is laid during step steps[i], i.e. over (steps[i] - 1, steps[i]]
        const grown = Math.min(1, upTo - (steps[i] - 1));
        if (grown <= 0) break;
        const p = points[i - 1];
        const q = points[i];
        // a turn at p: close the run there with a cylinder and an elbow ball
        if (i > 1) {
          const o = points[i - 2];
          const turn =
            q[0] - p[0] !== p[0] - o[0] ||
            q[1] - p[1] !== p[1] - o[1] ||
            q[2] - p[2] !== p[2] - o[2];
          if (turn) {
            add(runStart, end, color, false);
            add(end, end, color, true);
            runStart = end;
          }
        }
        end = [
          p[0] + (q[0] - p[0]) * grown,
          p[1] + (q[1] - p[1]) * grown,
          p[2] + (q[2] - p[2]) * grown,
        ];
      }
      if (end !== runStart) {
        add(runStart, end, color, false);
        add(end, end, color, true);
      }
    }
    return out;
  }

  /**
   * Occlusion cull: true when every depth-buffer pixel under the stroke's
   * screen box is already nearer than the stroke's nearest point, or the box
   * is off the buffer. Exact: the box covers every pixel `cylinder` or
   * `sphere` could touch.
   */
  function hidden({ a, b }: Stroke): boolean {
    const { width: W, height: H, zb } = target;
    const pa = project(target, ...a);
    const pb = project(target, ...b);
    const rp = PIPE_RADIUS * frame.scale + 1;
    const x0 = Math.max(0, Math.floor(Math.min(pa.sx, pb.sx) - rp));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(pa.sx, pb.sx) + rp));
    const y0 = Math.max(0, Math.floor(Math.min(pa.sy, pb.sy) - rp));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(pa.sy, pb.sy) + rp));
    const near = Math.max(pa.d, pb.d) + PIPE_RADIUS;
    for (let iy = y0; iy <= y1; iy++) {
      for (let ix = x0; ix <= x1; ix++) if (zb[iy * W + ix] < near) return false;
    }
    return true;
  }

  /** Draws the strokes nearest first, so the depth buffer can cull hidden ones. */
  function drawPipes(upTo: number) {
    const list = strokes(upTo).sort((p, q) => q.depth - p.depth);
    for (const stroke of list) {
      if (hidden(stroke)) continue;
      if (stroke.ball) sphere(target, ...stroke.a, PIPE_RADIUS, stroke.color);
      else cylinder(target, stroke.a, stroke.b, PIPE_RADIUS, stroke.color);
    }
  }

  /**
   * Bayer-threshold dissolve, swept top-down: a pixel goes back to the ground
   * once `amount` (0–1), less a lag that grows with its row, passes its Bayer
   * threshold. At 0 nothing is cleared; at 1 every pixel is.
   */
  function dissolve(amount: number) {
    const { width: W, height: H, pix } = target;
    for (let iy = 0; iy < H; iy++) {
      const k = amount * 1.4 - 0.4 * (iy / H);
      if (k <= 0) continue;
      for (let ix = 0; ix < W; ix++) {
        if (bayerAt(ix, iy) < k) pix[iy * W + ix] = bg;
      }
    }
  }

  /** The finished landscape, edge-shaded, kept for hold and dissolve. */
  let grown: Uint32Array | null = null;

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    const t = frozenPlayhead ?? playhead;

    if (t < GROW) {
      clear(target, bg);
      drawPipes(stepAt(t / GROW));
      shadeEdges(target);
    } else {
      if (!grown) {
        clear(target, bg);
        drawPipes(totalSteps);
        shadeEdges(target);
        grown = target.pix.slice();
      }
      target.pix.set(grown);
      if (t > HOLD) dissolve((t - HOLD) / (1 - HOLD));
    }
    present(target);

    context.imageSmoothingEnabled = false;
    context.drawImage(buffer, 0, 0, width, height);
  };
};

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The height field: each noise layer's term and the peaks' term per column,
 * summed and stretched to [0, LEVELS − 1]; `dominant` records the term with the
 * largest magnitude, the gradient is a central difference on the stretched field.
 */
function buildTerrain(rng: typeof Random): Terrain {
  const { layers, peaks } = TERRAIN;
  const n = GRID * GRID;
  const span = GRID - 1 - 2 * peaks.inset;
  const peakAt = Array.from({ length: peaks.count }, () => [
    peaks.inset + rng.value() * span,
    peaks.inset + rng.value() * span,
  ]);
  const raw = new Float32Array(n);
  const dominant = new Uint8Array(n);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const terms = layers.map((l) => {
        const v = rng.noise2D(x + l.offset, y + l.offset, l.freq);
        return l.amp * (l.ridged ? 1 - 2 * Math.abs(v) : v);
      });
      let bump = 0;
      for (const [px, py] of peakAt)
        bump += Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * peaks.radius ** 2));
      terms.push(peaks.amp * bump);
      let best = 0;
      for (let i = 1; i < terms.length; i++)
        if (Math.abs(terms[i]) > Math.abs(terms[best])) best = i;
      const c = x + GRID * y;
      raw[c] = terms.reduce((a, b) => a + b, 0);
      dominant[c] = best;
    }
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const h of raw) {
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  const height = raw.map((h) => ((h - lo) / (hi - lo || 1)) * (LEVELS - 1));
  const top = Int32Array.from(height, Math.round);
  const at = (x: number, y: number) =>
    height[Math.min(GRID - 1, Math.max(0, x)) + GRID * Math.min(GRID - 1, Math.max(0, y))];
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      gx[x + GRID * y] = (at(x + 1, y) - at(x - 1, y)) / 2;
      gy[x + GRID * y] = (at(x, y + 1) - at(x, y - 1)) / 2;
    }
  }
  return { height, top, dominant, gx, gy };
}

/**
 * The skin: a column's top cell, plus its riser down to the lowest in-bounds
 * neighbour's top. Going down to (not above) that top is what keeps the skin
 * six-connected: the lowest riser cell sits beside the neighbour's top cell.
 */
function onSkin(terrain: Terrain, x: number, y: number, z: number): boolean {
  const top = terrain.top[x + GRID * y];
  if (z > top) return false;
  let low = top;
  if (x > 0) low = Math.min(low, terrain.top[x - 1 + GRID * y]);
  if (x < GRID - 1) low = Math.min(low, terrain.top[x + 1 + GRID * y]);
  if (y > 0) low = Math.min(low, terrain.top[x + GRID * (y - 1)]);
  if (y < GRID - 1) low = Math.min(low, terrain.top[x + GRID * (y + 1)]);
  return z >= low;
}

/**
 * True when no in-bounds neighbour column lies further in the walker's
 * direction: a summit (or summit plateau) for a climber, a basin floor for a
 * descender.
 */
function isExtreme(terrain: Terrain, x: number, y: number, sign: number): boolean {
  const here = terrain.height[x + GRID * y] * sign;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
    if (terrain.height[nx + GRID * ny] * sign > here) return false;
  }
  return true;
}

const toWorld = (n: Node3): Vec3 => [
  n.x - (GRID - 1) / 2,
  n.y - (GRID - 1) / 2,
  n.z - (LEVELS - 1) / 2,
];

function toPipe(walker: Walker3, lattice: Lattice, color: Color): Pipe {
  const points = walker.path.map((i) => toWorld(lattice.nodes[i]));
  return { color, points, steps: walker.steps };
}

/**
 * Scale and origin that fit the projected skin (cell centres ± pipe radius)
 * into the buffer with MARGIN on each side, centred: the whole landscape in
 * frame, nothing clipped, never zoomed past it.
 */
function fitFrame(lattice: Lattice): Frame {
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const node of lattice.nodes) {
    const [x, y, z] = toWorld(node);
    const u = (x - y) / R2;
    const v = ((x + y) / R2) * SIN - z * COS;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  const room = BUFFER * (1 - 2 * MARGIN);
  const scale = Math.min(room / (u1 - u0 + 2 * PIPE_RADIUS), room / (v1 - v0 + 2 * PIPE_RADIUS));
  return {
    scale,
    originX: BUFFER / 2 - ((u0 + u1) / 2) * scale,
    originY: BUFFER / 2 - ((v0 + v1) / 2) * scale,
  };
}

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIZE, SIZE],
  // 1:1 so each buffer pixel is exactly PIXEL × PIXEL canvas pixels
  pixelRatio: 1,
  animate: true,
  duration: 12000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
};

ssam(sketch as Sketch<'2d'>, settings);
