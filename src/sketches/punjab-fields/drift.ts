/**
 * Camera drift: the view wanders over the land and breathes in and out, on a
 * loop that comes back to where it began.
 *
 * Each of three channels (pan x, pan y, zoom) reads its own seeded simplex
 * noise round a circle in noise space, at angle `playhead × 2π × speed`. A
 * circle ends where it starts, heading the same way, so the loop has no seam.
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
  /** How far the zoom breathes either way, as a share of the user's zoom. */
  zoomAmount: number;
  /** Loops per run of the sketch. */
  speed: number;
}

export const DRIFT_DEFAULTS: DriftParams = {
  drift: false,
  panAmount: 1 / 3,
  zoomAmount: 0.2,
  speed: 1,
};

/** The panel's ranges. */
export const DRIFT_RANGES = {
  panAmount: { min: 0, max: 1 },
  zoomAmount: { min: 0, max: 0.5 },
  speeds: [1, 2, 3],
};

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
export function createDrift(seed: string): (playhead: number, speed?: number) => DriftOffset {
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
  return (playhead, speed = 1) => {
    const angle = 2 * Math.PI * speed * playhead;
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
