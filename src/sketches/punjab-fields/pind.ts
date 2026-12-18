/**
 * Farmsteads (pind): now and then a small plot by a road or laneway is not a
 * field but a yard of bare packed earth, with a cluster of low flat-roofed
 * buildings toward the way and a ring of trees round its inside edge.
 *
 * Which plots, and what stands on them, is pure and seeded by the tile's seed
 * and the plot's place alone, so a farmstead is the same however its tile came
 * into view. `layout.ts` is not changed: a farmstead is chosen from the plots it
 * already makes. `patches.ts` draws the yard (`yardPatch`), `pind-draw.ts` the
 * buildings and the compound wall, in the projection, light and shadow of the
 * block plants. So that nobody takes them for trees or hay, buildings are big,
 * dead straight, flat and low: rectangles and L-shapes square to the tilted
 * lattice, near-white roofs with a darker rim, dark doors and windows, about
 * half in brick, and a brick wall round the yard.
 */
import Random from 'canvas-sketch-util/random';
import type { Side } from './fills';
import type { LandTile } from './land';
import type { Coord } from '../nalee';
import type { FieldLayout, LatticeRect, PlantingKind, Plot } from './layout';
import { blockShapes } from './overlays';
import type { FieldPalette } from './palette';
import { isCanola } from './patches';
import type { Patch } from './patches';
import { EDGE, RISE, spriteReach } from './voxels';

/** Share of the plots that could be a farmstead (see `candidates`) that are one. */
export const PIND_SHARE = 1 / 30;
/** A farmstead plot's sides, in plan cells: room for its buildings and trees, and no bigger. */
export const PIND_SIDES: [number, number] = [24, 48];
/** Longest side over shortest: a long strip is a field, not a yard. */
export const PIND_ASPECT = 2;

/** A plot that may be a farmstead, and the side on which a road or laneway runs past. */
export interface FarmPlot {
  plot: Plot;
  front: Side;
}

/** A corner of a rectangle. */
export type Corner = 'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft';

/**
 * A flat-roofed building, square to the tile's lattice: a rectangle, or an L
 * (the rectangle less a `notch` at one corner), and for the largest a
 * `courtyard` open to the sky inside it. `levels` is one or two storeys of
 * block levels; walls are brick or plaster.
 */
export interface Building extends LatticeRect {
  levels: number;
  brick: boolean;
  notch?: LatticeRect & { corner: Corner };
  courtyard?: LatticeRect;
  /** Seeds the doors and windows. */
  seed: string;
}

/** A tree of the ring round a yard: where it stands, and which of the tile's tree shapes it is. */
export interface RingTree extends Coord {
  shape: number;
}

/** A farmstead with its buildings, the compound wall round its yard and its ring of trees. */
export interface Farmstead extends FarmPlot {
  /** Three to six, the first the largest. */
  buildings: Building[];
  /** Straight pieces of wall, one cell thick, round the yard; the front piece has a gate. */
  wall: LatticeRect[];
  /** Four to ten, along the yard's inside edge, most away from the way. */
  trees: RingTree[];
}

/** The ring's sides in a plot's own frame: by the way, opposite it, and the two between. */
type RingSide = 'front' | 'back' | 'start' | 'end';
/** Trees round a yard. */
const RING_TREES: [number, number] = [4, 10];
/** How much a cell of each side draws trees: the front little, the back most. */
const RING_WEIGHT = { front: 0.25, flank: 1, back: 2 };
/** How far in from the plot's edge the trees stand, just within the wall, in plan cells. */
const RING_INSET = 3;
/** Least room between a tree's crown and a building's silhouette, and between two trees' feet. */
const RING_CLEAR = 0.5;
const RING_GAP = 3.5;
const RING_TRIES = 200;

/** Block levels in a storey: a level rises half a block on the canvas. */
export const STOREY = 2;
/** Share of the smaller buildings that are two storeys; the largest is more often. */
const TWO_STOREYS = 0.2;
const LARGEST_TWO_STOREYS = 0.5;
/**
 * Footprints as shares of the plot: [along the front, deep], each a range. The
 * largest is the biggest thing in the picture after the fields.
 */
const LARGEST: [[number, number], [number, number]] = [
  [0.58, 0.72],
  [0.4, 0.5],
];
const SMALLER: [[number, number], [number, number]] = [
  [0.32, 0.44],
  [0.28, 0.38],
];
const L_SHAPED: [[number, number], [number, number]] = [
  [0.38, 0.5],
  [0.34, 0.44],
];
/** No building is narrower than this, in plan cells. */
const LEAST_SIDE = 5;
/** Share of the smaller buildings that are L-shaped. */
const L_SHARE = 0.35;
/** A notch's share of its building, each way. */
const NOTCH: [number, number] = [0.45, 0.6];
/** The largest building's courtyard, as a share of its footprint each way. */
const COURTYARD: [number, number] = [0.35, 0.5];
/** Least building round a courtyard, in plan cells. */
const COURTYARD_WALL = 2;
/** Buildings on a farmstead. */
const BUILDINGS: [number, number] = [3, 6];
/** The compound wall: how far in from the plot's edge, how thick, and the gate's width, in plan cells. */
const WALL_INSET = 0.5;
const WALL_THICK = 1;
const GATE = 5;
/** How far in from the wall the way through a gate stays clear of buildings, in plan cells. */
const GATE_CLEAR = 3;
/** Room between the buildings and the compound wall, at the front and elsewhere, in plan cells. */
const FRONT_INSET = 3;
const SIDE_INSET = 3;
/** The buildings keep to this share of the plot's depth from the front, leaving the back to trees. */
const COMPOUND_DEPTH = 0.66;
/** Least and most room between a building and the one it stands by, in plan cells: a lane. */
export const LANE: [number, number] = [1.5, 2.5];
const BUILDING_TRIES = 300;
/** Passes at placing them, each with footprints this much smaller than the last. */
const PASSES = 5;
const SHRINK = 0.88;

/**
 * The tile's farmsteads: about `PIND_SHARE` of its plots that may be one, by a
 * chance seeded by the plot's place alone, each with its buildings, wall and
 * ring of trees. A chosen plot where three buildings or four trees do not fit
 * stays a field.
 */
export function chooseFarmsteads(
  seed: string,
  layout: FieldLayout,
  palette: FieldPalette,
): Farmstead[] {
  const plantReach = plantReaches(seed);
  const treeReach = treeShapes(seed).map((shape) => spriteReach(shape));
  return candidates(seed, layout, palette)
    .filter(({ plot }) =>
      Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/pind`).chance(PIND_SHARE),
    )
    .map((farm) => {
      const { wall, gateway } = compoundWall(farm, seed);
      const buildings = placeBuildings(farm, layout, seed, plantReach, gateway);
      const trees = placeTrees(farm, buildings, gateway, seed, treeReach);
      return { ...farm, buildings, wall, trees };
    })
    .filter(({ buildings, trees }) => buildings.length >= BUILDINGS[0] && trees.length >= RING_TREES[0]);
}

/** The tile's tree shapes, the same its other trees take: a ring tree picks one. */
export const treeShapes = (seed: string) =>
  blockShapes('tree', Random.createRandom(`${seed}-blocks-tree`));

/** How far the tile's trees and bushes reach from their foot, at most, in blocks. */
function plantReaches(seed: string): Record<PlantingKind, number> {
  const reachOf = (kind: PlantingKind) =>
    Math.max(
      ...blockShapes(kind, Random.createRandom(`${seed}-blocks-${kind}`)).map((plant) =>
        spriteReach(plant),
      ),
    );
  return { tree: reachOf('tree'), bush: reachOf('bush') };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

const clamp = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, value));

/** How far a building's body rises up and across the canvas, in blocks. */
export const riseOf = ({ levels }: Pick<Building, 'levels'>) => (levels * RISE) / EDGE;

/** Distance from a point to a rectangle, 0 inside it. */
export const distanceTo = ({ x, y, w, h }: LatticeRect, point: Coord) =>
  Math.hypot(
    Math.max(x - point.x, 0, point.x - (x + w)),
    Math.max(y - point.y, 0, point.y - (y + h)),
  );

/** The gap between two rectangles, 0 where they touch or overlap. */
export const gapBetween = (a: LatticeRect, b: LatticeRect) =>
  Math.hypot(
    Math.max(a.x - (b.x + b.w), 0, b.x - (a.x + a.w)),
    Math.max(a.y - (b.y + b.h), 0, b.y - (a.y + a.h)),
  );

/** A footprint in a plot's own frame: `along` its front and `deep` from it, `wide` by `far`. */
interface Footing {
  along: number;
  deep: number;
  wide: number;
  far: number;
}

/** The plot's own frame, `along` its front and `deep` from it, to the lattice. */
function frameOf({ plot, front }: FarmPlot) {
  const across = front === 'top' || front === 'bottom';
  const [length, depth] = across ? [plot.w, plot.h] : [plot.h, plot.w];
  const toRect = ({ along, deep, wide, far }: Footing): LatticeRect => {
    switch (front) {
      case 'top':
        return { x: plot.x + along, y: plot.y + deep, w: wide, h: far };
      case 'bottom':
        return { x: plot.x + along, y: plot.y + plot.h - deep - far, w: wide, h: far };
      case 'left':
        return { x: plot.x + deep, y: plot.y + along, w: far, h: wide };
      case 'right':
        return { x: plot.x + plot.w - deep - far, y: plot.y + along, w: far, h: wide };
    }
  };
  return { length, depth, toRect };
}

/**
 * Three to six buildings toward the front, the largest first and nearest the
 * way, the rest each a lane from one already up. Each keeps inside the compound
 * wall, off the way in from its gate, and clear of the tile's trees and bushes. About half have brick walls:
 * at least one, never all.
 */
function placeBuildings(
  farm: FarmPlot,
  layout: FieldLayout,
  seed: string,
  plantReach: Record<PlantingKind, number>,
  gateway: LatticeRect,
): Building[] {
  const { plot } = farm;
  const key = `${seed}/plot/${plot.x},${plot.y}`;
  const rng = Random.createRandom(`${key}/pind-buildings`);
  const { length, depth, toRect } = frameOf(farm);
  const deepest = depth * COMPOUND_DEPTH;
  const between = ([least, most]: [number, number]) => rng.rangeFloor(least, most + 1);
  let scale = 1;
  const share = (range: [number, number], of: number) =>
    Math.max(LEAST_SIDE, Math.round(rng.range(...range) * of * scale));
  const size = ([along, deep]: typeof LARGEST) => [
    Math.min(share(along, length), length - 2 * SIDE_INSET),
    Math.min(share(deep, depth), deepest - FRONT_INSET),
  ];
  const lane = () => rng.range(LANE[0], LANE[1]);
  const inCompound = ({ along, deep, wide, far }: Footing) =>
    along >= SIDE_INSET &&
    along + wide <= length - SIDE_INSET &&
    deep >= FRONT_INSET &&
    deep + far <= deepest;
  /** Where the next stands: the largest by the front, the rest a lane from one already up. */
  const footing = (wide: number, far: number, others: Footing[]): Footing => {
    if (others.length === 0) {
      return {
        along: rng.range(SIDE_INSET, length - SIDE_INSET - wide),
        deep: FRONT_INSET + rng.range(0, 1.5),
        wide,
        far,
      };
    }
    const by = rng.pick(others);
    // Slid along the other's side, but kept to the compound.
    const deep = clamp(by.deep + rng.range(1 - far, by.far - 1), FRONT_INSET, deepest - far);
    const along = clamp(
      by.along + rng.range(1 - wide, by.wide - 1),
      SIDE_INSET,
      length - SIDE_INSET - wide,
    );
    switch (rng.pick(['before', 'after', 'behind'])) {
      case 'before':
        return { along: by.along - lane() - wide, deep, wide, far };
      case 'after':
        return { along: by.along + by.wide + lane(), deep, wide, far };
      default:
        return { along, deep: by.deep + by.far + lane(), wide, far };
    }
  };
  const clearOfPlants = (rect: LatticeRect, levels: number) =>
    layout.plantings.every(
      (planting) =>
        distanceTo(rect, planting) >= plantReach[planting.kind] + riseOf({ levels }),
    );

  const wanted = between(BUILDINGS);
  let placed: Building[] = [];
  let feet: Footing[] = [];
  for (let attempt = 0; attempt < BUILDING_TRIES * PASSES && placed.length < wanted; attempt++) {
    // Each pass that leaves too few starts again, a little smaller.
    if (attempt > 0 && attempt % BUILDING_TRIES === 0) {
      if (placed.length >= BUILDINGS[0]) break;
      [placed, feet, scale] = [[], [], scale * SHRINK];
    }
    const largest = placed.length === 0;
    const shaped = !largest && rng.chance(L_SHARE);
    const [wide, far] = size(largest ? LARGEST : shaped ? L_SHAPED : SMALLER);
    const foot = footing(wide, far, feet);
    if (!inCompound(foot)) continue;
    const storeys = rng.chance(largest ? LARGEST_TWO_STOREYS : TWO_STOREYS) ? 2 : 1;
    const rect = toRect(foot);
    const levels = storeys * STOREY;
    const clear =
      clearOfPlants(rect, levels) &&
      gapBetween(rect, gateway) >= LANE[0] &&
      placed.every((other) => gapBetween(rect, other) >= LANE[0]);
    if (!clear) continue;
    const building: Building = { ...rect, levels, brick: false, seed: `${key}/pind-${placed.length}` };
    if (largest) building.courtyard = courtyardIn(rect, rng);
    if (shaped) building.notch = notchOf(rect, rng);
    placed.push(building);
    feet.push(foot);
  }
  // About half brick, at least one and never all: a seeded pick of which.
  const bricks = clamp(Math.round(placed.length / 2 + rng.range(-0.5, 0.5)), 1, placed.length - 1);
  rng
    .shuffle(placed.map((_, i) => i))
    .slice(0, bricks)
    .forEach((i: number) => (placed[i].brick = true));
  return placed;
}

/**
 * Four to ten trees round the yard's inside edge, just within the wall: a side
 * is picked by its length and weight (`RING_WEIGHT`: few at the front, most at
 * the back), then a place along it. A tree's crown and its lift keep clear of
 * every building's silhouette, of the way in from the gate, and a little apart
 * from the other trees.
 */
function placeTrees(
  farm: FarmPlot,
  buildings: Building[],
  gateway: LatticeRect,
  seed: string,
  reaches: number[],
): RingTree[] {
  const { plot } = farm;
  const rng = Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/pind-trees`);
  const { length, depth, toRect } = frameOf(farm);
  const sides: { side: RingSide; weight: number; run: number }[] = [
    { side: 'front', weight: RING_WEIGHT.front, run: length },
    { side: 'back', weight: RING_WEIGHT.back, run: length },
    { side: 'start', weight: RING_WEIGHT.flank, run: depth },
    { side: 'end', weight: RING_WEIGHT.flank, run: depth },
  ];
  const total = sum(sides.map(({ weight, run }) => weight * run));
  /** A point in the plot's frame, as a lattice point. */
  const at = (along: number, deep: number): Coord => {
    const { x, y } = toRect({ along, deep, wide: 0, far: 0 });
    return { x, y };
  };
  const wanted = rng.rangeFloor(RING_TREES[0], RING_TREES[1] + 1);
  const trees: RingTree[] = [];
  for (let attempt = 0; attempt < RING_TRIES && trees.length < wanted; attempt++) {
    let pick = rng.range(0, total);
    const { side, run } = sides.find(({ weight, run }) => (pick -= weight * run) < 0) ?? sides[1];
    const along = rng.range(RING_INSET, run - RING_INSET);
    const point =
      side === 'front'
        ? at(along, RING_INSET)
        : side === 'back'
          ? at(along, depth - RING_INSET)
          : side === 'start'
            ? at(RING_INSET, along)
            : at(length - RING_INSET, along);
    const shape = rng.rangeFloor(0, reaches.length);
    const reach = reaches[shape];
    const clear =
      buildings.every((b) => distanceTo(b, point) >= reach + riseOf(b) + RING_CLEAR) &&
      distanceTo(gateway, point) >= reach &&
      trees.every((tree) => Math.hypot(tree.x - point.x, tree.y - point.y) >= RING_GAP);
    if (clear) trees.push({ ...point, shape });
  }
  return trees;
}

/**
 * A courtyard inside a building, with at least `COURTYARD_WALL` cells of
 * building all round; none in one too small to hold it.
 */
function courtyardIn({ x, y, w, h }: LatticeRect, rng: typeof Random): LatticeRect | undefined {
  const across = (side: number) =>
    Math.min(Math.round(side * rng.range(...COURTYARD)), side - 2 * COURTYARD_WALL);
  const [cw, ch] = [across(w), across(h)];
  if (cw < 2 || ch < 2) return undefined;
  const at = (start: number, side: number, inner: number) =>
    start + rng.range(COURTYARD_WALL, side - COURTYARD_WALL - inner);
  return { x: at(x, w, cw), y: at(y, h, ch), w: cw, h: ch };
}

/** A notch at one corner of a building, which makes it an L. */
function notchOf({ x, y, w, h }: LatticeRect, rng: typeof Random): Building['notch'] {
  const corner = rng.pick(['topLeft', 'topRight', 'bottomRight', 'bottomLeft']) as Corner;
  const [nw, nh] = [Math.round(w * rng.range(...NOTCH)), Math.round(h * rng.range(...NOTCH))];
  const right = corner === 'topRight' || corner === 'bottomRight';
  const bottom = corner === 'bottomLeft' || corner === 'bottomRight';
  return { x: right ? x + w - nw : x, y: bottom ? y + h - nh : y, w: nw, h: nh, corner };
}

/**
 * The outline of a building's footprint, corner by corner, clockwise on the
 * canvas before the tilt: four corners, or six for an L.
 */
export function outlineOf({ x, y, w, h, notch }: Building): Point[] {
  const [right, bottom] = [x + w, y + h];
  if (!notch) {
    return [
      [x, y],
      [right, y],
      [right, bottom],
      [x, bottom],
    ];
  }
  const { w: nw, h: nh } = notch;
  switch (notch.corner) {
    case 'topLeft':
      return [[x + nw, y], [right, y], [right, bottom], [x, bottom], [x, y + nh], [x + nw, y + nh]];
    case 'topRight':
      return [[x, y], [right - nw, y], [right - nw, y + nh], [right, y + nh], [right, bottom], [x, bottom]];
    case 'bottomRight':
      return [[x, y], [right, y], [right, bottom - nh], [right - nw, bottom - nh], [right - nw, bottom], [x, bottom]];
    case 'bottomLeft':
      return [[x, y], [right, y], [right, bottom], [x + nw, bottom], [x + nw, bottom - nh], [x, bottom - nh]];
  }
}

/** A building's footprint as rectangles that tile it: one, or two for an L. */
export function piecesOf(building: Building): LatticeRect[] {
  const { x, y, w, h, notch } = building;
  if (!notch) return [{ x, y, w, h }];
  const top = notch.corner === 'topLeft' || notch.corner === 'topRight';
  const left = notch.corner === 'topLeft' || notch.corner === 'bottomLeft';
  // The full-width band, and the band beside the notch.
  const band = top ? { x, y: y + notch.h, w, h: h - notch.h } : { x, y, w, h: h - notch.h };
  const beside = {
    x: left ? x + notch.w : x,
    y: top ? y : y + h - notch.h,
    w: w - notch.w,
    h: notch.h,
  };
  return [band, beside];
}

/**
 * The compound wall: four straight pieces just inside the plot's edge, one
 * cell thick, with a gate in the front piece. `gateway` is the way in from the
 * gate, which no building may stand on, so the gate shows.
 */
function compoundWall(farm: FarmPlot, seed: string) {
  const { plot } = farm;
  const rng = Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/pind-wall`);
  const { length, depth, toRect } = frameOf(farm);
  const [inner, thick] = [WALL_INSET, WALL_THICK];
  const run = length - 2 * inner;
  const piece = (along: number, deep: number, wide: number, far: number) =>
    toRect({ along, deep, wide, far });
  // Toward either end of the front, so the buildings keep its middle.
  const end = rng.chance(0.5);
  const gateAt = end
    ? rng.range(inner + run * 0.65, length - inner - 2 - GATE)
    : rng.range(inner + 2, inner + run * 0.35 - GATE);
  return {
    wall: [
      piece(inner, inner, gateAt - inner, thick),
      piece(gateAt + GATE, inner, length - inner - gateAt - GATE, thick),
      piece(inner, depth - inner - thick, run, thick),
      piece(inner, inner + thick, thick, depth - 2 * (inner + thick)),
      piece(length - inner - thick, inner + thick, thick, depth - 2 * (inner + thick)),
    ],
    gateway: piece(gateAt, inner, GATE, FRONT_INSET + GATE_CLEAR - inner),
  };
}

/**
 * The plots that may be a farmstead: small to medium, not a long strip, never
 * canola, and with a road or laneway along at least one side.
 */
export function candidates(seed: string, layout: FieldLayout, palette: FieldPalette): FarmPlot[] {
  return layout.plots.flatMap((plot): FarmPlot[] => {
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
