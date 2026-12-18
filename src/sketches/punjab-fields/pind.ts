/**
 * Farmsteads (pind): now and then a small plot by a road or laneway is not a
 * field but a yard of bare packed earth, with a cluster of low flat-roofed
 * buildings toward the way and a ring of trees round its inside edge.
 *
 * Which plots, and what stands on them, is pure and seeded by the tile's seed
 * and the plot's place alone, so a farmstead is the same however its tile came
 * into view. `layout.ts` is not changed: a farmstead is chosen from the plots it
 * already makes. `patches.ts` draws the yard (`yardPatch`), `overlays.ts` the
 * buildings and trees as blocks.
 */
import Random from 'canvas-sketch-util/random';
import type { Side } from './fills';
import type { LandTile } from './land';
import type { FieldLayout, LatticeRect, Plot } from './layout';
import type { FieldPalette } from './palette';
import { isCanola } from './patches';
import type { Patch } from './patches';

/** Share of the plots that could be a farmstead (see `mayBeFarmstead`) that are one. */
export const PIND_SHARE = 1 / 30;
/** A farmstead plot's sides, in plan cells: room for its buildings and trees, and no bigger. */
const PIND_SIDES: [number, number] = [18, 40];
/** Longest side over shortest: a long strip is a field, not a yard. */
const PIND_ASPECT = 2.2;

/** A farmstead: its plot, and the side on which a road or laneway runs past. */
export interface Farmstead {
  plot: Plot;
  front: Side;
}

/**
 * The tile's farmsteads: about `PIND_SHARE` of its plots that may be one, by a
 * chance seeded by the plot's place alone.
 */
export function chooseFarmsteads(
  seed: string,
  layout: FieldLayout,
  palette: FieldPalette,
): Farmstead[] {
  return candidates(seed, layout, palette).filter(({ plot }) =>
    Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/pind`).chance(PIND_SHARE),
  );
}

/**
 * The plots that may be a farmstead: small to medium, not a long strip, never
 * canola, and with a road or laneway along at least one side.
 */
export function candidates(seed: string, layout: FieldLayout, palette: FieldPalette): Farmstead[] {
  return layout.plots.flatMap((plot): Farmstead[] => {
    const [short, long] = [Math.min(plot.w, plot.h), Math.max(plot.w, plot.h)];
    const sized = short >= PIND_SIDES[0] && long <= PIND_SIDES[1] && long / short <= PIND_ASPECT;
    if (!sized || isCanola(plot, seed, palette)) return [];
    const front = frontOf(plot, layout, seed);
    return front ? [{ plot, front }] : [];
  });
}

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

/**
 * The side a plot faces its way on: a road's if one runs along it, otherwise a
 * laneway's, picked by the plot's seed where two tie. None if no way runs by.
 */
export function frontOf(plot: Plot, layout: FieldLayout, seed: string): Side | undefined {
  const along = SIDES.map((side) => ({ side, kind: wayAlong(plot, side, layout) }));
  const roads = along.filter(({ kind }) => kind === 'road');
  const ways = roads.length ? roads : along.filter(({ kind }) => kind === 'laneway');
  if (ways.length === 0) return undefined;
  const rng = Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/pind-front`);
  return rng.pick(ways).side;
}

/**
 * The kind of way just outside a side of a plot, if any. The tile's top and
 * left sides look onto the roads between tiles.
 */
export function wayAlong(plot: Plot, side: Side, { ways }: FieldLayout) {
  if ((side === 'top' && plot.y === 0) || (side === 'left' && plot.x === 0)) return 'road';
  const outside: Record<Side, LatticeRect> = {
    top: { x: plot.x, y: plot.y - 1, w: plot.w, h: 1 },
    bottom: { x: plot.x, y: plot.y + plot.h, w: plot.w, h: 1 },
    left: { x: plot.x - 1, y: plot.y, w: 1, h: plot.h },
    right: { x: plot.x + plot.w, y: plot.y, w: 1, h: plot.h },
  };
  const near = outside[side];
  const touches = (r: LatticeRect) =>
    r.x < near.x + near.w && near.x < r.x + r.w && r.y < near.y + near.h && near.y < r.y + r.h;
  const by = ways.filter(touches);
  if (by.some((way) => way.kind === 'road')) return 'road';
  return by.length ? 'laneway' : undefined;
}

/**
 * A tile's plot patches with each farmstead's yard (`yardOf`) in place of its
 * plot, in the same order; every other patch is the same object as before.
 */
export function withYards(
  plots: Patch[],
  { layout }: Pick<LandTile, 'layout'>,
  farmsteads: Farmstead[],
  yardOf: (plot: Plot) => Patch,
): Patch[] {
  return plots.map((patch, i) => {
    const plot = layout.plots[i];
    return farmsteads.some((farmstead) => farmstead.plot === plot) ? yardOf(plot) : patch;
  });
}
