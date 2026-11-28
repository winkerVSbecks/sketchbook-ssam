/**
 * Types for the 3D Nalee walker system: walkers that step through a lattice of
 * cells along the six axis directions, never entering an occupied cell.
 * Pure logic — nothing here draws.
 */

export interface Coord3 {
  x: number;
  y: number;
  z: number;
}

/** A lattice cell. `index` is its slot in `Lattice.nodes` and the typed arrays. */
export interface Node3 extends Coord3 {
  index: number;
}

/** The six axis directions as unit offsets. */
export type Axis = 'x' | 'y' | 'z';
export type Direction3 = Coord3;

/** Seeded random source; `canvas-sketch-util/random` and its `createRandom()` instances fit. */
export interface Rng {
  value(): number;
  pick<T>(items: T[]): T;
  getSeed(): string | number | undefined;
}

/**
 * How a walker chooses its next cell:
 * - `axis`: prefers one direction along `axis`, bounces once to the opposite
 *   direction when blocked, else picks any free neighbour (the 2D "prefer
 *   horizontal / vertical" walkers, with z added).
 * - `squiggly`: picks any free neighbour every step.
 */
export type WalkerKind = 'axis' | 'squiggly';

export interface Walker3 {
  id: number;
  kind: WalkerKind;
  /** Preferred axis for `axis` walkers; `null` for `squiggly`. */
  axis: Axis | null;
  /** +1 or -1 along `axis`; flips when the walker bounces. */
  sign: 1 | -1;
  state: 'alive' | 'dead';
  /** Ordered cell indices into `Lattice.nodes`; `path[0]` is the spawn cell. */
  path: number[];
  /**
   * Global step at which each `path` entry was laid: `steps[0]` is the spawn
   * step and `steps[i]` (i ≥ 1) is when the segment `path[i-1] → path[i]` was laid.
   */
  steps: number[];
}

/** One laid segment, for animating growth. */
export interface Segment3 {
  walker: number;
  from: Node3;
  to: Node3;
  step: number;
}

export interface Nalee3dConfig {
  /** Walkers spawned at the start. Default 8. */
  walkerCount?: number;
  /** Walkers spawned each time every active walker has died. Default 1. */
  respawnCount?: number;
  /**
   * Stop once this fraction of the lattice is occupied (0–1). Default 0.3 —
   * a sparse tangle rather than a packed lattice.
   */
  fill?: number;
  /** Leave out squiggly walkers (only axis-preferring ones). Default false. */
  flat?: boolean;
  /** Seed for a private random stream. Omit to use the global `canvas-sketch-util/random`. */
  seed?: string | number;
  /** Supply a random source directly (wins over `seed`). */
  random?: Rng;
  /** Hard cap on global steps, as a safety net. Default: lattice size × 4. */
  maxSteps?: number;
  /**
   * Optional direction preference. When set, it replaces the walker kinds'
   * built-in choice for every walker: each step the walker takes its free
   * neighbour with the highest weight. Omit it and runs are unchanged.
   */
  steer?: Steer3;
}

/** What a steering function sees for one walker's step. */
export interface SteerContext {
  walker: Walker3;
  /** The walker's current cell (`walker.path` tail). */
  node: Node3;
  /** The cell it came from, or `null` on its first step. */
  previous: Node3 | null;
  /** Global step being laid (1-based). */
  step: number;
  /** The system's seeded stream: use it for any jitter so seeds stay repeatable. */
  random: Rng;
}

/**
 * Returns one weight per direction, in `DIRECTIONS` order
 * (+x, -x, +y, -y, +z, -z). Higher is preferred; only free neighbours compete,
 * so a weight never forbids a move (a walker dies only when boxed in). Ties are
 * broken with the system's seeded stream; NaN counts as -Infinity.
 */
export type Steer3 = (ctx: SteerContext) => ArrayLike<number>;
