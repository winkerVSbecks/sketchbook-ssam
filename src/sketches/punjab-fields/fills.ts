/**
 * The Nalee lines of one plot, or of one stretch of road. `buildFill` is a pure
 * function of its spec: each spec carries its own seed, so a fill comes out the
 * same whenever it is built, in whatever order, on the page or in a worker.
 * Specs and fills are plain data for that reason; nothing here draws.
 *
 *   green  every node, dense lines
 *   crop   every node, lighter and thinner, straight runs
 *   earth  every other row, joined at alternate ends: a ploughman's path
 *   road   five fine rows of lines that keep turning
 *
 * Everything is measured in plan cells, from the fill's own corner.
 */
import Random from 'canvas-sketch-util/random';
import { clipDomain, createNaleeSystem, makeDomain } from '../nalee';
import type { Config, Coord, DomainToWorld, Node } from '../nalee';
import { plotPolygon } from './layout';
import type { LatticeRect, Plot, PlotKind, Way } from './layout';

interface PlotFillSpec {
  kind: PlotKind;
  /** The whole identity of the fill's randomness: two specs alike but for this differ. */
  seed: string;
  w: number;
  h: number;
  /** Steps of its lattice across `w` and down `h`: lines run on those between, not on the edges. */
  columns: number;
  rows: number;
  /** The lines mix these. */
  colors: string[];
}

interface RoadFillSpec {
  kind: 'road';
  seed: string;
  /** Lattice nodes along x and y, `spacing` apart. */
  columns: number;
  rows: number;
  spacing: number;
  colors: string[];
}

export type FillSpec = PlotFillSpec | RoadFillSpec;

export interface FillLine {
  color: string;
  /** Its corners, as x, y, x, y, ... */
  points: number[];
  length: number;
}

export interface Fill {
  /** Line width as a share of `step`. */
  weight: number;
  /** Between neighbouring lines, in plan cells. */
  step: number;
  /** Grouped by colour. */
  lines: FillLine[];
}

/** A stretch of road, placed on the plan, with the spec that fills it. */
export interface RoadStretch extends LatticeRect {
  spec: RoadFillSpec;
}

/** Line width as a share of the spacing, picked from this range per plot. */
const LINE_WEIGHT: Record<PlotKind, [number, number]> = {
  green: [0.7, 0.84],
  crop: [0.42, 0.6],
  earth: [0.5, 0.65],
};

interface WalkerMix {
  /** Nodes per `walkerCount` (Nalee starts two walkers for each): fewer make shorter lines. */
  nodesPerWalker: [number, number];
  /** Chance that a plot's walkers all run straight, with no squiggly ones. */
  flat: number;
}

const WALKERS: Record<PlotKind, WalkerMix> = {
  green: { nodesPerWalker: [60, 180], flat: 0.5 },
  crop: { nodesPerWalker: [80, 240], flat: 1 },
  earth: { nodesPerWalker: [800, 1600], flat: 1 },
};

/**
 * Spacing of the squiggle in the roads: finer than the fields', so the narrow
 * strip holds five rows, enough for a line to turn in.
 */
export const ROAD_SPACING = 2 / 3;
const ROAD_LINE_WEIGHT = 0.5;
const ROAD_NODES_PER_WALKER = 40;
/**
 * Roads are filled in stretches of about this many columns: Nalee's cost grows
 * with the square of its nodes, and a whole road would be the slowest fill.
 */
const ROAD_STRETCH = 60;
/** A plot with fewer rows than this has its furrows centred; with more, half a row does not show. */
const CENTRED_FURROWS = 10;

/** Nalee's world coordinates go unused here: the lines are read off its lattice. */
const onLattice: DomainToWorld = (x, y) => [x, y];

/**
 * Builds a fill. Nalee draws on the shared generator, so this seeds it and
 * leaves it seeded: nothing else may count on the shared sequence.
 */
export function buildFill(spec: FillSpec): Fill {
  Random.setSeed(spec.seed);
  return spec.kind === 'road' ? buildRoad(spec) : buildPlot(spec);
}

function buildPlot({ kind, w, h, columns, rows, colors }: PlotFillSpec): Fill {
  const area: LatticeRect = { x: 0, y: 0, w: columns, h: rows };
  const inside = clipDomain(makeDomain([area.w, area.h], onLattice), plotPolygon(area));
  const nodes = kind === 'earth' ? furrows(inside, area) : inside;

  // These come first and do not depend on the spacing, so a plot keeps its
  // character when it is filled again at another one.
  const weight = Random.range(...LINE_WEIGHT[kind]);
  const flat = Random.chance(WALKERS[kind].flat);
  const nodesPerWalker = Random.range(...WALKERS[kind].nodesPerWalker);

  const paths = walk(nodes, colors, {
    resolution: [area.w, area.h],
    walkerCount: Math.max(1, Math.round(nodes.length / nodesPerWalker)),
    flat,
  });
  const along: Coord = area.w >= area.h ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const closed = paths.map(({ color, path }) => ({
    color,
    path: kind === 'earth' ? closeBreaks(path, along) : path,
  }));
  const [stepX, stepY] = [w / columns, h / rows];
  return { weight, step: Math.min(stepX, stepY), lines: toLines(closed, stepX, stepY) };
}

function buildRoad({ columns, rows, spacing, colors }: RoadFillSpec): Fill {
  const resolution = [columns - 1, rows - 1];
  const nodes = makeDomain(resolution, onLattice);
  const paths = walk(nodes, colors, {
    resolution,
    walkerCount: Math.max(1, Math.round(nodes.length / ROAD_NODES_PER_WALKER)),
    walkerType: 'turning',
    flat: false, // required, but has no effect on turning walkers
  });
  return { weight: ROAD_LINE_WEIGHT, step: spacing, lines: toLines(paths, spacing, spacing) };
}

/**
 * Cuts a road into stretches on one fine lattice centred in it, as many rows as
 * fit with their line width. Lengthwise the lines stop half a plan cell short of
 * the road they meet. `seed` is the plan's.
 *
 * `fineness` is the spacing asked for, against the usual. The road takes the
 * nearest that fills its width with whole rows, so few fits differ. How many
 * stretches there are, and their seeds, do not depend on it.
 */
export function roadStretches(
  road: Way,
  seed: string,
  colors: string[],
  fineness = 1,
): RoadStretch[] {
  const alongX = road.along === 'x';
  const [length, width] = alongX ? [road.w, road.h] : [road.h, road.w];
  const rows = Math.max(1, Math.floor(width / (ROAD_SPACING * fineness) - ROAD_LINE_WEIGHT) + 1);
  const spacing = width / (rows - 1 + ROAD_LINE_WEIGHT);
  const columns = Math.max(1, Math.round((length - 1) / spacing));
  const startAlong = 0.5 + spacing / 2;
  const startAcross = (width - (rows - 1) * spacing) / 2;

  const count = Math.max(1, Math.round((length - 1) / ROAD_SPACING / ROAD_STRETCH));
  const line = (i: number) => Math.round((i * columns) / count);
  return Array.from({ length: count }, (_, i) => {
    const [from, size] = [line(i), line(i + 1) - line(i)];
    const along = startAlong + from * spacing;
    const [x, y] = alongX
      ? [road.x + along, road.y + startAcross]
      : [road.x + startAcross, road.y + along];
    const [across, down] = alongX ? [size, rows] : [rows, size];
    return {
      x,
      y,
      w: (across - 1) * spacing,
      h: (down - 1) * spacing,
      spec: {
        kind: 'road',
        seed: `${seed}/road/${road.x},${road.y}/${i}`,
        columns: across,
        rows: down,
        spacing,
        colors,
      },
    };
  });
}

/**
 * The spec that fills a plot of the plan grown from `seed`. Its place on the plan
 * is its identity. `spacing`, in plan cells, can be anything: the plot takes the
 * nearest that fits it a whole number of times each way.
 */
export function plotFillSpec(
  { kind, x, y, w, h }: Plot,
  seed: string,
  colors: string[],
  spacing = 1,
): FillSpec {
  const steps = (length: number) => Math.max(2, Math.round(length / spacing));
  // Furrows run on every other row, so an even number leaves the same margin on both sides.
  const across = (length: number) =>
    kind === 'earth' && steps(length) < CENTRED_FURROWS
      ? 2 * Math.round(steps(length) / 2)
      : steps(length);
  const [columns, rows] = w >= h ? [steps(w), across(h)] : [across(w), steps(h)];
  return { kind, seed: `${seed}/plot/${x},${y}`, w, h, columns, rows, colors };
}

interface WalkedPath {
  color: string;
  path: Coord[];
}

type WalkConfig = Pick<Config, 'resolution' | 'walkerCount' | 'walkerType' | 'flat'>;

/** Runs a Nalee system over `nodes` and returns where its walkers went. */
function walk(nodes: Node[], colors: string[], config: WalkConfig): WalkedPath[] {
  const system = createNaleeSystem(
    nodes,
    // The rest only matters to Nalee's own drawing.
    { ...config, size: 1, stepSize: 0, padding: 0, pathStyle: 'solidStyle', quiet: true },
    onLattice,
    colors,
  );
  return system.walkers.map(({ color, path }) => ({ color, path }));
}

/**
 * Keeps every other row along the plot's long side, plus one node joining each
 * pair of rows at alternate ends, so a walker can only plough up and down.
 */
function furrows(nodes: Node[], plot: LatticeRect): Node[] {
  const lengthwise = plot.w >= plot.h;
  const start = lengthwise ? plot.x + 1 : plot.y + 1;
  const end = lengthwise ? plot.x + plot.w - 1 : plot.y + plot.h - 1;
  const firstRow = lengthwise ? plot.y + 1 : plot.x + 1;
  const lastRow = lengthwise ? plot.y + plot.h - 1 : plot.x + plot.w - 1;

  return nodes.filter(({ x, y }) => {
    const [along, across] = lengthwise ? [x, y] : [y, x];
    const row = across - firstRow;
    if (row % 2 === 0) return true;
    return across < lastRow && along === (row % 4 === 1 ? end : start);
  });
}

/**
 * Runs both ends of a furrow on by half a cell, so it meets the next walker's
 * line in the same row instead of leaving a break. At the end of a row its round
 * cap passes the underlay's edge, so furrows are drawn clipped to the underlay.
 */
function closeBreaks(path: Coord[], along: Coord): Coord[] {
  const last = path.length - 1;
  const [{ x, y }] = path;
  if (last === 0) {
    return [
      { x: x - along.x / 2, y: y - along.y / 2 },
      { x: x + along.x / 2, y: y + along.y / 2 },
    ];
  }
  const beyond = (a: Coord, b: Coord): Coord => ({
    x: a.x + (a.x - b.x) / 2,
    y: a.y + (a.y - b.y) / 2,
  });
  return [beyond(path[0], path[1]), ...path, beyond(path[last], path[last - 1])];
}

/** Scales paths to plan cells, keeping only their corners, and groups them by colour. */
function toLines(paths: WalkedPath[], stepX: number, stepY: number): FillLine[] {
  const lines = paths.map(({ color, path }): FillLine => {
    const corners = path.filter(({ x, y }, i) => {
      const [before, after] = [path[i - 1], path[i + 1]];
      if (!before || !after) return true;
      // Straight on if the turn between the two steps has no area.
      return (x - before.x) * (after.y - y) !== (y - before.y) * (after.x - x);
    });
    const length = path.slice(1).reduce((sum, { x, y }, i) => {
      return sum + Math.hypot((x - path[i].x) * stepX, (y - path[i].y) * stepY);
    }, 0);
    return {
      color,
      points: corners.flatMap(({ x, y }) => [x * stepX, y * stepY]),
      length,
    };
  });
  return lines.sort((a, b) => Number(a.color > b.color) - Number(a.color < b.color));
}
