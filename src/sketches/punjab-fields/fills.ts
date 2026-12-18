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
 * A plot whose colours bring blossoms (the marigold field) also has square
 * blossoms dotted along its lines, about a line's spacing apart. A speckled plot
 * has the same marks as flecks, thinned out by noise across the plot, so they
 * are thick in some places and almost gone in others. A patchy plot has one
 * or two rectangles, on the lattice, where its lines change colour.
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
  /** Blossoms along the lines pick from these; none if absent. */
  blossoms?: string[];
  /** Thins the blossoms into uneven flecks, with some of `shade` where they are thin. */
  speckle?: Speckle;
  /** Where the lines take another colour, in plan cells from the plot's corner. */
  tints?: Tint[];
}

export interface Speckle {
  shade: string;
}

/** A rectangle of a plot, on whole plan cells, where its lines are `color`. */
export interface Tint extends LatticeRect {
  color: string;
}

/** What a plot may carry besides its lines: picked colours, which `plotFillSpec` places. */
export interface PlotMarks {
  blossoms?: string[];
  speckle?: Speckle;
  /** Colours for one or two tinted rectangles. */
  tints?: string[];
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

/** The blossoms of one colour. */
export interface BlossomGroup {
  color: string;
  /** Their middles, as x, y, x, y, ... */
  points: number[];
  /** For each, how far along its line it sits, 0 to 1: it opens once the line has grown that far. */
  opens: number[];
}

export interface Fill {
  /** Line width as a share of `step`. */
  weight: number;
  /** Between neighbouring lines, in plan cells. */
  step: number;
  /** Grouped by colour. */
  lines: FillLine[];
  /** Grouped by colour; only on plots whose spec asks for them. */
  blossoms?: BlossomGroup[];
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
/** From one blossom to the next along a line, in steps, picked from this range each time. */
const BLOSSOM_GAP: [number, number] = [0.55, 1.05];
/** How far a blossom may sit off its line, either side, in steps: well short of the next line. */
const BLOSSOM_DRIFT = 0.2;
/**
 * Flecks: how often the noise that thins them turns, per plan cell, so a patch
 * of thick or thin flecks is several cells across. Its second octave is finer.
 */
const SPECKLE_FREQUENCY = 0.07;
/** At its thickest a speckled plot keeps this share of the blossoms a marigold field has. */
const SPECKLE_PEAK = 0.6;
/** Where flecks are thinnest, this share of the dropped ones come back in the shade colour. */
const SPECKLE_SHADE = 0.12;
/** A tinted rectangle's sides, as a share of the plot's, picked from this range. */
const TINT_SIZE: [number, number] = [0.3, 0.6];
/** Chance that a patchy plot has a second tinted rectangle. */
const SECOND_TINT = 0.5;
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

function buildPlot({
  kind,
  seed,
  w,
  h,
  columns,
  rows,
  colors,
  blossoms,
  speckle,
  tints,
}: PlotFillSpec): Fill {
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
  const step = Math.min(stepX, stepY);
  const plain = toLines(closed, stepX, stepY);
  const lines = tints ? tintLines(plain, tints) : plain;
  if (!blossoms?.length) return { weight, step, lines };
  return {
    weight,
    step,
    lines,
    blossoms: blossomsAlong(lines, step, blossoms, `${seed}/blossoms`, speckle),
  };
}

/**
 * How thick flecks are at a place on the plot, 0 to 1, from two octaves of noise
 * seeded by the plot. It is read in plan cells, so it does not move with the
 * spacing: zoomed out, the same places are thick and thin.
 */
export function speckleDensity(seed: string): (x: number, y: number) => number {
  const noise = Random.createRandom(seed);
  return (x, y) => {
    const n =
      noise.noise2D(x, y, SPECKLE_FREQUENCY) + 0.5 * noise.noise2D(x, y, 2.3 * SPECKLE_FREQUENCY);
    // About -1 to 1, mostly nearer 0: a narrow band of it runs from none to all.
    const t = Math.min(1, Math.max(0, (n / 1.5 + 0.15) / 0.4));
    return t * t * (3 - 2 * t);
  };
}

/**
 * Dots blossoms along the lines, a little more than every half step to every
 * step, each nudged a little off its line. They have their own generator, so
 * the lines are the same with them or without. With `speckle` each is kept by
 * the chance `speckleDensity` gives its place; where that is low a few dropped
 * ones come back in the shade colour.
 */
function blossomsAlong(
  lines: FillLine[],
  step: number,
  colors: string[],
  seed: string,
  speckle?: Speckle,
): BlossomGroup[] {
  const rng = Random.createRandom(seed);
  const density = speckle && speckleDensity(`${seed}/speckle`);
  const groups = new Map<string, BlossomGroup>(
    [...colors, ...(speckle ? [speckle.shade] : [])].map((color) => [
      color,
      { color, points: [], opens: [] },
    ]),
  );
  const add = (x: number, y: number, opens: number) => {
    let color: string | undefined;
    if (speckle && density) {
      const thick = density(x, y);
      if (rng.chance(thick * SPECKLE_PEAK)) color = rng.pick(colors);
      else if (rng.chance(SPECKLE_SHADE * (1 - thick))) color = speckle.shade;
      else return;
    }
    const group = groups.get(color ?? rng.pick(colors))!;
    const drift = () => rng.range(-BLOSSOM_DRIFT, BLOSSOM_DRIFT) * step;
    group.points.push(x + drift(), y + drift());
    group.opens.push(opens);
  };

  lines.forEach(({ points }) => {
    const corners = points.length / 2;
    const segments = Array.from({ length: corners - 1 }, (_, i) =>
      Math.hypot(points[2 * i + 2] - points[2 * i], points[2 * i + 3] - points[2 * i + 1]),
    );
    const length = segments.reduce((a, b) => a + b, 0);
    if (length === 0) {
      add(points[0], points[1], 0);
      return;
    }
    // Where along the line the next blossom goes, and the segment that holds it.
    let at = rng.range(0, BLOSSOM_GAP[1]) * step;
    let segment = 0;
    let start = 0;
    while (at <= length) {
      while (segment < segments.length - 1 && start + segments[segment] < at) {
        start += segments[segment++];
      }
      const t = segments[segment] === 0 ? 0 : Math.min(1, (at - start) / segments[segment]);
      const [ax, ay, bx, by] = points.slice(2 * segment, 2 * segment + 4);
      add(ax + (bx - ax) * t, ay + (by - ay) * t, at / length);
      at += rng.range(...BLOSSOM_GAP) * step;
    }
  });
  return [...groups.values()].filter(({ points }) => points.length > 0);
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
  { blossoms, speckle, tints }: PlotMarks = {},
): FillSpec {
  const steps = (length: number) => Math.max(2, Math.round(length / spacing));
  // Furrows run on every other row, so an even number leaves the same margin on both sides.
  const across = (length: number) =>
    kind === 'earth' && steps(length) < CENTRED_FURROWS
      ? 2 * Math.round(steps(length) / 2)
      : steps(length);
  const [columns, rows] = w >= h ? [steps(w), across(h)] : [across(w), steps(h)];
  const spec: PlotFillSpec = { kind, seed: `${seed}/plot/${x},${y}`, w, h, columns, rows, colors };
  if (tints?.length) return { ...spec, tints: placeTints(spec.seed, w, h, tints) };
  if (!blossoms) return spec;
  return speckle ? { ...spec, blossoms, speckle } : { ...spec, blossoms };
}

/**
 * One or two rectangles on whole plan cells inside a plot `w` by `h`, each of a
 * colour picked from `colors`. They are seeded by the plot alone, so they do not
 * move with the spacing.
 */
function placeTints(seed: string, w: number, h: number, colors: string[]): Tint[] {
  const rng = Random.createRandom(`${seed}/tints`);
  const count = rng.chance(SECOND_TINT) ? 2 : 1;
  return Array.from({ length: count }, () => {
    const [tw, th] = [w, h].map((side) => Math.max(1, Math.round(side * rng.range(...TINT_SIZE))));
    return {
      x: rng.rangeFloor(0, w - tw + 1),
      y: rng.rangeFloor(0, h - th + 1),
      w: tw,
      h: th,
      color: rng.pick(colors),
    };
  });
}

/**
 * Cuts each line where it crosses the edge of a tint, and gives the pieces
 * inside a tint its colour; where tints overlap the first wins. The pieces of
 * one colour in a row stay one line.
 */
function tintLines(lines: FillLine[], tints: Tint[]): FillLine[] {
  const colorAt = (x: number, y: number, color: string) =>
    tints.find((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)?.color ?? color;
  const pieces: { color: string; points: number[] }[] = [];
  lines.forEach(({ color, points }) => {
    if (points.length === 2) {
      pieces.push({ color: colorAt(points[0], points[1], color), points });
      return;
    }
    let piece: { color: string; points: number[] } | undefined;
    for (let i = 2; i < points.length; i += 2) {
      const [ax, ay, bx, by] = points.slice(i - 2, i + 2);
      const at = (t: number) => [ax + (bx - ax) * t, ay + (by - ay) * t];
      // Where the segment crosses an edge of any tint, as a share of the way along it.
      const cuts = tints.flatMap((t) => [
        ...(bx !== ax ? [t.x, t.x + t.w].map((edge) => (edge - ax) / (bx - ax)) : []),
        ...(by !== ay ? [t.y, t.y + t.h].map((edge) => (edge - ay) / (by - ay)) : []),
      ]);
      const stops = [0, ...cuts.filter((t) => t > 0 && t < 1).sort((a, b) => a - b), 1];
      for (let j = 1; j < stops.length; j++) {
        if (stops[j] === stops[j - 1]) continue;
        const [mx, my] = at((stops[j - 1] + stops[j]) / 2);
        const pieceColor = colorAt(mx, my, color);
        if (piece?.color !== pieceColor) {
          piece = { color: pieceColor, points: at(stops[j - 1]) };
          pieces.push(piece);
        }
        piece.points.push(...at(stops[j]));
      }
    }
  });
  return pieces
    .map(({ color, points }): FillLine => {
      let length = 0;
      for (let i = 2; i < points.length; i += 2) {
        length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
      }
      return { color, points, length };
    })
    .sort((a, b) => Number(a.color > b.color) - Number(a.color < b.color));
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
