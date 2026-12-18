/**
 * Patches: the plots and stretches of road of one tile of land, with what it
 * takes to draw each at any growth and zoom. A patch's lines come later than the
 * patch itself: `buildNow` makes them at once, `createFillWorkers` in the
 * background. They are built again when the zoom calls for another number of
 * lines; until those are ready the patch shows the ones it has.
 */
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import type { Coord, DomainToWorld } from '../nalee';
import {
  buildFill,
  EDGE_LEAST_LINES,
  edgeLinesFit,
  plotFillSpec,
  ROAD_SPACING,
  roadStretches,
} from './fills';
import type { EdgeColors, Fill, FillLine, FillSpec, Side } from './fills';
import type { LandTile } from './land';
import { plotPolygon } from './layout';
import type { FieldLayout, LatticeRect, Plot } from './layout';
import type { FieldPalette, OverlayPalette, PlotColors } from './palette';
import { isHarvested, legUpTo } from './tractor';
import type { Harvest } from './tractor';
import type { LineFit } from './zoom';

/** A rectangle in canvas units, upright on the canvas. */
export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What fills a patch at some spacing, and the corner its lines are measured from. */
interface PatchFit {
  at: Coord;
  spec: FillSpec;
}

/** Lines of one colour, traced as one path. */
interface ColorPath {
  color: string;
  path: Path2D;
}

/** A fill with its finished lines traced, one path for each colour. */
interface TracedFill extends Fill, PatchFit {
  paths: ColorPath[];
  /** The same lines without their tints, where some are tinted. */
  untintedPaths?: ColorPath[];
}

/**
 * The marks a plot may carry over its lines, each of which can be left off:
 * the canola field's blossoms, the speckled field's flecks with the patchy
 * field's tinted rectangles, and the edge strips.
 */
export type Texture = 'canola' | 'speckles' | 'edges';

/** Which textures are drawn. One left out is drawn. */
export type TextureSwitches = Partial<Record<Texture, boolean>>;

/** A plot or a stretch of road. Its place is on the whole land's lattice. */
export interface Patch extends LatticeRect {
  kind: FillSpec['kind'];
  /** The fit for a `LineFit` spacing. */
  fitAt(spacing: number): PatchFit;
  /** The fit it should have now: `patchesToBuild` sets it. */
  wanted: PatchFit;
  wantedSpacing: number;
  /** The lines last built, perhaps for another fit. */
  fill?: TracedFill;
  /**
   * Lines built for other fits, kept to swap in at once when one is wanted
   * (`SPARE_FILLS` at most, newest first): those built ahead for a coming zoom,
   * and those the patch had before.
   */
  spare?: TracedFill[];
  /** The fit last asked for ahead (`patchesToPrepare`), and its spacing. */
  ahead?: PatchFit;
  aheadSpacing?: number;
  /** What it covers once tilted. */
  bounds: Bounds;
  /** Solid beneath the lines; a road's is drawn by its overlay. */
  underlay?: string;
  /**
   * Growth at which it starts, and how much growth its lines take. Every patch
   * starts at 0 and takes all of it, so all the fields and roads grow together.
   */
  delay: number;
  span: number;
}

/** Plots closer than this, in plan cells, count as neighbours: wider than a laneway. */
const NEIGHBOUR_GAP = 3;
/** Share of the growing time that a plot's underlay takes to come up, ahead of its lines. */
const UNDERLAY_SPAN = 0.12;
/** How far a plot's solid colour stays clear of its edge, in plan cells. */
const UNDERLAY_INSET = 0.5;
/** A blossom's side against the line width, before it is rounded to whole device pixels. */
const BLOSSOM_SIZE = 1.5;
/** A speckled plot's fleck, the same way: smaller, so the lines show between them. */
const FLECK_SIZE = 1;
/** Share of green plots that are speckled, where the palette has a speckled field. */
export const SPECKLED_SHARE = 1 / 6;
/** Share of the other green plots that are patchy, where the palette has a patchy field. */
export const PATCHY_SHARE = 1 / 8;
/** Share of crop plots that are canola fields, where the palette has one; the rest are drawn green. */
export const CANOLA_SHARE = 1 / 8;
/** Share of plain green plots with a light strip along one long edge, where the palette has one. */
export const EDGE_SHARE = 1 / 5;
/** A yard's lines are this many times as far apart as a field's, so they are only a scuff. */
const YARD_SPARSE = 3;
/** No blossom is smaller than this many device pixels across. */
const BLOSSOM_LEAST = 2;
const MAX_WORKERS = 4;
/** How far a patch's lines may reach outside it, in plan cells, at any zoom. */
export const LINE_REACH = 4;
/**
 * Small fills go to a worker together, up to about this much work at once: the
 * sum of their nodes squared, which is what Nalee's time grows with. This much
 * takes some milliseconds.
 */
const BATCH_WORK = 1e6;

export const overlap = (a: Bounds, b: Bounds) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function boundsOf(points: Point[]): Bounds {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * Making patches
 */

/** A tile's plots; `toWorld` places the whole land's lattice on the canvas. */
export function plotPatches(tile: LandTile, toWorld: DomainToWorld, palette: FieldPalette) {
  const { seed, layout } = tile;
  const picked = colorPlots(layout.plots, seed, palette);
  const colors = picked.map((plain, i) => textured(plain, layout.plots[i], seed, palette));
  const edges = layout.plots.map((plot, i) =>
    colors[i] === picked[i] ? edgeOf(plot, layout, seed, palette.edge) : undefined,
  );
  return layout.plots.map((plot, i): Patch => {
    const placed = place(plot, tile, toWorld);
    const marks = { ...colors[i], edge: edges[i] };
    const fitAt = (spacing: number): PatchFit => ({
      at: placed,
      spec: plotFillSpec(plot, seed, colors[i].lines, spacing, marks),
    });
    return {
      ...placed,
      kind: plot.kind,
      fitAt,
      wanted: fitAt(1),
      wantedSpacing: 1,
      underlay: colors[i].underlay,
      delay: 0,
      span: 1,
    };
  });
}

/**
 * A farmstead's yard in place of a plot: bare packed earth, a flat solid with
 * only a sparse scuff of lines, `YARD_SPARSE` times as far apart as a field's,
 * in a close tone. It grows on the same clock as the plots.
 */
export function yardPatch(plot: Plot, tile: LandTile, toWorld: DomainToWorld, colors: PlotColors) {
  const placed = place(plot, tile, toWorld);
  // Short walkers, some squiggly: scuffs, not furrows or rows.
  const scuffed: Plot = { ...plot, kind: 'green' };
  const fitAt = (spacing: number): PatchFit => ({
    at: placed,
    spec: plotFillSpec(scuffed, `${tile.seed}/yard`, colors.lines, spacing * YARD_SPARSE),
  });
  const patch: Patch = {
    ...placed,
    kind: scuffed.kind,
    fitAt,
    wanted: fitAt(1),
    wantedSpacing: 1,
    underlay: colors.underlay,
    delay: 0,
    span: 1,
  };
  return patch;
}

/** A tile's roads. Their lines grow as the road runs out, over the same time as the plots. */
export function roadPatches(tile: LandTile, toWorld: DomainToWorld, palette: OverlayPalette) {
  const { seed, layout } = tile;
  return layout.ways
    .filter((way) => way.kind === 'road')
    .flatMap((road) => {
      const stretchesAt = (spacing: number) =>
        roadStretches(road, seed, palette.roadLines, spacing).map(({ x, y, spec }): PatchFit => ({
          at: { x: tile.x + x, y: tile.y + y },
          spec,
        }));
      const usual = stretchesAt(1);
      return roadStretches(road, seed, palette.roadLines).map((rect, i): Patch => ({
        ...place(rect, tile, toWorld),
        kind: 'road',
        fitAt: (spacing) => stretchesAt(spacing)[i],
        wanted: usual[i],
        wantedSpacing: 1,
        delay: 0,
        span: 1,
      }));
    });
}

/** Moves a rectangle from its tile's lattice to the land's, and finds what it covers. */
function place({ x, y, w, h }: LatticeRect, tile: LandTile, toWorld: DomainToWorld) {
  const rect: LatticeRect = { x: tile.x + x, y: tile.y + y, w, h };
  const corners = plotPolygon(rect, -LINE_REACH).map(([cornerX, cornerY]) =>
    toWorld(cornerX, cornerY),
  );
  return { ...rect, bounds: boundsOf(corners) };
}

/** Whether only a bund or a laneway lies between two plots. */
const areNeighbours = (a: LatticeRect, b: LatticeRect) =>
  a.x < b.x + b.w + NEIGHBOUR_GAP &&
  b.x < a.x + a.w + NEIGHBOUR_GAP &&
  a.y < b.y + b.h + NEIGHBOUR_GAP &&
  b.y < a.y + a.h + NEIGHBOUR_GAP;

/**
 * Picks each plot's colours among those its neighbours of the same kind use
 * least, so plots side by side stay apart. A road runs between tiles, so a plot
 * has no neighbours outside its own.
 */
function colorPlots(plots: Plot[], seed: string, palette: FieldPalette): PlotColors[] {
  const rng = Random.createRandom(seed);
  const picked: PlotColors[] = [];
  plots.forEach((plot) => {
    const options = optionsFor(plot, seed, palette);
    const taken = picked.filter((_, i) => areNeighbours(plot, plots[i]));
    const uses = options.map((option) => taken.filter((other) => other === option).length);
    const fewest = Math.min(...uses);
    picked.push(rng.pick(options.filter((_, i) => uses[i] === fewest)));
  });
  return picked;
}

/**
 * The colours a plot may take. Where the palette has a canola field, a crop plot
 * is one by a chance seeded by its place alone, and otherwise takes the green
 * colours, kept apart from its green neighbours like any green plot.
 */
function optionsFor(plot: Plot, seed: string, palette: FieldPalette): PlotColors[] {
  if (plot.kind !== 'crop' || !palette.canola) return palette.plots[plot.kind];
  return isCanola(plot, seed, palette) ? [palette.canola] : palette.plots.green;
}

/** Whether a plot is a canola field: a crop plot, by a chance seeded by its place alone. */
export function isCanola(plot: Plot, seed: string, palette: FieldPalette) {
  if (plot.kind !== 'crop' || !palette.canola) return false;
  return Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/canola`).chance(CANOLA_SHARE);
}

/**
 * Swaps some green plots' colours for the palette's speckled field, and some of
 * the rest for its patchy field, by chances seeded by the plot's place alone, so
 * neither the order nor the other plots matter. Without them in the palette
 * nothing changes. Crop plots drawn in the green colours stay plain.
 */
function textured(picked: PlotColors, plot: Plot, seed: string, palette: FieldPalette) {
  return plot.kind === 'green' ? (plotTexture(plot, seed, palette) ?? picked) : picked;
}

/** The speckled or patchy colours a green plot takes, if any. */
function plotTexture(plot: Plot, seed: string, palette: FieldPalette): PlotColors | undefined {
  const rng = Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/texture`);
  // Both are drawn every time, so either palette entry leaves the other's plots alone.
  const [speckled, patchy] = [rng.chance(SPECKLED_SHARE), rng.chance(PATCHY_SHARE)];
  if (speckled && palette.speckled) return palette.speckled;
  if (patchy && palette.patchy) return palette.patchy;
  return undefined;
}

/**
 * Whether a plot is plain ground: an earth plot, or a green one that is neither
 * speckled nor patchy. Crop plots never are, canola or not. Hay mounds stand
 * only on these.
 */
export const isPlainGround = (plot: Plot, seed: string, palette: FieldPalette) =>
  plot.kind === 'earth' || (plot.kind === 'green' && !plotTexture(plot, seed, palette));

/**
 * Gives some plain green plots, by a chance seeded by the plot's place alone, a
 * light strip along one of their long sides: the one that borders a road, a
 * laneway or an earth plot if only one does, and otherwise either. A plot too
 * narrow for a strip of `EDGE_LEAST_LINES` at the plan's own spacing goes
 * without, after the same draws, so no other plot's strip changes.
 */
function edgeOf(
  plot: Plot,
  layout: FieldLayout,
  seed: string,
  colors?: EdgeColors,
): (EdgeColors & { side: Side }) | undefined {
  if (plot.kind !== 'green' || !colors) return undefined;
  const rng = Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/edge`);
  if (!rng.chance(EDGE_SHARE)) return undefined;
  const sides: [Side, Side] = plot.w >= plot.h ? ['top', 'bottom'] : ['left', 'right'];
  const bordered = sides.filter((side) => bordersOpen(plot, side, layout));
  const side = bordered.length === 1 ? bordered[0] : rng.pick(sides);
  if (edgeLinesFit(plot.w, plot.h) < EDGE_LEAST_LINES) return undefined;
  return { ...colors, side };
}

/**
 * Whether a side of a plot looks onto a way or an earth plot, not just a bund
 * with green or crop beyond. The tile's top and left sides look onto the roads
 * between tiles.
 */
function bordersOpen(plot: Plot, side: Side, { plots, ways }: FieldLayout) {
  if ((side === 'top' && plot.y === 0) || (side === 'left' && plot.x === 0)) return true;
  // A strip just outside the side, as deep as the gap a laneway leaves.
  const outside: Record<Side, LatticeRect> = {
    top: { x: plot.x, y: plot.y - NEIGHBOUR_GAP, w: plot.w, h: NEIGHBOUR_GAP },
    bottom: { x: plot.x, y: plot.y + plot.h, w: plot.w, h: NEIGHBOUR_GAP },
    left: { x: plot.x - NEIGHBOUR_GAP, y: plot.y, w: NEIGHBOUR_GAP, h: plot.h },
    right: { x: plot.x + plot.w, y: plot.y, w: NEIGHBOUR_GAP, h: plot.h },
  };
  const near = outside[side];
  const touches = (r: LatticeRect) =>
    r.x < near.x + near.w && near.x < r.x + r.w && r.y < near.y + near.h && near.y < r.y + r.h;
  return ways.some(touches) || plots.some((other) => other.kind === 'earth' && touches(other));
}

/**
 * Filling patches
 */

/** Whether a plot's spec fills it with straight rows. */
const isStraight = (spec: FillSpec) => spec.kind !== 'road' && !!spec.straight;

/** Whether two specs of one patch give the same lines. */
const sameLines = (a: FillSpec, b: FillSpec) =>
  a.columns === b.columns && a.rows === b.rows && isStraight(a) === isStraight(b);

/**
 * Fills a plot with straight rows along its long side from now on, at every
 * spacing, in place of Nalee's lines (`straight` in `fills.ts`): a tractor
 * works it. Any lines it had are dropped, so it is best done before it is
 * first drawn.
 */
export function straighten(patch: Patch) {
  const fitAt = patch.fitAt;
  patch.fitAt = (spacing) => {
    const fit = fitAt(spacing);
    return fit.spec.kind === 'road' ? fit : { ...fit, spec: { ...fit.spec, straight: true } };
  };
  patch.wanted = patch.fitAt(patch.wantedSpacing);
  patch.fill = undefined;
  patch.spare = undefined;
  patch.ahead = undefined;
  patch.aheadSpacing = undefined;
}

const isBuilt = ({ fill, wanted }: Patch) => !!fill && sameLines(fill.spec, wanted.spec);

/** Spare fills a patch keeps besides the one it draws. */
const SPARE_FILLS = 2;

/** Whether a patch has lines for a spec, drawn or spare. */
const holds = ({ fill, spare }: Patch, spec: FillSpec) =>
  (!!fill && sameLines(fill.spec, spec)) || !!spare?.some((kept) => sameLines(kept.spec, spec));

/** Keeps a fill as a spare, newest first, dropping any for the same lines and the oldest past `SPARE_FILLS`. */
function stash(patch: Patch, fill: TracedFill | undefined) {
  if (!fill) return;
  const others = (patch.spare ?? []).filter((kept) => !sameLines(kept.spec, fill.spec));
  patch.spare = [fill, ...others].slice(0, SPARE_FILLS);
}

/** Draws `fill` from now on, keeping the one it had as a spare. */
function swapIn(patch: Patch, fill: TracedFill) {
  const before = patch.fill;
  patch.spare = patch.spare?.filter((kept) => kept !== fill);
  patch.fill = fill;
  if (before !== fill) stash(patch, before);
}

/**
 * Takes in newly built lines: drawn at once if they are what the patch wants,
 * or if it has nothing it wants yet (nearer to it than the lines before);
 * otherwise kept as a spare for when they are wanted.
 */
function takeFill(patch: Patch, fill: TracedFill) {
  if (!isBuilt(patch)) swapIn(patch, fill);
  else stash(patch, fill);
}

/**
 * Fits patches to a spacing and returns those that need new lines for it. A
 * patch with spare lines for it swaps them in at once and needs none.
 */
export function patchesToBuild(patches: Patch[], spacing: number): Patch[] {
  return patches.filter((patch) => {
    if (patch.wantedSpacing !== spacing) {
      patch.wanted = patch.fitAt(spacing);
      patch.wantedSpacing = spacing;
    }
    if (isBuilt(patch)) return false;
    const ready = patch.spare?.find((kept) => sameLines(kept.spec, patch.wanted.spec));
    if (ready) swapIn(patch, ready);
    return !ready;
  });
}

/** Lines to build for a patch at a fit that may not be the one it draws. */
export interface FillJob {
  patch: Patch;
  fit: PatchFit;
}

/**
 * The patches that have no lines yet for a spacing they are not drawn at but
 * soon will be, each with the fit to build ahead. What is built is kept spare,
 * and swapped in by `patchesToBuild` when that spacing comes.
 */
export function patchesToPrepare(patches: Patch[], spacing: number): FillJob[] {
  return patches.flatMap((patch) => {
    if (patch.aheadSpacing !== spacing || !patch.ahead) {
      patch.ahead = patch.fitAt(spacing);
      patch.aheadSpacing = spacing;
    }
    return holds(patch, patch.ahead.spec) ? [] : [{ patch, fit: patch.ahead }];
  });
}

/** Builds the lines patches want, holding up the page until they are done. */
export function buildNow(patches: Patch[]) {
  patches.forEach((patch) =>
    takeFill(patch, traceFill(buildFill(patch.wanted.spec), patch.wanted)),
  );
}

export interface FillWorkers {
  /**
   * Replaces what is to be built next, most wanted first: the patches' wanted
   * lines, then any `ahead` to keep spare. Patches under way are finished anyway.
   */
  want(patches: Patch[], ahead?: FillJob[]): void;
  dispose(): void;
}

/** Builds lines in the background and calls `onFill` each time some patches get theirs. */
export function createFillWorkers(onFill: () => void): FillWorkers {
  const count = Math.min(MAX_WORKERS, Math.max(1, navigator.hardwareConcurrency - 1));
  const workers = Array.from(
    { length: count },
    () => new Worker(new URL('./fill-worker.ts', import.meta.url), { type: 'module' }),
  );
  const idle = [...workers];
  /** The lines under way for each patch, by their columns and rows. */
  const underWay = new Map<Patch, Set<string>>();
  const linesKey = ({ columns, rows }: FillSpec) => `${columns}x${rows}`;
  let queue: FillJob[] = [];

  const nextBatch = (): FillJob[] => {
    const batch: FillJob[] = [];
    let work = 0;
    while (queue.length > 0 && work < BATCH_WORK) {
      const job = queue.shift()!;
      const { patch, fit } = job;
      if (holds(patch, fit.spec) || underWay.get(patch)?.has(linesKey(fit.spec))) continue;
      batch.push(job);
      work += (fit.spec.columns * fit.spec.rows) ** 2;
    }
    return batch;
  };

  const startNext = () => {
    while (idle.length > 0) {
      const batch = nextBatch();
      if (batch.length === 0) return;
      const worker = idle.pop()!;
      // The zoom may move on while these are built. They are used all the same,
      // being nearer to what is wanted than the lines before them.
      batch.forEach(({ patch, fit }) => {
        const keys = underWay.get(patch) ?? new Set<string>();
        underWay.set(patch, keys.add(linesKey(fit.spec)));
      });
      worker.onmessage = ({ data }: MessageEvent<Fill[]>) => {
        batch.forEach(({ patch, fit }, i) => {
          takeFill(patch, traceFill(data[i], fit));
          const keys = underWay.get(patch);
          keys?.delete(linesKey(fit.spec));
          if (keys?.size === 0) underWay.delete(patch);
        });
        idle.push(worker);
        startNext();
        onFill();
      };
      worker.postMessage(batch.map(({ fit }) => fit.spec));
    }
  };

  return {
    want: (patches, ahead = []) => {
      queue = [...patches.map((patch) => ({ patch, fit: patch.wanted })), ...ahead];
      startNext();
    },
    dispose: () => workers.forEach((worker) => worker.terminate()),
  };
}

function traceFill(fill: Fill, fit: PatchFit): TracedFill {
  const traced = { ...fill, ...fit, paths: tracePaths(fill.lines, (line) => line.color) };
  if (!fill.lines.some((line) => line.untinted)) return traced;
  return { ...traced, untintedPaths: tracePaths(fill.lines, lineColor(false)) };
}

/** Traces lines into one path per colour, as `colorOf` has them. */
function tracePaths(lines: FillLine[], colorOf: (line: FillLine) => string): ColorPath[] {
  const paths = new Map<string, Path2D>();
  lines.forEach((line) => {
    const color = colorOf(line);
    const path = paths.get(color) ?? new Path2D();
    paths.set(color, path);
    traceLine(path, line);
  });
  return [...paths].map(([color, path]) => ({ color, path }));
}

/** A line's colour, with its tint or without. */
const lineColor = (tinted: boolean) => (line: FillLine) =>
  tinted ? line.color : (line.untinted ?? line.color);

/** The texture a fill's spec gives it, if any. */
export function textureOf(spec: FillSpec): Texture | undefined {
  if (spec.kind === 'road') return undefined;
  if (spec.edge) return 'edges';
  if (spec.tints || spec.speckle) return 'speckles';
  if (spec.blossoms) return 'canola';
  return undefined;
}

function traceLine(path: Path2D, { points }: FillLine) {
  path.moveTo(points[0], points[1]);
  // A walker boxed in at birth has one node: a hair of length makes the caps draw a dot.
  if (points.length === 2) path.lineTo(points[0] + 0.0025, points[1]);
  for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
}

/**
 * Drawing patches
 */

/**
 * What a tractor has harvested of a patch's lines (`tractor.ts`): asked of the
 * fill drawn, as the lines differ from one zoom to the next. Harvested
 * stretches are drawn again in `colors`, picked line by line, and the
 * blossoms on them are gone.
 */
export interface PatchHarvest {
  of: (fill: Fill) => Harvest | undefined;
  colors: string[];
}

/**
 * Draws a patch as far as it is grown and built, its lines as wide as `fit` has
 * them. A plot whose texture `textures` switches off keeps its lines and solid,
 * in their own colours, without the texture's marks, tints or strip. With a
 * `harvest`, once its lines are grown, those a tractor has driven are stubble.
 */
export function drawPatch(
  context: CanvasRenderingContext2D,
  patch: Patch,
  toWorld: DomainToWorld,
  growth: number,
  fit: LineFit,
  textures: TextureSwitches = {},
  harvest?: PatchHarvest,
) {
  const { kind, w, h, underlay, fill, delay, span } = patch;
  const texture = fill && textureOf(fill.spec);
  const textured = !texture || textures[texture] !== false;
  context.save();
  enterPatch(context, fill?.at ?? patch, toWorld);
  if (underlay) {
    context.beginPath();
    plotPolygon({ x: 0, y: 0, w, h }, UNDERLAY_INSET).forEach(([x, y]) => context.lineTo(x, y));
    context.closePath();
    context.globalAlpha = eases.sineInOut(progress(growth, delay, UNDERLAY_SPAN));
    context.fillStyle = underlay;
    context.fill();
    // An edge strip's solid, inside the underlay's edge.
    if (fill?.band && textured) {
      context.save();
      context.clip();
      context.fillStyle = fill.band.color;
      context.fillRect(fill.band.x, fill.band.y, fill.band.w, fill.band.h);
      context.restore();
    }
    context.globalAlpha = 1;
    // Furrows run on past the underlay's edge.
    if (kind === 'earth') context.clip();
  }
  if (fill) {
    const spacing = fit.spacing * (kind === 'road' ? ROAD_SPACING : 1);
    // By the spacing asked for, so the width changes smoothly while the number of
    // lines steps; but never so wide that lines kept from another zoom close up.
    const width = fill.weight * fit.coverage * Math.min(fill.step, spacing);
    context.lineWidth = Math.max(fit.leastWidth, width);
    const grown = eases.sineInOut(progress(growth, delay, span));
    drawLines(context, fill, grown, textured);
    const harvested = grown === 1 ? harvest?.of(fill) : undefined;
    if (harvested && harvest) drawHarvest(context, harvested, harvest.colors);
    if (textured) drawBlossoms(context, fill, context.lineWidth, grown, harvested);
  }
  context.restore();
}

/**
 * Strokes the harvested stretches over the lines, as wide as they are, each in
 * a colour picked by its line: the runs driven whole, then the one the tractor
 * is on as far as it has got. Expects the context in plan cells, as the lines.
 */
function drawHarvest(context: CanvasRenderingContext2D, harvest: Harvest, colors: string[]) {
  const paths = colors.map(() => new Path2D());
  const trace = (line: number, points: number[]) => {
    const path = paths[line % colors.length];
    path.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
  };
  harvest.full.forEach(({ line, points }) => trace(line, points));
  if (harvest.partial) {
    const { leg, done } = harvest.partial;
    if (done > 0) trace(leg.line, legUpTo(leg, done));
  }
  context.setLineDash([]);
  paths.forEach((path, i) => {
    context.strokeStyle = colors[i];
    context.stroke(path);
  });
}

/**
 * Draws each blossom whose place on its line has grown in, as a square upright
 * on the canvas, a whole number of device pixels across and on whole device
 * pixels, as the block plants are. Expects the context in plan cells.
 */
function drawBlossoms(
  context: CanvasRenderingContext2D,
  { blossoms, spec }: TracedFill,
  lineWidth: number,
  grown: number,
  harvested?: Harvest,
) {
  if (!blossoms || grown <= 0) return;
  const m = context.getTransform();
  const perCell = Math.hypot(m.a, m.b);
  const share = spec.kind !== 'road' && (spec.speckle || spec.edge) ? FLECK_SIZE : BLOSSOM_SIZE;
  const size = Math.max(BLOSSOM_LEAST, Math.round(lineWidth * share * perCell));
  const half = size / 2;
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  blossoms.forEach(({ color, points, opens, lines }) => {
    context.beginPath();
    opens.forEach((open, i) => {
      if (open > grown) return;
      // Harvested with the line it was on.
      if (harvested && lines && isHarvested(harvested, lines[i], open)) return;
      const [x, y] = [points[2 * i], points[2 * i + 1]];
      const left = Math.round(m.a * x + m.c * y + m.e - half);
      const top = Math.round(m.b * x + m.d * y + m.f - half);
      context.rect(left, top, size, size);
    });
    context.fillStyle = color;
    context.fill();
  });
  context.restore();
}

const progress = (growth: number, delay: number, span: number) =>
  Math.min(1, Math.max(0, (growth - delay) / span));

/** Moves the context's origin to a corner of the plan and its axes onto the lattice, in plan cells. */
function enterPatch(context: CanvasRenderingContext2D, { x, y }: Coord, toWorld: DomainToWorld) {
  const [originX, originY] = toWorld(x, y);
  const [rightX, rightY] = toWorld(x + 1, y);
  const [downX, downY] = toWorld(x, y + 1);
  context.transform(
    rightX - originX,
    rightY - originY,
    downX - originX,
    downY - originY,
    originX,
    originY,
  );
}

/** Draws each line up to `grown` of its length, tinted or not. Expects the context in plan cells. */
function drawLines(
  context: CanvasRenderingContext2D,
  fill: TracedFill,
  grown: number,
  tinted: boolean,
) {
  if (grown <= 0) return;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  if (grown === 1) {
    context.setLineDash([]);
    const paths = tinted ? fill.paths : (fill.untintedPaths ?? fill.paths);
    paths.forEach(({ color, path }) => {
      context.strokeStyle = color;
      context.stroke(path);
    });
    return;
  }
  const colorOf = lineColor(tinted);
  fill.lines.forEach((line) => {
    const path = new Path2D();
    traceLine(path, line);
    const length = Math.max(1, line.length);
    context.strokeStyle = colorOf(line);
    context.setLineDash([length * grown, length * 2]);
    context.stroke(path);
  });
}
