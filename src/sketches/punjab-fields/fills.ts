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
 * A plot whose colours bring blossoms (the canola field) also has square
 * blossoms dotted along its lines, about a line's spacing apart. A speckled plot
 * has the same marks as flecks, thinned out by noise across the plot, so they
 * are thick in some places and almost gone in others. A patchy plot has one
 * or two rectangles, on the lattice, where its lines change colour. A plot with
 * an edge strip has a band along one long edge, two to four lines deep, where
 * its lines are lighter on a lighter solid, with a broken rim of bright flecks
 * two or three lines deep from the edge and a few short broken rows of them
 * further in.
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
  /** A light band along one long edge, with flecks along it and in a few rows inside. */
  edge?: Edge;
  /**
   * Straight rows along the long side, one on every step across, in place of
   * Nalee's lines: the plot a tractor works (`tractor.ts`).
   */
  straight?: boolean;
}

/** A side of a plot: top and bottom run along x, left and right along y. */
export type Side = 'top' | 'bottom' | 'left' | 'right';

/** The colours of an edge strip. */
export interface EdgeColors {
  /** Solid beneath the strip's lines. */
  underlay: string;
  /** The strip's lines. */
  line: string;
  /** Its flecks pick from these evenly, so a colour given twice is twice as common. */
  flecks: string[];
}

/**
 * A short row of flecks inside a plot, on a lattice line: from `from` to `to`
 * along `along`, at `at` across it, in plan cells.
 */
export interface FleckRow {
  along: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}

/** An edge strip as `plotFillSpec` places it: seeded by the plot, so the same at any spacing. */
export interface Edge extends EdgeColors {
  side: Side;
  /** How many lines deep the strip is, before it is held to a quarter of the plot. */
  depth: number;
  rows: FleckRow[];
}

/** The solid band of an edge strip as a fill draws it, in plan cells from the plot's corner. */
export interface Band extends LatticeRect {
  color: string;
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
  /** An edge strip's colours and the long side it runs along. */
  edge?: EdgeColors & { side: Side };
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
  /** A tinted piece's colour before the tint, so it can be drawn without it. */
  untinted?: string;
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
  /**
   * For each blossom dotted along the lines, the index in `Fill.lines` of the
   * line it is on, so a harvest can take it with its line (`tractor.ts`). The
   * flecks of an edge strip sit on the lattice, not on a line, and have none.
   */
  lines?: number[];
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
  /** An edge strip's solid, laid over the plot's underlay. */
  band?: Band;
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
/** At its thickest a speckled plot keeps this share of the blossoms a canola field has. */
const SPECKLE_PEAK = 0.6;
/** Where flecks are thinnest, this share of the dropped ones come back in the shade colour. */
const SPECKLE_SHADE = 0.12;
/** A tinted rectangle's sides, as a share of the plot's, picked from this range. */
const TINT_SIZE: [number, number] = [0.3, 0.6];
/** Chance that a patchy plot has a second tinted rectangle. */
const SECOND_TINT = 0.5;
/** An edge strip is this many lines deep, picked evenly per plot: mostly three. */
const EDGE_DEPTHS = [2, 3, 3, 3, 4];
/** An edge strip's solid stops this far past its innermost line, in steps. */
const BAND_PAST = 0.35;
/** An edge strip is never deeper than this share of the plot's short side. */
export const EDGE_MAX_SHARE = 1 / 4;
/** A plot whose strip would hold fewer lines than this at the plan's own spacing has none. */
export const EDGE_LEAST_LINES = 2;
/**
 * Chance of a fleck at each node of the strip's lines, and halfway between,
 * from the outermost line in, where the clumps are thickest: the rim is
 * bright two lines deep and thinning on the third.
 */
const RIM_FLECKS = [1, 0.85, 0.55];
/** The same along a row of flecks inside the plot. */
const ROW_FLECKS = 0.6;
/** How far the clumps of the rim, and of the rows inside, spread into the gaps (see `clumps`). */
const RIM_CLUMP_SPREAD = 0.3;
const ROW_CLUMP_SPREAD = 0.15;
/**
 * How often the noise that breaks the rim and rows into clumps turns, per plan
 * cell along them: a clump or a gap is a few cells long.
 */
const CLUMP_FREQUENCY = 0.18;
/** Chances that a strip's plot has short rows of flecks inside it, or one crossing pair. */
const ROWS_CHANCE = 0.4;
const CROSSING_CHANCE = 0.25;
/** A short row's length, as a share of the plot's side it runs along. */
const ROW_LENGTH: [number, number] = [0.15, 0.4];
/** The rows of a crossing pair are longer. */
const CROSSING_LENGTH: [number, number] = [0.3, 0.6];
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
  edge,
  straight,
}: PlotFillSpec): Fill {
  const area: LatticeRect = { x: 0, y: 0, w: columns, h: rows };
  const inside = clipDomain(makeDomain([area.w, area.h], onLattice), plotPolygon(area));
  const nodes = kind === 'earth' ? furrows(inside, area) : inside;

  // These come first and do not depend on the spacing, so a plot keeps its
  // character when it is filled again at another one.
  const weight = Random.range(...LINE_WEIGHT[kind]);
  const flat = Random.chance(WALKERS[kind].flat);
  const nodesPerWalker = Random.range(...WALKERS[kind].nodesPerWalker);

  const [stepX, stepY] = [w / columns, h / rows];
  const step = Math.min(stepX, stepY);
  const plain = straight
    ? toLines(straightRows(area, colors), stepX, stepY)
    : walkPlot(kind, nodes, colors, area, nodesPerWalker, flat, stepX, stepY);
  const tinted = tints ? tintLines(plain, tints) : plain;
  if (edge) {
    const band = edgeBand(edge, w, h, stepX, stepY);
    return {
      weight,
      step,
      lines: tintLines(tinted, [{ ...band.rect, color: edge.line }]),
      blossoms: edgeFlecks(edge, band.lines, columns, rows, stepX, stepY, `${seed}/edge`),
      band: { ...band.rect, color: edge.underlay },
    };
  }
  const lines = tinted;
  if (!blossoms?.length) return { weight, step, lines };
  return {
    weight,
    step,
    lines,
    blossoms: blossomsAlong(lines, step, blossoms, `${seed}/blossoms`, speckle),
  };
}

/** A plot's lines as Nalee's walkers leave them on its nodes. */
function walkPlot(
  kind: PlotKind,
  nodes: Node[],
  colors: string[],
  area: LatticeRect,
  nodesPerWalker: number,
  flat: boolean,
  stepX: number,
  stepY: number,
): FillLine[] {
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
  return toLines(closed, stepX, stepY);
}

/**
 * One straight row on every inside step across a plot's lattice, along its
 * long side from the first inside node to the last, as Nalee's lines run, each
 * of a colour picked from `colors`.
 */
function straightRows({ w, h }: LatticeRect, colors: string[]): WalkedPath[] {
  const alongX = w >= h;
  const [along, across] = alongX ? [w, h] : [h, w];
  return Array.from({ length: across - 1 }, (_, i) => {
    const ends = [1, along - 1].map((a) => (alongX ? { x: a, y: i + 1 } : { x: i + 1, y: a }));
    return { color: Random.pick(colors), path: ends };
  });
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
      { color, points: [], opens: [], lines: [] as number[] },
    ]),
  );
  const add = (x: number, y: number, opens: number, line: number) => {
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
    group.lines?.push(line);
  };

  lines.forEach(({ points }, line) => {
    const corners = points.length / 2;
    const segments = Array.from({ length: corners - 1 }, (_, i) =>
      Math.hypot(points[2 * i + 2] - points[2 * i], points[2 * i + 3] - points[2 * i + 1]),
    );
    const length = segments.reduce((a, b) => a + b, 0);
    if (length === 0) {
      add(points[0], points[1], 0, line);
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
      add(ax + (bx - ax) * t, ay + (by - ay) * t, at / length, line);
      at += rng.range(...BLOSSOM_GAP) * step;
    }
  });
  return [...groups.values()].filter(({ points }) => points.length > 0);
}

/**
 * The band of an edge strip at a spacing: `depth` lines deep from its side, and
 * on past the innermost line a little, but held to `EDGE_MAX_SHARE` of the
 * plot's short side and never less than one line. `lines` is how many it holds.
 */
export function edgeBand(
  { side, depth }: Pick<Edge, 'side' | 'depth'>,
  w: number,
  h: number,
  stepX: number,
  stepY: number,
): { rect: LatticeRect; lines: number } {
  const across = side === 'top' || side === 'bottom' ? stepY : stepX;
  const lines = Math.max(1, Math.min(depth, edgeLinesFit(w, h, across)));
  const deep = (lines + BAND_PAST) * across;
  const rects: Record<Side, LatticeRect> = {
    top: { x: 0, y: 0, w, h: deep },
    bottom: { x: 0, y: h - deep, w, h: deep },
    left: { x: 0, y: 0, w: deep, h },
    right: { x: w - deep, y: 0, w: deep, h },
  };
  return { rect: rects[side], lines };
}

/** How many lines of `step` an edge strip of a plot `w` by `h` holds, held to `EDGE_MAX_SHARE`. */
export const edgeLinesFit = (w: number, h: number, step = 1) =>
  Math.floor((EDGE_MAX_SHARE * Math.min(w, h)) / step - BAND_PAST);

/**
 * How thick the clumps of flecks are at a place along a line of them, 0 to 1:
 * noise read in plan cells, so the clumps and gaps stay put at any spacing.
 * `spread` moves the band where a gap turns into a clump: higher, and the
 * clumps run longer and the gaps shorter.
 */
function clumps(seed: string): (along: number, line: number, spread?: number) => number {
  const noise = Random.createRandom(seed);
  return (along, line, spread = ROW_CLUMP_SPREAD) => {
    const n = noise.noise2D(along, line * 7.3, CLUMP_FREQUENCY);
    // Noise is about -1 to 1: a narrow band of it runs from a gap to a full clump.
    const t = Math.min(1, Math.max(0, (n + spread) / 0.3));
    return t * t * (3 - 2 * t);
  };
}

/**
 * Flecks of an edge strip, on the nodes of the plot's lattice (which its lines
 * all pass through): thickest in clumps along the outermost line, thinning out
 * deeper in the strip, and along each of the strip's rows inside the plot. Each
 * is nudged a little off its node, as blossoms are, and opens as the plot's
 * lines grow past it.
 */
function edgeFlecks(
  { side, rows, flecks }: Edge,
  lines: number,
  columns: number,
  rowCount: number,
  stepX: number,
  stepY: number,
  seed: string,
): BlossomGroup[] {
  const rng = Random.createRandom(seed);
  const clumped = clumps(`${seed}/clumps`);
  const step = Math.min(stepX, stepY);
  const groups = new Map<string, BlossomGroup>(
    flecks.map((color) => [color, { color, points: [], opens: [] }]),
  );
  const add = (x: number, y: number, chance: number, opens: number) => {
    if (!rng.chance(chance)) return;
    const group = groups.get(rng.pick(flecks))!;
    const drift = () => rng.range(-BLOSSOM_DRIFT, BLOSSOM_DRIFT) * step;
    group.points.push(x + drift(), y + drift());
    group.opens.push(opens);
  };
  /** Nodes run 1 to `count - 1` each way: lines never lie on the plot's edge. */
  const node = (i: number, count: number) => Math.min(count - 1, Math.max(1, i));

  // The rim: lattice lines from the edge in.
  const alongX = side === 'top' || side === 'bottom';
  const [alongCount, acrossCount] = alongX ? [columns, rowCount] : [rowCount, columns];
  const [alongStep, acrossStep] = alongX ? [stepX, stepY] : [stepY, stepX];
  const fromFar = side === 'bottom' || side === 'right';
  for (let k = 1; k <= Math.min(lines, RIM_FLECKS.length, acrossCount - 1); k++) {
    const j = fromFar ? acrossCount - k : k;
    for (let i = 2; i <= 2 * (alongCount - 1); i++) {
      const [along, across] = [(i / 2) * alongStep, j * acrossStep];
      const chance = RIM_FLECKS[k - 1] * clumped(along, k, RIM_CLUMP_SPREAD);
      const opens = i / (2 * alongCount);
      if (alongX) add(along, across, chance, opens);
      else add(across, along, chance, opens);
    }
  }

  // Rows inside: on the lattice line nearest each.
  rows.forEach(({ along, at, from, to }, r) => {
    const rowAlongX = along === 'x';
    const [aStep, cStep] = rowAlongX ? [stepX, stepY] : [stepY, stepX];
    const [aCount, cCount] = rowAlongX ? [columns, rowCount] : [rowCount, columns];
    const j = node(Math.round(at / cStep), cCount);
    const first = node(Math.ceil(from / aStep), aCount);
    const last = node(Math.floor(to / aStep), aCount);
    for (let i = 2 * first; i <= 2 * last; i++) {
      const along = (i / 2) * aStep;
      const chance = ROW_FLECKS * clumped(along, 10 + r);
      const opens = i / (2 * aCount);
      if (rowAlongX) add(along, j * cStep, chance, opens);
      else add(j * cStep, along, chance, opens);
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
  { blossoms, speckle, tints, edge }: PlotMarks = {},
): FillSpec {
  const steps = (length: number) => Math.max(2, Math.round(length / spacing));
  // Furrows run on every other row, so an even number leaves the same margin on both sides.
  const across = (length: number) =>
    kind === 'earth' && steps(length) < CENTRED_FURROWS
      ? 2 * Math.round(steps(length) / 2)
      : steps(length);
  const [columns, rows] = w >= h ? [steps(w), across(h)] : [across(w), steps(h)];
  const spec: PlotFillSpec = { kind, seed: `${seed}/plot/${x},${y}`, w, h, columns, rows, colors };
  if (edge) return { ...spec, edge: placeEdge(spec.seed, w, h, edge) };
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
 * An edge strip's depth and its rows of flecks inside the plot, seeded by the
 * plot alone so they do not move with the spacing. Most strips have no rows;
 * some have one to three short rows along the plot's long side, in the middle
 * part of it, and a few one crossing pair: a row each way, through one point.
 */
function placeEdge(
  seed: string,
  w: number,
  h: number,
  { side, ...colors }: EdgeColors & { side: Side },
): Edge {
  const rng = Random.createRandom(`${seed}/edge`);
  // `patches.ts` rolls whether the plot has a strip off this same seed, so this
  // stream's first draw is always low: the depth takes its own seed. The draw is
  // still spent, so the rows inside come out as they always have.
  rng.value();
  const depth = Random.createRandom(`${seed}/edge/depth`).pick(EDGE_DEPTHS);
  const long: 'x' | 'y' = w >= h ? 'x' : 'y';
  const sides = { x: w, y: h };
  const row = (along: 'x' | 'y', share: [number, number], at?: number, middle?: number) => {
    const across = along === 'x' ? sides.y : sides.x;
    const length = sides[along] * rng.range(...share);
    const centre = middle ?? rng.range(length / 2, sides[along] - length / 2);
    return {
      along,
      at: at ?? across * rng.range(0.3, 0.75),
      from: centre - length / 2,
      to: centre + length / 2,
    };
  };
  const roll = rng.value();
  let rows: FleckRow[] = [];
  if (roll < ROWS_CHANCE) {
    rows = Array.from({ length: rng.rangeFloor(1, 4) }, () => row(long, ROW_LENGTH));
  } else if (roll < ROWS_CHANCE + CROSSING_CHANCE) {
    const first = row(long, CROSSING_LENGTH);
    const short: 'x' | 'y' = long === 'x' ? 'y' : 'x';
    const crossAt = rng.range(first.from, first.to);
    rows = [first, row(short, CROSSING_LENGTH, crossAt, first.at)];
  }
  return { ...colors, side, depth, rows };
}

/** A piece of a line in one colour, and the colour it had before any tint. */
interface Piece {
  color: string;
  untinted?: string;
  points: number[];
}

/**
 * Cuts each line where it crosses the edge of a tint, and gives the pieces
 * inside a tint its colour; where tints overlap the first wins. The pieces of
 * one colour in a row stay one line. A tinted piece keeps its colour from
 * before as `untinted`, so the tint can be left off when drawing.
 */
function tintLines(lines: FillLine[], tints: Tint[]): FillLine[] {
  const colorAt = (x: number, y: number, color: string) =>
    tints.find((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)?.color ?? color;
  const pieces: Piece[] = [];
  lines.forEach(({ color, points, untinted }) => {
    const base = untinted ?? color;
    const pieceOf = (pieceColor: string, from: number[]): Piece =>
      pieceColor === color
        ? { color, untinted, points: from }
        : { color: pieceColor, untinted: base, points: from };
    if (points.length === 2) {
      pieces.push(pieceOf(colorAt(points[0], points[1], color), points));
      return;
    }
    let piece: Piece | undefined;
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
          piece = pieceOf(pieceColor, at(stops[j - 1]));
          pieces.push(piece);
        }
        piece.points.push(...at(stops[j]));
      }
    }
  });
  return pieces
    .map(({ color, untinted, points }): FillLine => {
      let length = 0;
      for (let i = 2; i < points.length; i += 2) {
        length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
      }
      return untinted ? { color, untinted, points, length } : { color, points, length };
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
