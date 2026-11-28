import Random from 'canvas-sketch-util/random';
import { createLattice, occupy, resetLattice } from './lattice';
import type { Lattice, LatticeMask } from './lattice';
import { chooseNext, chooseSteered, makeWalker3 } from './walker';
import type { Nalee3dConfig, Rng, Segment3, Walker3 } from './types';

export interface Nalee3dSystem {
  lattice: Lattice;
  walkers: Walker3[];
  random: Rng;
  /** Number of occupied cells at which the run stops. */
  target: number;
  /** Global step counter; the last laid segment has `step === totalSteps`. */
  readonly totalSteps: number;
  readonly complete: boolean;
  /** Fraction of the lattice occupied. */
  readonly fill: number;
  /** Advances every alive walker by one cell, respawning when all are dead. */
  tick(): void;
  /** Ticks until the fill target is reached or nothing can move. */
  run(): Nalee3dSystem;
  /** Clears the lattice and walkers and spawns the initial walkers again. */
  reset(): void;
}

/**
 * The 3D counterpart of `createNaleeSystem`, minus drawing. Walkers start on
 * random free cells and step one cell along one axis per global step. When
 * every walker has died, `respawnCount` new ones appear on random free cells.
 * The run stops the moment `fill` of the lattice is occupied (checked after
 * every cell, so the stop is exact), when no free cell is left, or at `maxSteps`.
 * With `config.steer`, every walker takes its highest-weighted free neighbour
 * instead of following its kind; without it, runs are unchanged.
 */
export function createNalee3dSystem(lattice: Lattice, config: Nalee3dConfig = {}): Nalee3dSystem {
  const walkerCount = config.walkerCount ?? 8;
  const respawnCount = config.respawnCount ?? 1;
  const fill = Math.min(1, Math.max(0, config.fill ?? 0.3));
  const flat = config.flat ?? false;
  const random: Rng =
    config.random ?? (config.seed !== undefined ? Random.createRandom(config.seed) : Random);
  const total = lattice.nodes.length;
  const target = Math.ceil(fill * total);
  const maxSteps = config.maxSteps ?? total * 4;
  const steer = config.steer;

  let walkers: Walker3[] = [];
  let step = 0;
  let complete = false;

  const reached = () => lattice.occupiedCount >= target || lattice.free.length === 0;

  function spawn() {
    if (lattice.free.length === 0 || reached()) return;
    const start = random.pick(lattice.free);
    const walker = makeWalker3(walkers.length, start, step, random, flat);
    occupy(lattice, start, walker.id);
    walkers.push(walker);
  }

  function spawnInitial() {
    for (let i = 0; i < walkerCount; i++) spawn();
    complete = reached();
  }

  function tick() {
    if (complete) return;
    step++;

    let alive = 0;
    for (const walker of walkers) {
      if (walker.state !== 'alive') continue;
      const next = steer
        ? chooseSteered(walker, lattice, random, steer, step)
        : chooseNext(walker, lattice, random);
      if (next < 0) {
        walker.state = 'dead';
        continue;
      }
      occupy(lattice, next, walker.id);
      walker.path.push(next);
      walker.steps.push(step);
      alive++;
      if (reached()) {
        complete = true;
        return;
      }
    }

    if (alive === 0) {
      for (let i = 0; i < respawnCount; i++) spawn();
    }
    if (reached() || step >= maxSteps) complete = true;
  }

  const system: Nalee3dSystem = {
    lattice,
    get walkers() {
      return walkers;
    },
    random,
    target,
    get totalSteps() {
      return step;
    },
    get complete() {
      return complete;
    },
    get fill() {
      return total === 0 ? 0 : lattice.occupiedCount / total;
    },
    tick,
    run() {
      while (!complete) tick();
      return system;
    },
    reset() {
      resetLattice(lattice);
      walkers = [];
      step = 0;
      complete = false;
      spawnInitial();
    },
  };

  spawnInitial();
  return system;
}

/** Convenience: build an `nx × ny × nz` lattice (optionally masked) and run it to completion. */
export function simulateNalee3d(
  size: [number, number, number],
  config: Nalee3dConfig = {},
  mask?: LatticeMask,
): Nalee3dSystem {
  return createNalee3dSystem(createLattice(size[0], size[1], size[2], mask), config).run();
}

/** A walker's laid segments in order, each tagged with the global step it was laid at. */
export function walkerSegments(walker: Walker3, lattice: Lattice): Segment3[] {
  const out: Segment3[] = [];
  for (let i = 1; i < walker.path.length; i++) {
    out.push({
      walker: walker.id,
      from: lattice.nodes[walker.path[i - 1]],
      to: lattice.nodes[walker.path[i]],
      step: walker.steps[i],
    });
  }
  return out;
}

/** Every walker's path cut to the cells laid by global step `upTo` (inclusive), for growth animation. */
export function pathsAtStep(walkers: Walker3[], upTo: number): number[][] {
  return walkers
    .filter((w) => w.steps[0] <= upTo)
    .map((w) => {
      let end = 1;
      while (end < w.steps.length && w.steps[end] <= upTo) end++;
      return w.path.slice(0, end);
    });
}
