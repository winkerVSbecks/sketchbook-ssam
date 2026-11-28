import { freeNeighbours, isFree, neighbour } from './lattice';
import type { Lattice } from './lattice';
import type { Axis, Rng, Walker3, WalkerKind } from './types';

const AXES: Axis[] = ['x', 'y', 'z'];

const unit = (axis: Axis, sign: 1 | -1) => ({
  x: axis === 'x' ? sign : 0,
  y: axis === 'y' ? sign : 0,
  z: axis === 'z' ? sign : 0,
});

/**
 * A walker on `start` (already occupied by the caller). As in 2D, the kind is
 * picked at random: an axis-preferring walker for each of x, y, z, plus a
 * squiggly one unless `flat`.
 */
export function makeWalker3(
  id: number,
  start: number,
  spawnStep: number,
  random: Rng,
  flat = false,
): Walker3 {
  const kinds: (Axis | 'squiggly')[] = flat ? [...AXES] : [...AXES, 'squiggly'];
  const pick = random.pick(kinds);
  const kind: WalkerKind = pick === 'squiggly' ? 'squiggly' : 'axis';

  return {
    id,
    kind,
    axis: pick === 'squiggly' ? null : pick,
    sign: random.pick<1 | -1>([1, -1]),
    state: 'alive',
    path: [start],
    steps: [spawnStep],
  };
}

/**
 * The walker's next cell, or -1 when boxed in. Axis walkers try their preferred
 * direction, bounce once to the opposite direction (keeping the flip, as the 2D
 * walkers do), then fall back to any free neighbour.
 */
export function chooseNext(walker: Walker3, lattice: Lattice, random: Rng): number {
  const current = walker.path[walker.path.length - 1];

  if (walker.kind === 'axis' && walker.axis) {
    let next = neighbour(lattice, current, unit(walker.axis, walker.sign));
    if (!isFree(lattice, next)) {
      walker.sign = walker.sign === 1 ? -1 : 1;
      next = neighbour(lattice, current, unit(walker.axis, walker.sign));
    }
    if (isFree(lattice, next)) return next;
  }

  const options = freeNeighbours(lattice, current);
  return options.length > 0 ? random.pick(options) : -1;
}
