/**
 * Field layout: a seeded patchwork of plots, the roads and laneways between
 * them, and where trees and bushes stand. Pure logic — nothing here draws.
 *
 * Everything is in integer lattice coordinates. `createTiltedLattice` sizes the
 * lattice to cover a canvas and gives the `toWorld` that tilts it, so a sketch
 * stays in lattice space and converts only when it draws:
 *
 *   const { cols, rows, toWorld } = createTiltedLattice({ width, height, cell, tilt });
 *   const { plots, ways, plantings } = createFieldLayout({ seed, cols, rows });
 *   const domain = makeDomain([cols, rows], toWorld);
 *   plots.map((plot) => clipDomain(domain, plotPolygon(plot)));
 *
 * Plots and ways tile the lattice rectangle exactly: no overlaps, no gaps.
 * Neighbouring plots with no way between them share an edge (a bund). The
 * lattice overhangs the canvas, so some plots lie wholly outside the view.
 */
import Random from 'canvas-sketch-util/random';
import type { Coord, DomainToWorld } from '../nalee/types';

/** A rectangle whose edges are the lattice lines x, x + w, y and y + h. */
export interface LatticeRect extends Coord {
  w: number;
  h: number;
}

export type PlotKind = 'green' | 'crop' | 'earth';

export interface Plot extends LatticeRect {
  kind: PlotKind;
}

export type WayKind = 'road' | 'laneway';

/** A road or laneway. It runs along axis `along`; its width is the other dimension. */
export interface Way extends LatticeRect {
  kind: WayKind;
  along: 'x' | 'y';
}

export type PlantingKind = 'tree' | 'bush';

/**
 * One tree or bush, at a lattice point on a plot's edge and never strictly
 * inside a plot. `site` is what it was planted along.
 */
export interface Planting extends Coord {
  kind: PlantingKind;
  site: WayKind | 'bund' | 'corner';
}

export interface FieldLayout {
  cols: number;
  rows: number;
  plots: Plot[];
  ways: Way[];
  plantings: Planting[];
}

export interface FieldLayoutConfig {
  seed: string | number;
  /** Lattice size in cells: x runs 0..cols and y runs 0..rows. */
  cols: number;
  rows: number;
  /**
   * Cells left free between the plots on either side; a plain bund leaves none.
   * Keep the road above the laneway.
   */
  roadWidth?: number;
  lanewayWidth?: number;
  /**
   * How much is planted, from 0 (nothing) to 1: the share of the stretches of
   * road, laneway and bund that carry a short row, and of plots with a plant at
   * a corner. Plots and ways stay the same whatever it is.
   */
  plantingDensity?: number;
}

export interface TiltedLatticeConfig {
  width: number;
  height: number;
  /** Lattice spacing in canvas units. */
  cell: number;
  /** Rotation about the canvas centre, in radians. */
  tilt: number;
}

export interface TiltedLattice {
  cols: number;
  rows: number;
  toWorld: DomainToWorld;
}

/** The slice of a `canvas-sketch-util/random` instance used here. */
interface Rng {
  value(): number;
  chance(probability: number): boolean;
  range(min: number, max: number): number;
  /** Integer in [min, max). */
  rangeFloor(min: number, max: number): number;
  pick<T>(items: T[]): T;
  /** A shuffled copy. */
  shuffle<T>(items: T[]): T[];
  noise2D(x: number, y: number, frequency: number): number;
}

/** Splits at this depth or above leave a road; the next `LANEWAY_LEVELS` leave a laneway. */
const ROAD_LEVELS = 2;
const LANEWAY_LEVELS = 2;
/** Shortest side, in cells, of a plot and of a block still bordered by ways. */
const MIN_PLOT = 14;
const MIN_BLOCK = 40;
/** Share of the blocks between ways that are cut into parallel strips. */
const STRIP_SHARE = 0.35;
const EARTH_SHARE = 0.1;
const CROP_SHARE = 0.28;
/** Earth and crop together never take more of the planted area than this. */
const MAX_NON_GREEN_AREA = 0.4;
/** Boundaries are planted by the stretch, each about this many cells long. */
const STRETCH = 44;
/** Share of the planted stretches, and of the planted corners, that get trees; the rest get bushes. */
const TREE_SHARE = 0.6;
/** Least distance between two trees, and between any other two plants, in cells. */
const TREE_GAP = 6;
const PLANT_GAP = 3;
/** Places weighed up for each planting: more spread them more evenly over the land. */
const SPREAD_CANDIDATES = 6;

/** The smallest lattice, centred on the canvas, that covers it once tilted. */
export function createTiltedLattice(config: TiltedLatticeConfig): TiltedLattice {
  const { width, height, cell, tilt } = config;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const cols = Math.ceil((width * Math.abs(cos) + height * Math.abs(sin)) / cell);
  const rows = Math.ceil((width * Math.abs(sin) + height * Math.abs(cos)) / cell);

  return {
    cols,
    rows,
    toWorld: (x, y) => {
      const u = (x - cols / 2) * cell;
      const v = (y - rows / 2) * cell;
      return [width / 2 + u * cos - v * sin, height / 2 + u * sin + v * cos];
    },
  };
}

/**
 * A rectangle's corners in lattice coordinates, pulled in by `inset` cells.
 * `clipDomain` keeps points on the polygon's edge, so the default half-cell
 * inset keeps just the nodes strictly inside: neighbours that share a bund then
 * never share a node, and the bund stays clear. Pass 0 for the true outline.
 */
export function plotPolygon({ x, y, w, h }: LatticeRect, inset = 0.5): Point[] {
  const [left, top, right, bottom] = [x + inset, y + inset, x + w - inset, y + h - inset];
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
}

export function createFieldLayout(config: FieldLayoutConfig): FieldLayout {
  const { seed, cols, rows, roadWidth = 3, lanewayWidth = 1, plantingDensity = 0.06 } = config;
  // Its own generator, so a sketch's draws from the shared one cannot shift the layout.
  const rng: Rng = Random.createRandom(seed);

  const { rects, ways } = subdivide({ x: 0, y: 0, w: cols, h: rows }, rng, {
    road: roadWidth,
    laneway: lanewayWidth,
  });
  const plots = assignKinds(rects, rng);
  // Last, so the density cannot shift the plots.
  const plantings = plant(plots, ways, plantingDensity, rng);

  return { cols, rows, plots, ways, plantings };
}

/**
 * Subdivision
 */

/** Cuts `rect` in two across its long side, `first` cells in, leaving `gap` cells between. */
function cut(rect: LatticeRect, first: number, gap: number): [LatticeRect, LatticeRect] {
  const { x, y, w, h } = rect;
  return w >= h
    ? [
        { x, y, w: first, h },
        { x: x + first + gap, y, w: w - first - gap, h },
      ]
    : [
        { x, y, w, h: first },
        { x, y: y + first + gap, w, h: h - first - gap },
      ];
}

function subdivide(bounds: LatticeRect, rng: Rng, widths: Record<WayKind, number>) {
  const blocks: LatticeRect[] = [];
  const ways: Way[] = [];

  const split = (rect: LatticeRect, depth: number) => {
    const kind: WayKind = depth < ROAD_LEVELS ? 'road' : 'laneway';
    const gap = widths[kind];
    const room = Math.max(rect.w, rect.h) - gap;
    if (depth >= ROAD_LEVELS + LANEWAY_LEVELS || room < 2 * MIN_BLOCK) {
      blocks.push(rect);
      return;
    }

    const first = splitPoint(room, MIN_BLOCK, rng);
    ways.push(
      rect.w >= rect.h
        ? { kind, along: 'y', x: rect.x + first, y: rect.y, w: gap, h: rect.h }
        : { kind, along: 'x', x: rect.x, y: rect.y + first, w: rect.w, h: gap },
    );
    cut(rect, first, gap).forEach((half) => split(half, depth + 1));
  };

  split(bounds, 0);

  // A share of the blocks, not a chance for each, so no seed ends up without strips.
  const strips = new Set(rng.shuffle(blocks).slice(0, Math.round(STRIP_SHARE * blocks.length)));
  const rects = blocks.flatMap((block) =>
    strips.has(block) ? divideStrips(block, rng) : divideUneven(block, rng),
  );
  return { rects, ways };
}

/** Where to cut `room` cells: off-centre, but leaving at least `min` on both sides. */
function splitPoint(room: number, min: number, rng: Rng) {
  const at = Math.round(room * rng.range(0.34, 0.66));
  return Math.min(room - min, Math.max(min, at));
}

/** Strips run the length of the block, side by side across its short side. */
function divideStrips(block: LatticeRect, rng: Rng): LatticeRect[] {
  const { x, y, w, h } = block;
  const across = Math.min(w, h);
  const count = Math.max(1, Math.floor(across / rng.rangeFloor(MIN_PLOT, MIN_PLOT + 5)));
  const line = (i: number) => Math.round((i * across) / count);

  return Array.from({ length: count }, (_, i) => {
    const size = line(i + 1) - line(i);
    return w >= h ? { x, y: y + line(i), w, h: size } : { x: x + line(i), y, w: size, h };
  });
}

/** Halves a block off-centre, over and over, into an uneven patchwork. */
function divideUneven(rect: LatticeRect, rng: Rng): LatticeRect[] {
  const long = Math.max(rect.w, rect.h);
  // Large plots always divide; smaller ones sometimes stop early, so sizes vary.
  const stop = long < 2 * MIN_PLOT || (long < 64 && rng.chance(long < 40 ? 0.8 : 0.35));
  if (stop) return [rect];
  return cut(rect, splitPoint(long, MIN_PLOT, rng), 0).flatMap((half) => divideUneven(half, rng));
}

/**
 * Kinds
 */

/**
 * Ranks plots by smooth noise at their centres and takes earth, then crop, from
 * the top. The noise puts neighbours near each other in the ranking, so kinds
 * gather in patches; ranking rather than thresholding holds the shares steady
 * for every seed.
 */
function assignKinds(rects: LatticeRect[], rng: Rng): Plot[] {
  const kinds = new Map<LatticeRect, PlotKind>();
  let areaLeft = MAX_NON_GREEN_AREA * rects.reduce((sum, { w, h }) => sum + w * h, 0);

  const take = (kind: PlotKind, share: number, offset: number) => {
    let left = Math.max(1, Math.round(share * rects.length));
    const ranked = rects
      .filter((rect) => !kinds.has(rect))
      .map((rect) => {
        const { x, y, w, h } = rect;
        return { rect, score: rng.noise2D(x + w / 2 + offset, y + h / 2, 1 / 140) };
      })
      .sort((a, b) => b.score - a.score);

    for (const { rect } of ranked) {
      const area = rect.w * rect.h;
      if (left === 0) break;
      if (area > areaLeft) continue;
      kinds.set(rect, kind);
      areaLeft -= area;
      left--;
    }
  };

  // Far-apart offsets read unrelated parts of the one noise field.
  take('earth', EARTH_SHARE, 0);
  take('crop', CROP_SHARE, 5000);

  return rects.map((rect) => ({ ...rect, kind: kinds.get(rect) ?? 'green' }));
}

/**
 * Plantings
 */

/** Part of a boundary line: `length` cells along axis `along` from its start point. */
interface Stretch extends Coord {
  site: WayKind | 'bund';
  along: 'x' | 'y';
  length: number;
}

function plant(plots: Plot[], ways: Way[], density: number, rng: Rng): Planting[] {
  const plantings: Planting[] = [];
  // Drops points off the plot edges or crowded by another plant. Keeping to the
  // edges leaves the mouths of side ways open.
  const add = (planting: Planting) => {
    const { kind, x, y } = planting;
    if (!plots.some((plot) => isOnEdge(plot, x, y))) return;
    const crowded = plantings.some((other) => {
      const gap = kind === 'tree' && other.kind === 'tree' ? TREE_GAP : PLANT_GAP;
      return Math.hypot(other.x - x, other.y - y) < gap;
    });
    if (!crowded) plantings.push(planting);
  };

  // A share of the list, not a chance for each, so every seed is planted alike.
  // Each pick is the candidate farthest from all earlier ones, to spread them out.
  const picked: Coord[] = [];
  const choose = <T>(items: T[], middle: (item: T) => Coord) => {
    const count = Math.round(density * items.length);
    const trees = Math.round(TREE_SHARE * count);
    const left = rng.shuffle(items);
    const clearance = (item: T) => {
      const { x, y } = middle(item);
      return Math.min(...picked.map((other) => Math.hypot(other.x - x, other.y - y)));
    };
    return Array.from({ length: count }, (_, i) => {
      const distances = left.slice(0, SPREAD_CANDIDATES).map(clearance);
      const [item] = left.splice(distances.indexOf(Math.max(...distances)), 1);
      picked.push(middle(item));
      const kind: PlantingKind = i < trees ? 'tree' : 'bush';
      return { item, kind };
    });
  };

  const boundaries = [...ways.map((way) => verge(way, rng)), ...bunds(plots)];
  const stretchMiddle = ({ along, x, y, length }: Stretch): Coord =>
    along === 'x' ? { x: x + length / 2, y } : { x, y: y + length / 2 };
  const plotMiddle = ({ x, y, w, h }: Plot): Coord => ({ x: x + w / 2, y: y + h / 2 });

  choose(boundaries.flatMap(cutStretches), stretchMiddle).forEach(({ item, kind }) =>
    plantRow(item, kind, rng, add),
  );
  choose(plots, plotMiddle).forEach(({ item, kind }) => plantCorner(item, kind, rng, add));
  return plantings;
}

type AddPlanting = (planting: Planting) => void;

const isOnEdge = ({ x, y, w, h }: LatticeRect, px: number, py: number) =>
  px >= x &&
  px <= x + w &&
  py >= y &&
  py <= y + h &&
  (px === x || px === x + w || py === y || py === y + h);

/** One side of a way. Only one is ever planted: rows on both would merge across so thin a line. */
function verge({ kind: site, along, x, y, w, h }: Way, rng: Rng): Stretch {
  const far = rng.chance(0.5);
  return along === 'x'
    ? { site, along, x, y: far ? y + h : y, length: w }
    : { site, along, x: far ? x + w : x, y, length: h };
}

/** Every edge that two plots share. */
function bunds(plots: Plot[]): Stretch[] {
  return plots.flatMap((a) =>
    plots.flatMap((b): Stretch[] => {
      const left = Math.max(a.x, b.x);
      const top = Math.max(a.y, b.y);
      const across = Math.min(a.x + a.w, b.x + b.w) - left;
      const down = Math.min(a.y + a.h, b.y + b.h) - top;
      if (a.x + a.w === b.x && down > 0) {
        return [{ site: 'bund', along: 'y', x: b.x, y: top, length: down }];
      }
      if (a.y + a.h === b.y && across > 0) {
        return [{ site: 'bund', along: 'x', x: left, y: b.y, length: across }];
      }
      return [];
    }),
  );
}

/** Cuts a boundary into stretches of about `STRETCH` cells; one too short for a row gives none. */
function cutStretches(boundary: Stretch): Stretch[] {
  const count = Math.round(boundary.length / STRETCH);
  const length = Math.floor(boundary.length / count);
  return Array.from({ length: count }, (_, i) => ({
    ...boundary,
    [boundary.along]: boundary[boundary.along] + i * length,
    length,
  }));
}

/** A short row somewhere along a stretch: three to six trees, or a few closer bushes. */
function plantRow(stretch: Stretch, kind: PlantingKind, rng: Rng, add: AddPlanting) {
  const { site, along, x, y, length } = stretch;
  const spacing = kind === 'tree' ? rng.rangeFloor(TREE_GAP, TREE_GAP + 3) : PLANT_GAP + 1;
  const most = Math.floor(length / spacing);
  const count = Math.min(most, kind === 'tree' ? rng.rangeFloor(3, 7) : rng.rangeFloor(3, 6));
  const start = rng.rangeFloor(0, length - (count - 1) * spacing);
  for (let i = 0; i < count; i++) {
    const at = start + i * spacing;
    add({ kind, site, x: along === 'x' ? x + at : x, y: along === 'y' ? y + at : y });
  }
}

/** A lone tree at one of a plot's corners, or a bush or two running from it along an edge. */
function plantCorner(plot: Plot, kind: PlantingKind, rng: Rng, add: AddPlanting) {
  const right = rng.chance(0.5);
  const bottom = rng.chance(0.5);
  const x = right ? plot.x + plot.w : plot.x;
  const y = bottom ? plot.y + plot.h : plot.y;
  add({ kind, site: 'corner', x, y });
  if (kind === 'bush' && rng.chance(0.5)) {
    add({ kind, site: 'corner', x: x + (right ? -1 : 1) * (PLANT_GAP + 1), y });
  }
}
