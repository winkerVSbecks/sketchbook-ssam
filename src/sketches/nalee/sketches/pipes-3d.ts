import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { palettes } from '../../../colors/mindful-palettes';
import {
  bayerAt,
  capsule,
  clear,
  createTarget,
  hexColor,
  present,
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
 * Each walker is one pipe in one colour: straight runs are capsules, every turn
 * gets a ball joint the same radius as the pipe, so it reads as a smooth
 * rounded elbow. Everything is rasterised by the pixel engine into a small
 * depth-buffered buffer, edge-shaded from the depth buffer so overlapping pipes
 * separate, then scaled up by a whole-number factor with nearest-neighbour
 * sampling.
 *
 * The lattice is a 16-cell cube in a 360² buffer at 3×: each pipe is about
 * 9 buffer pixels across, so the shading ramp is coarse, but the chunky 3×3
 * pixels are the point.
 *
 * Loop: grow (0 → GROW), hold (→ HOLD), then a top-down Bayer-threshold
 * dissolve in the low-resolution buffer, so playhead 0 is an empty ground again.
 */

// The Nalee default set (#FFDE73 … #FFF5E0) with its ground #101019 last.
const naleePalette = palettes[1];
const bgHex = naleePalette[naleePalette.length - 1];
const fgHex = naleePalette.slice(0, -1);

const SIZE = 1080;
/** Canvas pixels per buffer pixel. */
const PIXEL = 3;
const BUFFER = SIZE / PIXEL;
/** Lattice cells along x, y and z. */
const CELLS: [number, number, number] = [16, 16, 16];
/**
 * Buffer pixels per lattice cell. The cube projects to 21.9 × 24.3 cells
 * (pipes included; 15√2 + 2r wide, 15(√2/4 + √3/2) + 2r tall), so 14 makes it
 * 306 × 340 px in 360: ~2.8% margin top and bottom, ~15% at the sides. A whole
 * number keeps the lattice spacing even at this coarse resolution.
 */
const CELL_SCALE = 14;
/**
 * Fat enough that the filled cube reads as solid. Parallel neighbours stacked in
 * z sit 0.78 cells apart on screen (~1.5 buffer px of ground between them at
 * this radius and scale); the closest pair (0.63 cells) just touch, and the
 * depth-edge shading draws the dark line that keeps them apart.
 */
const PIPE_RADIUS = 0.33;
/** Joints, start caps and lone balls match the pipe: elbows round off, no bulge. */
const JOINT_RADIUS = PIPE_RADIUS;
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

type Pipe = {
  color: Color;
  /** Lattice cells in world space, centred on the origin. */
  points: Vec3[];
  /** Global step each point was laid at. */
  steps: number[];
  /** `turn[i]` is true when the pipe changes direction at point i. */
  turn: boolean[];
};

const toWorld = (n: Node3): Vec3 => [
  n.x - (CELLS[0] - 1) / 2,
  n.y - (CELLS[1] - 1) / 2,
  n.z - (CELLS[2] - 1) / 2,
];

function toPipe(walker: Walker3, lattice: Lattice, color: Color): Pipe {
  const points = walker.path.map((i) => toWorld(lattice.nodes[i]));
  const turn = points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return false;
    const a = points[i - 1];
    const b = points[i + 1];
    // straight through only when the in and out steps are the same axis offset
    return b[0] - p[0] !== p[0] - a[0] || b[1] - p[1] !== p[1] - a[1] || b[2] - p[2] !== p[2] - a[2];
  });
  return { color, points, steps: walker.steps, turn };
}

export const sketch = ({ wrap, context, canvas, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => { props.exportFrame(); });

  const seed = Random.getRandomSeed();
  console.log('pipes-3d seed', seed);
  const rng = Random.createRandom(seed);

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

  const joint = (p: Vec3, color: Color) => sphere(target, p[0], p[1], p[2], JOINT_RADIUS, color);

  /** Draws every pipe laid by fractional global step `upTo`; the newest segment grows in. */
  function drawPipes(upTo: number) {
    for (const pipe of pipes) {
      const { points, steps, turn, color } = pipe;
      if (steps[0] >= upTo) continue;
      // a ball where the pipe starts, like the screensaver's
      joint(points[0], color);
      for (let i = 1; i < points.length; i++) {
        // segment i is laid during step steps[i], i.e. over (steps[i] - 1, steps[i]]
        const grown = Math.min(1, upTo - (steps[i] - 1));
        if (grown <= 0) break;
        const a = points[i - 1];
        const b = points[i];
        const end: Vec3 = [
          a[0] + (b[0] - a[0]) * grown,
          a[1] + (b[1] - a[1]) * grown,
          a[2] + (b[2] - a[2]) * grown,
        ];
        capsule(target, a, end, PIPE_RADIUS, PIPE_RADIUS, color);
        if (grown === 1 && turn[i]) joint(b, color);
      }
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

  /** The finished, edge-shaded lattice, cached on the first frame that reaches it. */
  let grown: Uint32Array | null = null;

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    const t = frozenPlayhead ?? playhead;
    const growth = Math.min(1, t / GROW);

    if (growth < 1 || !grown) {
      clear(target, bg);
      drawPipes(stepAt(growth));
      shadeEdges(target);
      // the full lattice never changes again this run: keep it for hold and dissolve
      if (growth === 1) grown = target.pix.slice();
    } else {
      target.pix.set(grown);
    }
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
