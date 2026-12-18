/**
 * Camera drift: the view wanders over the land and breathes in and out, on a
 * loop that comes back to where it began.
 *
 * Each of three channels (pan x, pan y, zoom) reads its own seeded simplex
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

/** What the panel's camera folder sets. */
export interface DriftParams {
  drift: boolean;
  /** How far the middle wanders, as a share of the canvas on screen. */
  panAmount: number;
  /**
   * How far the zoom breathes either way: out to the user's zoom over
   * `1 + zoomAmount`, in to it times `1 + zoomAmount`. So 0.2 swings between
   * about 0.83 and 1.2 times it, and 1 between half and double.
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
  panAmount: 1 / 3,
  zoomAmount: 0.2,
  loopSeconds: 120,
};

/** The panel's ranges. Every loop length divides `RUN_SECONDS` exactly. */
export const DRIFT_RANGES = {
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
}

/** The drift for a seed: the same seed gives the same loop. */
export function createDrift(
  seed: string,
): (playhead: number, loops?: number, phase?: number) => DriftOffset {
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
 * ease into their limits.
 */
export function driftedView(
  centre: View,
  offset: DriftOffset,
  { panAmount, zoomAmount }: Pick<DriftParams, 'panAmount' | 'zoomAmount'>,
  { size, reach, zoomRange }: DriftLimits,
): View {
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
 * The widest the drift can show from where its pan is now: the drifted view at
 * its farthest out. Fills for it are built ahead, so a zoom out finds them ready.
 */
export function widestView(
  centre: View,
  offset: DriftOffset,
  params: Pick<DriftParams, 'panAmount' | 'zoomAmount'>,
  limits: DriftLimits,
): View {
  return driftedView(centre, { ...offset, zoom: -1 }, params, limits);
}
