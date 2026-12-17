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
 * One tree or bush at a lattice point, never strictly inside a plot. All stand
 * on a plot edge, except that bushes at a corner may stray one cell onto a way.
 * `site` is what it was planted along.
 */
export interface Planting extends Coord {
  kind: PlantingKind;
  site: WayKind | 'corner';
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
  const { seed, cols, rows, roadWidth = 3, lanewayWidth = 1 } = config;
  // Its own generator, so a sketch's draws from the shared one cannot shift the layout.
  const rng: Rng = Random.createRandom(seed);

  const { rects, ways } = subdivide({ x: 0, y: 0, w: cols, h: rows }, rng, {
    road: roadWidth,
    laneway: lanewayWidth,
  });
  const plots = assignKinds(rects, rng);
  const plantings = plant(plots, ways, cols, rows, rng);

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

function plant(plots: Plot[], ways: Way[], cols: number, rows: number, rng: Rng): Planting[] {
  // What each lattice point is to the plots: in one, on an edge, or (absent) on a way.
  const ground = new Map<string, 'inside' | 'edge'>();
  const key = (x: number, y: number) => `${x},${y}`;
  for (const { x, y, w, h } of plots) {
    for (let j = y; j <= y + h; j++) {
      for (let i = x; i <= x + w; i++) {
        const edge = i === x || i === x + w || j === y || j === y + h;
        ground.set(key(i, j), edge ? 'edge' : 'inside');
      }
    }
  }

  const isEdge = (x: number, y: number) => ground.get(key(x, y)) === 'edge';
  const besideEdge = (x: number, y: number) =>
    [-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => isEdge(x + dx, y + dy)));

  const plantings: Planting[] = [];
  // Drops points that are out of bounds, in a plot, out in a way or crowded. Rows
  // keep strictly to plot edges, which leaves the mouths of side ways open.
  const add = (planting: Planting) => {
    const { kind, site, x, y } = planting;
    if (x < 0 || y < 0 || x > cols || y > rows || ground.get(key(x, y)) === 'inside') return;
    const mayStray = kind === 'bush' && site === 'corner';
    if (!isEdge(x, y) && !(mayStray && besideEdge(x, y))) return;
    const crowded = plantings.some((other) => {
      const gap = kind === 'tree' && other.kind === 'tree' ? 6 : 3;
      return Math.hypot(other.x - x, other.y - y) < gap;
    });
    if (!crowded) plantings.push(planting);
  };

  ways.forEach((way) => plantRows(way, rng, add));
  plantCorners(plots, rng, add);
  return plantings;
}

type AddPlanting = (planting: Planting) => void;

/** Short rows along both verges: mostly trees, sometimes a closer hedge of bushes. */
function plantRows(way: Way, rng: Rng, add: AddPlanting) {
  const length = way.along === 'x' ? way.w : way.h;
  const width = way.along === 'x' ? way.h : way.w;

  for (const side of [0, width]) {
    // Walk the verge, alternating open stretches and rows.
    let at = rng.rangeFloor(4, 48);
    while (at < length) {
      const kind: PlantingKind = rng.chance(0.7) ? 'tree' : 'bush';
      const spacing = kind === 'tree' ? rng.rangeFloor(6, 11) : 4;
      const count = rng.rangeFloor(3, 8);
      for (let i = 0; i < count && at < length; i++, at += spacing) {
        const [x, y] = way.along === 'x' ? [at, side] : [side, at];
        add({ kind, site: way.kind, x: way.x + x, y: way.y + y });
      }
      at += rng.rangeFloor(28, 80);
    }
  }
}

/** Loose clusters within six cells of some plot corners, spilling along the edges. */
function plantCorners(plots: Plot[], rng: Rng, add: AddPlanting) {
  // Every other cell: finer steps would land on an edge too rarely.
  const stray = () => 2 * rng.rangeFloor(-3, 4);
  for (const plot of plots) {
    if (!rng.chance(0.3)) continue;
    const [x, y] = rng.pick(plotPolygon(plot, 0));
    // More tries than plants: many land in a plot or on each other and are dropped.
    const tries = rng.rangeFloor(8, 18);
    for (let i = 0; i < tries; i++) {
      const kind: PlantingKind = rng.chance(0.3) ? 'tree' : 'bush';
      add({ kind, site: 'corner', x: x + stray(), y: y + stray() });
    }
  }
}
