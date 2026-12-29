/**
 * Stairs laid by an elementary cellular automaton, for `pixel-automaton.ts`. No DOM.
 *
 * The four walls of a tier are unrolled into one ring of cells. A cell that is on is the top of a
 * bastion, one that is off is a landing at its foot, and a flight joins every two neighbours that
 * differ. The top tier is the first generation, and each tier down is the next: a cell looks at the
 * three over it, and the rule says what it becomes.
 *
 * Rule 32 turns a cell on only under `101`. From a row that alternates, that gives a row that
 * alternates the other way, which is just how Chand Baori is built. Any flaw in the first row then
 * eats into the weave on the way down.
 */
import { lastOf } from './well';
import type { Side, WellShape } from './well';

export type Start = 'flawed' | 'single' | 'random';

export interface AutomatonConfig {
  /** The rule in Wolfram's numbering, 0 to 255. */
  rule: number;
  /** The first row: a weave with flaws, a single cell in the far corner, or noise. */
  start: Start;
  /** Share of cells that are flawed, or that are on in noise. */
  density: number;
}

/** What a rule makes of a cell and its two neighbours. */
export const next = (rule: number, left: boolean, self: boolean, right: boolean): boolean =>
  ((rule >> ((left ? 4 : 0) + (self ? 2 : 0) + (right ? 1 : 0))) & 1) === 1;

/** Place `j` on a side as a number round the ring. Two sides share the cell in the corner. */
function ringOf(last: number, side: Side, j: number): number {
  const at = Math.max(-last, Math.min(last, j));
  const turned = { '-y': at, '+x': last * 2 + at, '+y': last * 4 - at, '-x': last * 6 - at }[side];
  return (turned + last) % (last * 8);
}

/** The side and place of a cell of the ring. */
function placeOf(last: number, i: number): [Side, number] {
  const j = (i % (last * 2)) - last;
  return ([['-y', j], ['+x', j], ['+y', -j], ['-x', -j]] as [Side, number][])[Math.floor(i / (last * 2))];
}

/**
 * Runs the automaton down the well. A generation without one flight on the part of the walls that can
 * be seen would cut the water off, so a fresh first row takes its place.
 */
export function automaton(
  shape: WellShape,
  config: AutomatonConfig,
  random: () => number,
  seen: (side: Side, j: number) => boolean = () => true,
): NonNullable<WellShape['tops']> {
  const rows: boolean[][] = [];
  const first = (tier: number): boolean[] => {
    const last = lastOf(shape, tier);
    const corner = ringOf(last, '-y', -last);
    return Array.from({ length: last * 8 }, (_, i) => {
      if (config.start === 'single') return i === corner;
      const roll = random() < config.density;
      return config.start === 'random' ? roll : (i % 2 === 0) !== roll;
    });
  };
  const crossed = (tier: number, row: boolean[]): boolean => {
    const last = lastOf(shape, tier);
    return row.some((on, i) => {
      const j = (i + 1) % row.length;
      const [a, b] = [placeOf(last, i), placeOf(last, j)];
      return on !== row[j] && seen(...a) && seen(...b);
    });
  };
  for (let tier = shape.tiers - 1; tier >= 0; tier--) {
    const above = rows[tier + 1];
    const last = lastOf(shape, tier);
    let row = above
      ? Array.from({ length: last * 8 }, (_, i) => {
          // the well narrows, so the cells over this one are found by where they stand on the wall
          const over = ringOf(lastOf(shape, tier + 1), ...placeOf(last, i));
          const n = above.length;
          return next(config.rule, above[(over + n - 1) % n], above[over], above[(over + 1) % n]);
        })
      : first(tier);
    for (let tries = 0; !crossed(tier, row) && tries < 20; tries++) row = first(tier);
    rows[tier] = row;
  }
  return (side, tier, j) => rows[tier][ringOf(lastOf(shape, tier), side, j)];
}
