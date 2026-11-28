import { DIRECTIONS, freeNeighbours, isFree, neighbour } from './lattice';
import type { Lattice } from './lattice';
import type { Axis, Rng, Steer3, Walker3, WalkerKind } from './types';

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

/**
 * The steered walker's next cell, or -1 when boxed in: the free neighbour whose
 * direction `steer` weights highest, ties broken by `random`.
 */
export function chooseSteered(
  walker: Walker3,
  lattice: Lattice,
  random: Rng,
  steer: Steer3,
  step: number,
): number {
  const { path } = walker;
  const current = path[path.length - 1];
  const node = lattice.nodes[current];
  const previous = path.length > 1 ? lattice.nodes[path[path.length - 2]] : null;

  // Skip the call entirely when boxed in, so steering never sees a dead end.
  const free: { index: number; dir: number }[] = [];
  DIRECTIONS.forEach((dir, d) => {
    const i = neighbour(lattice, current, dir);
    if (isFree(lattice, i)) free.push({ index: i, dir: d });
  });
  if (free.length === 0) return -1;

  const weights = steer({ walker, node, previous, step, random });
  let best = -Infinity;
  let ties: number[] = [];
  for (const { index, dir } of free) {
    const raw = weights[dir];
    const w = Number.isNaN(raw) ? -Infinity : raw;
    if (w > best || ties.length === 0) {
      best = w;
      ties = [index];
    } else if (w === best) {
      ties.push(index);
    }
  }
  return ties.length === 1 ? ties[0] : random.pick(ties);
}
