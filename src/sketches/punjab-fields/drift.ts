/**
 * Camera drift: the view moves over the land and its zoom pushes in and pulls
 * out, on a loop that comes back to where it began. Two moves:
 *
 * - `glide` (`createGlide`), the default: one steady aerial shot. The middle of
 *   the view travels once a loop round an ellipse twice as long as it is wide,
 *   its long axis along the lattice's roads, at a constant pace and always the
 *   same way round. Its zoom is absolute, off the waypoints in `GLIDE_ZOOM`:
 *   from the widest (0.25) a long slow push in to the closest (2), an ease back
 *   to 1, and a short smooth pull back out to 0.25 that closes the loop. The
 *   seed picks which way round it goes and where on the ellipse it starts.
 * - `wander` (`createDrift`): the seeded noise drift below.
 *
 * Both read the loop's turn `loops × playhead + phase`, so the timing, the loop
 * lengths and the phase carried over a change are the same for each.
 *
 * Each of the wander's three channels (pan x, pan y, zoom) reads its own seeded simplex
 * noise round a circle in noise space, at angle `2π × (loops × playhead + phase)`.
 * A circle ends where it starts, heading the same way, so the loop has no seam.
 * The run is `RUN_SECONDS` long and each loop length divides it exactly, so a
 * whole number of loops fits the run and the run's own loop closes them.
 * Changing the loop length part way picks a new `phase` (`phaseAfterChange`) so
 * the angle, and so the view, carries on from where it was; the run still
 * closes, since a whole number of loops still fits it.
 * The drift is an offset round the view the user has set (`View` from the pad,
 * slider and gestures), and the result eases into the pan and zoom limits
 * instead of stopping hard at them.
 */
import Random from 'canvas-sketch-util/random';
import type { Pt } from '../../ui';
import type { View } from './gestures';

/** How the camera moves: one steady glide round an ellipse, or the noise wander. */
export type DriftMove = 'glide' | 'wander';

/** What the panel's camera folder sets. */
export interface DriftParams {
  drift: boolean;
  move: DriftMove;
  /** How far the middle wanders, as a share of the canvas on screen. */
  panAmount: number;
  /**
   * How far the wander's zoom breathes either way: out to the user's zoom over
   * `1 + zoomAmount`, in to it times `1 + zoomAmount`. So 0.2 swings between
   * about 0.83 and 1.2 times it, and 1 between half and double. The glide's
   * zoom is absolute and takes no notice of it.
   */
  zoomAmount: number;
  /** Seconds one loop takes; one of `DRIFT_RANGES.loopSeconds`. */
  loopSeconds: number;
}

/** Length of the sketch's run (ssam's `duration`), in seconds: one loop of the slowest choice. */
export const RUN_SECONDS = 120;
/** With the grow-in on, the fields are finished this many seconds into the run and then hold. */
export const GROWN_SECONDS = 5.6;

export const DRIFT_DEFAULTS: DriftParams = {
  drift: false,
  move: 'glide',
  panAmount: 1 / 3,
  zoomAmount: 0.2,
  loopSeconds: 120,
};

/** The panel's ranges. Every loop length divides `RUN_SECONDS` exactly. */
export const DRIFT_RANGES = {
  move: ['glide', 'wander'] as DriftMove[],
  panAmount: { min: 0, max: 1 },
  zoomAmount: { min: 0, max: 1 },
  loopSeconds: [120, 60, 40, 20, 10],
};

/** How many loops of `loopSeconds` fit one run: a whole number, so the run's loop closes them. */
export function loopsPerRun(loopSeconds: number, runSeconds = RUN_SECONDS): number {
  return Math.max(1, Math.round(runSeconds / loopSeconds));
}

/**
 * The phase that keeps the drift where it is when the loop count changes from
 * `fromLoops` to `toLoops` at `playhead`: the angle before and after is the
 * same turn of the circle. Kept in 0 to 1.
 */
export function phaseAfterChange(
  playhead: number,
  fromLoops: number,
  fromPhase: number,
  toLoops: number,
): number {
  const turn = fromLoops * playhead + fromPhase - toLoops * playhead;
  return turn - Math.floor(turn);
}

/**
 * How grown the fields are at a playhead, 0 to 1: the grow-in takes
 * `GROWN_SECONDS` however long the run is, then holds finished.
 */
export function growthAt(playhead: number, runSeconds = RUN_SECONDS): number {
  return Math.min(1, (playhead * runSeconds) / GROWN_SECONDS);
}

/**
 * Radius of the circle in noise space. Larger wanders more within one loop;
 * about 1 is one or two slow sweeps each way.
 */
const NOISE_RADIUS = 0.9;
/**
 * Simplex noise round a circle seldom goes past about ±0.7; this brings its
 * swings up to about ±1, and `softLimit` keeps the rare overshoot within ±1.
 */
const NOISE_GAIN = 1.2;
/** Share of each limit's range over which the view eases into it. */
const LIMIT_KNEE = 0.15;

/** Where the drift is, each channel in -1 to 1. */
export interface DriftOffset {
  x: number;
  y: number;
  zoom: number;
  /**
   * A zoom to show as it is, whatever the user's zoom and `zoomAmount`: the
   * glide's. Its pan is then measured at zoom 1, not the user's.
   */
  fixedZoom?: number;
}

/** Where the drift is at a playhead, for `loops` loops a run, carried on by `phase`. */
export type DriftPath = (playhead: number, loops?: number, phase?: number) => DriftOffset;

/** The wander for a seed: the same seed gives the same loop. */
export function createDrift(seed: string): DriftPath {
  const channel = (name: string) => {
    const noise = Random.createRandom(`${seed}/drift/${name}`);
    return (angle: number) =>
      softLimit(
        NOISE_GAIN * noise.noise2D(NOISE_RADIUS * Math.cos(angle), NOISE_RADIUS * Math.sin(angle)),
        -1,
        1,
        0.2,
      );
  };
  const [x, y, zoom] = ['x', 'y', 'zoom'].map(channel);
  return (playhead, loops = 1, phase = 0) => {
    const angle = 2 * Math.PI * (loops * playhead + phase);
    return { x: x(angle), y: y(angle), zoom: zoom(angle) };
  };
}

/** The glide's ellipse: its short axis over its long one. */
export const GLIDE_ASPECT = 0.5;
/** Cosine terms kept of the ellipse's speed; they shrink by about a third each. */
const GLIDE_TERMS = 32;
/** Samples of the speed the terms are read from (spectrally exact for a smooth loop). */
const GLIDE_SAMPLES = 512;

/**
 * Arc length round the ellipse `(cos φ, b sin φ)` as a smooth function of φ, so
 * a constant pace can be had by solving for φ.
 * The speed `√(sin²φ + b² cos²φ)` is even and repeats every π, so it is a sum of
 * `cos 2kφ`; its integral, the arc length, is the mean speed times φ plus a sum
 * of `sin 2kφ`. `angleAt` inverts that by Newton's method from φ = the even
 * share of the turn, which is already close; three or four steps reach machine
 * precision, so the pace is constant and every derivative stays smooth.
 */
function ellipseArc(aspect: number) {
  const speed = (phi: number) => Math.hypot(Math.sin(phi), aspect * Math.cos(phi));
  const terms = Array.from({ length: GLIDE_TERMS + 1 }, (_, k) => {
    let sum = 0;
    for (let i = 0; i < GLIDE_SAMPLES; i++) {
      const phi = (2 * Math.PI * i) / GLIDE_SAMPLES;
      sum += speed(phi) * Math.cos(2 * k * phi);
    }
    return ((k === 0 ? 1 : 2) * sum) / GLIDE_SAMPLES;
  });
  const mean = terms[0];
  const arc = (phi: number) =>
    terms.reduce(
      (s, c, k) => (k === 0 ? s + c * phi : s + (c * Math.sin(2 * k * phi)) / (2 * k)),
      0,
    );
  return {
    /** The ellipse's angle that has gone `share` of the way round (any real number). */
    angleAt: (share: number) => {
      const target = mean * 2 * Math.PI * share;
      let phi = 2 * Math.PI * share;
      for (let i = 0; i < 6; i++) phi -= (arc(phi) - target) / speed(phi);
      return phi;
    },
  };
}

const glideArc = ellipseArc(GLIDE_ASPECT);

/**
 * The glide's zoom through one loop: at each share of the loop, the zoom it is
 * at. Varun's shot is 0.25 → 2 → 1; the last leg, 1 back out to 0.25, is only
 * there so the loop closes without a jump. The first and last must match.
 */
export const GLIDE_ZOOM: { at: number; zoom: number }[] = [
  { at: 0, zoom: 0.25 },
  { at: 0.6, zoom: 2 },
  { at: 0.88, zoom: 1 },
  { at: 1, zoom: 0.25 },
];

/**
 * The glide's zoom at a turn of the loop (any real number; only the share past
 * the whole turns counts). Between waypoints it goes in log zoom along a cubic
 * whose slope at each waypoint is set the Fritsch–Butland way: 0 where the zoom
 * turns back (so the widest and closest are where the table says, never passed)
 * and the harmonic mean of the two legs' slopes where it carries on the same
 * way. So it never overshoots a waypoint, and its rate of change has no jump,
 * at the waypoints or across the seam.
 */
export const glideZoom = (() => {
  const points = GLIDE_ZOOM.map(({ at, zoom }) => ({ at, log: Math.log(zoom) }));
  const legs = points.slice(1).map((b, i) => (b.log - points[i].log) / (b.at - points[i].at));
  // The loop wraps: the leg before the first waypoint is the last one.
  const slopes = points.map((_, i) => {
    const [before, after] = [legs[(i - 1 + legs.length) % legs.length], legs[i % legs.length]];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return (turn: number) => {
    const t = turn - Math.floor(turn);
    const i = Math.max(0, points.findIndex((p, j) => j > 0 && t <= p.at) - 1);
    const [a, b] = [points[i], points[i + 1]];
    const h = b.at - a.at;
    const u = (t - a.at) / h;
    const log =
      (2 * u ** 3 - 3 * u ** 2 + 1) * a.log +
      (u ** 3 - 2 * u ** 2 + u) * h * slopes[i] +
      (-2 * u ** 3 + 3 * u ** 2) * b.log +
      (u ** 3 - u ** 2) * h * slopes[i + 1];
    return Math.exp(log);
  };
})();

/**
 * Zooms the glide builds its lines for: each rung twice the last. The view's
 * zoom picks the nearest (in log), so the lines' spacing is never more than
 * about a fifth off what the zoom calls for, and widths always follow the zoom.
 */
export const GLIDE_STAGES = [0.25, 0.5, 1, 2];

/** The stage of `GLIDE_STAGES` nearest a zoom, in log. */
export const glideStage = (zoom: number) =>
  GLIDE_STAGES.reduce((best, stage) =>
    Math.abs(Math.log(stage / zoom)) < Math.abs(Math.log(best / zoom)) ? stage : best,
  );

/**
 * The glide for a seed: the middle goes once a loop round an ellipse, long axis
 * at `axis` radians (along the roads), at a constant pace, the same way round
 * throughout, x and y in -1 to 1 as the wander's are; the zoom is `glideZoom`,
 * absolute, as `fixedZoom`. The seed picks the way round and the starting place
 * on the ellipse.
 */
export function createGlide(seed: string, axis: number): DriftPath {
  const random = Random.createRandom(`${seed}/drift/glide`);
  const way = random.boolean() ? 1 : -1;
  const start = random.value();
  const [cos, sin] = [Math.cos(axis), Math.sin(axis)];
  return (playhead, loops = 1, phase = 0) => {
    const turn = loops * playhead + phase;
    const phi = glideArc.angleAt(start + way * turn);
    const [along, across] = [Math.cos(phi), GLIDE_ASPECT * Math.sin(phi)];
    return {
      x: along * cos - across * sin,
      y: along * sin + across * cos,
      zoom: 0,
      fixedZoom: glideZoom(turn),
    };
  };
}

/** Seconds a change of move takes to ease from the old path to the new. */
export const MOVE_BLEND_SECONDS = 3;

/**
 * The view `share` (0 to 1) of the way from one move's view to another's, along
 * a smoothstep (the zoom in log), so a change of move part way does not make
 * the view jump: both moves keep running while the sketch slides `share` up over
 * `MOVE_BLEND_SECONDS`.
 */
export function blendViews(from: View, to: View, share: number): View {
  const t = Math.min(1, Math.max(0, share));
  const w = t * t * (3 - 2 * t);
  const mix = (a: number, b: number) => a + (b - a) * w;
  return {
    pan: { x: mix(from.pan.x, to.pan.x), y: mix(from.pan.y, to.pan.y) },
    zoom: Math.exp(mix(Math.log(from.zoom), Math.log(to.zoom))),
  };
}

/**
 * `value` unchanged inside the limits less a knee; within the knee it bends
 * smoothly (same value and slope where it starts) towards the limit, which it
 * never passes.
 */
export function softLimit(value: number, lo: number, hi: number, knee: number): number {
  const k = Math.min(knee, (hi - lo) / 2);
  if (k <= 0) return Math.min(hi, Math.max(lo, value));
  if (value > hi - k) return hi - k + k * Math.tanh((value - (hi - k)) / k);
  if (value < lo + k) return lo + k - k * Math.tanh((lo + k - value) / k);
  return value;
}

interface DriftLimits {
  /** Canvas size, in canvas units. */
  size: Pt;
  /** How far the pan goes from 0 each way. */
  reach: Pt;
  zoomRange: { min: number; max: number };
}

/**
 * The view shown: the user's `centre` moved by the drift. The pan wanders by
 * `panAmount` of the canvas as it appears on screen, so it looks the same at any
 * zoom; the zoom breathes by `zoomAmount` either way, evenly in and out. Both
 * ease into their limits. An offset with a `fixedZoom` (the glide) shows that
 * zoom as it is, kept inside the limits but not eased (its path already stays
 * within them and must reach them), and its pan is measured at zoom 1.
 */
export function driftedView(
  centre: View,
  offset: DriftOffset,
  { panAmount, zoomAmount }: Pick<DriftParams, 'panAmount' | 'zoomAmount'>,
  { size, reach, zoomRange }: DriftLimits,
): View {
  const logRange = { min: Math.log(zoomRange.min), max: Math.log(zoomRange.max) };
  const logZoom = Math.log(centre.zoom) + Math.log1p(zoomAmount) * offset.zoom;
  const zoom =
    offset.fixedZoom !== undefined
      ? Math.min(zoomRange.max, Math.max(zoomRange.min, offset.fixedZoom))
      : Math.exp(
          softLimit(
            logZoom,
            logRange.min,
            logRange.max,
            LIMIT_KNEE * (logRange.max - logRange.min),
          ),
        );
  const scale = offset.fixedZoom !== undefined ? 1 : centre.zoom;
  const pan = (axis: 'x' | 'y', across: number, most: number) =>
    softLimit(
      centre.pan[axis] + (panAmount * across * offset[axis]) / scale,
      -most,
      most,
      LIMIT_KNEE * most,
    );
  return { pan: { x: pan('x', size.x, reach.x), y: pan('y', size.y, reach.y) }, zoom };
}

/**
 * The widest the drift can show from where its pan is at `offset`: the drifted
 * view at its farthest out. Fills for it are built ahead, so a zoom out finds
 * them ready; the sketch passes the offset a little ahead on the path, so land
 * the camera is heading for is ready too.
 */
export function widestView(
  centre: View,
  offset: DriftOffset,
  params: Pick<DriftParams, 'panAmount' | 'zoomAmount'>,
  limits: DriftLimits,
): View {
  return driftedView(centre, { ...offset, zoom: -1 }, params, limits);
}
