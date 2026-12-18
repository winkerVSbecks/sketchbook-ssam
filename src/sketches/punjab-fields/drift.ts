/**
 * Camera drift: the view moves over the land and its zoom pushes in and pulls
 * out, on a loop that comes back to where it began. Two moves:
 *
 * - `glide` (`createGlide`), the default: one steady aerial shot, a drone flying
 *   forward. The middle of the view goes straight up the screen at a constant
 *   speed for the whole loop, so the land slides down past it; it passes the
 *   user's own centre half-way, `pan amount` of the pan's whole span long. When
 *   the loop ends it starts again from the bottom: a plain cut, no fade. Its
 *   zoom is absolute, along one of the paths in `GLIDE_ZOOM` (push in 0.25 → 2 →
 *   1 → 0.25, pull out 2 → 0.25 → 1 → 2, out and in 1 → 0.25 → 2 → 1), each the
 *   same at both ends, so only the position changes across the cut. It takes
 *   nothing from the seed.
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

/** How the camera moves: one steady glide up the screen, or the noise wander. */
export type DriftMove = 'glide' | 'wander';
/** Which way the glide's zoom goes: see `GLIDE_ZOOM`. */
export type ZoomPath = 'pushIn' | 'pullOut' | 'outAndIn';

/** What the panel's camera folder sets. */
export interface DriftParams {
  drift: boolean;
  move: DriftMove;
  /** The glide's zoom path. */
  zoomPath: ZoomPath;
  /**
   * The wander: how far the middle wanders, as a share of the canvas on screen.
   * The glide: how far it flies, as a share of the whole span the pan reaches.
   */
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
  zoomPath: 'pushIn',
  panAmount: 1 / 3,
  zoomAmount: 0.2,
  loopSeconds: 120,
};

/** The panel's ranges. Every loop length divides `RUN_SECONDS` exactly. */
export const DRIFT_RANGES = {
  move: ['glide', 'wander'] as DriftMove[],
  /** The zoom paths, by the panel's labels. */
  zoomPath: { 'push in': 'pushIn', 'pull out': 'pullOut', 'out and in': 'outAndIn' } as Record<
    string,
    ZoomPath
  >,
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
   * glide's. Its `y` is then where it is on its flight, 1 at the bottom to -1
   * at the top, and `x` is 0 (`glideView`).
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

/**
 * The glide's zoom paths: at each share of the loop, the zoom it is at. Each
 * ends where it starts, so the loop's cut changes only the position. Varun's
 * push in is 0.25 → 2 → 1; its last leg back out to 0.25 is there to close it.
 */
export const GLIDE_ZOOM: Record<ZoomPath, { at: number; zoom: number }[]> = {
  pushIn: [
    { at: 0, zoom: 0.25 },
    { at: 0.6, zoom: 2 },
    { at: 0.88, zoom: 1 },
    { at: 1, zoom: 0.25 },
  ],
  pullOut: [
    { at: 0, zoom: 2 },
    { at: 0.6, zoom: 0.25 },
    { at: 0.88, zoom: 1 },
    { at: 1, zoom: 2 },
  ],
  outAndIn: [
    { at: 0, zoom: 1 },
    { at: 1 / 3, zoom: 0.25 },
    { at: 0.75, zoom: 2 },
    { at: 1, zoom: 1 },
  ],
};

/**
 * A zoom path's zoom at a turn of the loop (any real number; only the share past
 * the whole turns counts). Between waypoints it goes in log zoom along a cubic
 * whose slope at each waypoint is set the Fritsch–Butland way: 0 where the zoom
 * turns back (so the widest and closest are where the table says, never passed)
 * and the harmonic mean of the two legs' slopes where it carries on the same
 * way. So it never overshoots a waypoint, and its rate of change has no jump,
 * at the waypoints or across the seam.
 */
function zoomAlong(waypoints: { at: number; zoom: number }[]) {
  const points = waypoints.map(({ at, zoom }) => ({ at, log: Math.log(zoom) }));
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
}

const zoomPaths = Object.fromEntries(
  Object.entries(GLIDE_ZOOM).map(([name, waypoints]) => [name, zoomAlong(waypoints)]),
) as Record<ZoomPath, (turn: number) => number>;

/** The glide's zoom on a path at a turn of the loop. */
export const glideZoom = (path: ZoomPath, turn: number) => zoomPaths[path](turn);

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
 * The glide on a zoom path: once a loop the middle flies straight up the screen
 * at a constant speed, `y` from 1 (the bottom of its flight) to -1 (the top),
 * `x` held at 0; the zoom is `glideZoom`, as `fixedZoom`. The same for every
 * seed. At the turn of the loop it starts again from the bottom: a plain cut.
 */
export function createGlide(path: ZoomPath): DriftPath {
  return (playhead, loops = 1, phase = 0) => {
    const turn = loops * playhead + phase;
    const share = turn - Math.floor(turn);
    return { x: 0, y: 1 - 2 * share, zoom: 0, fixedZoom: glideZoom(path, turn) };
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

/** What the drift's size is set by. */
type DriftAmounts = Pick<DriftParams, 'panAmount' | 'zoomAmount'>;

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
 * ease into their limits. An offset with a `fixedZoom` is the glide's (`glideView`).
 */
export function driftedView(
  centre: View,
  offset: DriftOffset,
  { panAmount, zoomAmount }: DriftAmounts,
  { size, reach, zoomRange }: DriftLimits,
): View {
  if (offset.fixedZoom !== undefined) {
    return glideView(centre, { ...offset, fixedZoom: offset.fixedZoom }, panAmount, {
      reach,
      zoomRange,
    });
  }
  const logRange = { min: Math.log(zoomRange.min), max: Math.log(zoomRange.max) };
  const logZoom = Math.log(centre.zoom) + Math.log1p(zoomAmount) * offset.zoom;
  const zoom = Math.exp(
    softLimit(logZoom, logRange.min, logRange.max, LIMIT_KNEE * (logRange.max - logRange.min)),
  );
  const pan = (axis: 'x' | 'y', across: number, most: number) =>
    softLimit(
      centre.pan[axis] + (panAmount * across * offset[axis]) / centre.zoom,
      -most,
      most,
      LIMIT_KNEE * most,
    );
  return { pan: { x: pan('x', size.x, reach.x), y: pan('y', size.y, reach.y) }, zoom };
}

/**
 * The glide's view: its zoom as it is (its path already stays inside the limits
 * and must reach them, so it is not eased), and its middle on a straight
 * vertical flight `panAmount` of the pan's whole span long (at 1, from one limit
 * to the other), through the user's centre half-way; across it the middle stays
 * at the user's. Where the flight would pass a limit the whole of it slides back
 * inside, so it stays straight and keeps its speed.
 */
export function glideView(
  centre: View,
  { y, fixedZoom }: DriftOffset & { fixedZoom: number },
  panAmount: number,
  { reach, zoomRange }: Pick<DriftLimits, 'reach' | 'zoomRange'>,
): View {
  const half = Math.min(1, Math.max(0, panAmount)) * reach.y;
  const middle = Math.min(reach.y - half, Math.max(-reach.y + half, centre.pan.y));
  return {
    pan: {
      x: Math.min(reach.x, Math.max(-reach.x, centre.pan.x)),
      y: Math.min(reach.y, Math.max(-reach.y, middle + half * y)),
    },
    zoom: Math.min(zoomRange.max, Math.max(zoomRange.min, fixedZoom)),
  };
}

/**
 * The widest the drift can show from where its pan is at `offset`: the drifted
 * view at its farthest out. Fills for it are built ahead, so a zoom out finds
 * them ready.
 */
export function widestView(
  centre: View,
  offset: DriftOffset,
  params: DriftAmounts,
  limits: DriftLimits,
): View {
  return driftedView(centre, { ...offset, zoom: -1 }, params, limits);
}
