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
  createTarget,
  cylinder,
  hexColor,
  present,
  project,
  rgb,
  shadeEdges,
  sphere,
} from '../../../pixel-engine';
import type { Color, Vec3 } from '../../../pixel-engine';
import { simulateNalee3d } from '../nalee-3d';
import type { Lattice, Node3, Walker3 } from '../nalee-3d';

/**
 * 3D Nalee walkers drawn as pipes, after the Windows "3D Pipes" screensaver.
 *
 * Each walker is one pipe in one colour: each straight run is one analytic
 * cylinder, with a ball the same radius as the pipe at every turn, at the
 * start, at the growing tip and on lone cells, so every turn reads as a smooth
 * rounded elbow and every end is rounded. The cube turns slowly about its vertical axis under the
 * engine's fixed isometric camera and light. Everything is rasterised by the
 * pixel engine into a small depth-buffered buffer, edge-shaded from the depth
 * buffer so overlapping pipes separate, then scaled up by a whole-number factor
 * with nearest-neighbour sampling.
 *
 * The lattice is a 16-cell cube in a 360² buffer at 3×, cropped in so the cube
 * fills the frame: each pipe is about 13 buffer pixels across, and the chunky
 * 3×3 pixels are the point.
 *
 * Loop: grow (0 → GROW), hold (→ HOLD), then a top-down Bayer-threshold
 * dissolve in the low-resolution buffer, so playhead 0 is an empty ground again.
 * The spin runs through all three.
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
/** Lattice cells along x, y and z. */
const CELLS: [number, number, number] = [16, 16, 16];
/**
 * Buffer pixels per lattice cell: cropped in so the cube covers the canvas.
 * The silhouette of the lattice (cell centres, ±7.5 cells round the middle)
 * contains a centred square of half-side 7.32 cells at its worst angle, 57.7°
 * off the lattice axes (convex hull of the eight projected corners, swept
 * over every angle), so 180 / 7.32 = 24.6 is the smallest scale at which no
 * ground shows beyond the cube at any point of the spin. The cube's outer
 * parts are cut off by the canvas edge.
 */
const CELL_SCALE = 24.6;
/**
 * Thin enough that every pipe keeps a dark gap round it. Parallel neighbours
 * stacked in z sit 0.78 cells apart on screen (~6 buffer px of ground between
 * them); even the closest pair (0.63 cells apart) keeps ~2 px.
 */
const PIPE_RADIUS = 0.27;
/**
 * Walkers that start at once. Fill is the whole lattice: when every walker is
 * boxed in, one respawns on a free cell, so pockets the first wave sealed off
 * still get a pipe (a lone cell is a single ball). Scaled with the cell count:
 * 40 per 1089 cells before, so ~150 for 4096.
 */
const WALKERS = 150;

/**
 * Growth clock: how much weight the step count gets against the amount of pipe
 * laid. A full lattice lays ~90% of its pipe in the first tenth of the steps,
 * then refills sealed pockets one walker at a time; a pure step clock rushes
 * the burst and stalls on the tail, a pure pipe clock hides the tail entirely.
 */
const STEP_WEIGHT = 0.5;

/**
 * Turns about the vertical axis over one loop: half a turn in 12 s, 15° a
 * second. The loop ends on empty ground, so it need not be a whole turn.
 */
const SPIN = 0.5;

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
 * Render-only override: `VITE_PIPES_SEED=<seed>` pins the seed (pipes and
 * palette), so before/after renders can compare the same cube.
 */
const frozenSeed: string | undefined = import.meta.env.VITE_PIPES_SEED || undefined;

type Pipe = {
  color: Color;
  /** Lattice cells in world space, centred on the origin. */
  points: Vec3[];
  /** Global step each point was laid at. */
  steps: number[];
};

/**
 * One primitive to draw this frame, in rotated world space: a cylinder from a
 * to b, or a ball at a (b === a).
 */
type Stroke = { a: Vec3; b: Vec3; color: Color; depth: number; ball: boolean };

const toWorld = (n: Node3): Vec3 => [
  n.x - (CELLS[0] - 1) / 2,
  n.y - (CELLS[1] - 1) / 2,
  n.z - (CELLS[2] - 1) / 2,
];

function toPipe(walker: Walker3, lattice: Lattice, color: Color): Pipe {
  const points = walker.path.map((i) => toWorld(lattice.nodes[i]));
  return { color, points, steps: walker.steps };
}

export const sketch = ({ wrap, context, canvas, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => { props.exportFrame(); });

  const seed = frozenSeed ?? Random.getRandomSeed();
  console.log('pipes-3d seed', seed);
  const rng = Random.createRandom(seed);
  const { bgHex, fgHex } = pickPalette(rng);

  const system = simulateNalee3d(CELLS, { seed, fill: 1, walkerCount: WALKERS });
  const colors = fgHex.map(hexColor);
  const pipes = system.walkers.map((w) => toPipe(w, system.lattice, rng.pick(colors)));
  const totalSteps = system.totalSteps;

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

  const bgColor = hexColor(bgHex);
  const bg = rgb(bgColor[0], bgColor[1], bgColor[2]);
  const buffer = document.createElement('canvas');
  const target = createTarget({
    width: BUFFER,
    height: BUFFER,
    scale: CELL_SCALE,
    originX: BUFFER / 2,
    originY: BUFFER / 2,
    canvas: buffer,
  });
  canvas.style.imageRendering = 'pixelated';

  /**
   * Strokes laid by fractional global step `upTo`, rotated by `angle` about the
   * vertical axis; the newest segment grows in. Collinear segments merge into
   * one cylinder per straight run; balls go where a run starts or ends (the
   * pipe's start, each turn, the tip), so a lone cell is just its ball.
   */
  function strokes(upTo: number, angle: number): Stroke[] {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const rotate = (p: Vec3): Vec3 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
    const out: Stroke[] = [];
    const add = (a: Vec3, b: Vec3, color: Color, ball: boolean) =>
      out.push({ a, b, color, ball, depth: project(target, ...a).d + project(target, ...b).d });
    for (const { points, steps, color } of pipes) {
      if (steps[0] >= upTo) continue;
      // a ball where the pipe starts, like the screensaver's
      let runStart = rotate(points[0]);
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
        end = rotate([
          p[0] + (q[0] - p[0]) * grown,
          p[1] + (q[1] - p[1]) * grown,
          p[2] + (q[2] - p[2]) * grown,
        ]);
      }
      // the last run, and a ball on the tip (or the finished pipe's end)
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
   * is off the buffer. Exact (the frame is byte-identical with or without it)
   * because the box covers every pixel `cylinder` or `sphere` could touch.
   * Still worth it with cylinders: drawn front to back, a hold frame takes
   * ~11 ms in headless Chromium with the cull and ~18 ms without.
   */
  function hidden({ a, b }: Stroke): boolean {
    const { width: W, height: H, zb } = target;
    const pa = project(target, ...a);
    const pb = project(target, ...b);
    const rp = PIPE_RADIUS * CELL_SCALE + 1;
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
  function drawPipes(upTo: number, angle: number) {
    const list = strokes(upTo, angle).sort((p, q) => q.depth - p.depth);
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

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    const t = frozenPlayhead ?? playhead;
    const growth = Math.min(1, t / GROW);

    // the cube moves every frame, so every frame is a full redraw
    clear(target, bg);
    drawPipes(stepAt(growth), t * SPIN * Math.PI * 2);
    shadeEdges(target);
    if (t > HOLD) dissolve((t - HOLD) / (1 - HOLD));
    present(target);

    context.imageSmoothingEnabled = false;
    context.drawImage(buffer, 0, 0, width, height);
  };
};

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
