/**
 * Fields of Punjab: farmland from straight above. One tilted lattice covers the
 * canvas; `layout.ts` cuts it into plots and each plot is filled by its own
 * Nalee system (`fills.ts`), seeded by the plot's own place so that no plot
 * depends on another.
 *
 * Under its lines each plot is solid in a deeper shade of their colour, so bare
 * dirt shows only in the bunds and along the ways.
 *
 * Roads are filled too, by finer lines that keep turning. Laneways are too narrow.
 *
 * `overlays.ts` lays roads, laneways, bushes and trees over them; `LAYERS` turns each off.
 * `panel.ts` changes the seed and turns the grow-in on and off while it runs.
 */
import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import type { DomainToWorld } from '../nalee';
import { buildFill, plotFillSpec, roadStretches } from './fills';
import type { Fill, FillLine } from './fills';
import { createFieldLayout, createTiltedLattice, plotPolygon } from './layout';
import type { LatticeRect, Plot } from './layout';
import { createOverlays, wayGrownAt } from './overlays';
import { createPanel } from './panel';
import type { PanelParams } from './panel';
import { fieldPalette, overlayPalette } from './palette';
import type { PlotColors } from './palette';

/** The seed the panel starts from. */
const SEED = 'punjab';
/** Where the panel's switch starts: true grows the picture in, false shows it finished at once. */
const ANIMATE = false;
/** Angle of the whole patchwork, in degrees. */
const TILT = 35;
/**
 * Spacing of the plan in canvas units: plots, ways and plants are laid out on
 * this lattice, so it sets their size.
 */
const PLAN_CELL = 4;
/** Plots closer than this, in plan cells, count as neighbours: wider than a laneway. */
const NEIGHBOUR_GAP = 3;
/** How much is planted, 0 to 1: the share of boundary stretches and plot corners with trees or bushes. */
const PLANTING_DENSITY = 0.06;
/** Switch a layer off here. A plant's shadow goes with it. */
const LAYERS = {
  roads: true,
  laneways: true,
  bushes: true,
  trees: true,
};

/** The picture is finished at this playhead and holds for the rest of the loop. */
const GROWN_AT = 0.7;
/** Share of the growing time that one plot takes; the rest staggers the plots. */
const PLOT_SPAN = 0.45;
/** How far a plot's solid colour stays clear of its edge, in plan cells. */
const UNDERLAY_INSET = 0.5;
/** Share of the growing time that a plot's underlay takes to come up, ahead of its lines. */
const UNDERLAY_SPAN = 0.12;

/** Whether only a bund or a laneway lies between two plots. */
const areNeighbours = (a: LatticeRect, b: LatticeRect) =>
  a.x < b.x + b.w + NEIGHBOUR_GAP &&
  b.x < a.x + a.w + NEIGHBOUR_GAP &&
  a.y < b.y + b.h + NEIGHBOUR_GAP &&
  b.y < a.y + a.h + NEIGHBOUR_GAP;

/**
 * Picks each plot's colours among those its neighbours of the same kind use
 * least, so plots side by side stay apart.
 */
function colorPlots(plots: Plot[], seed: string): PlotColors[] {
  const rng = Random.createRandom(seed);
  const picked: PlotColors[] = [];
  plots.forEach((plot) => {
    const options = fieldPalette.plots[plot.kind];
    const taken = picked.filter((_, i) => areNeighbours(plot, plots[i]));
    const uses = options.map((option) => taken.filter((other) => other === option).length);
    const fewest = Math.min(...uses);
    picked.push(rng.pick(options.filter((_, i) => uses[i] === fewest)));
  });
  return picked;
}

/** Makes a plot's outline the current path. */
function traceOutline(context: CanvasRenderingContext2D, outline: Point[]) {
  context.beginPath();
  outline.forEach(([x, y]) => context.lineTo(x, y));
  context.closePath();
}

/** A plot or a stretch of road with its lines, ready to draw at any growth. */
interface Patch extends LatticeRect {
  fill: Fill;
  /** The finished lines, one path for each colour. */
  paths: { color: string; path: Path2D }[];
  /** Solid beneath the lines; a road's is drawn by its overlay. */
  underlay?: string;
  /** Furrows run past the underlay's edge, and are clipped to it. */
  clipped: boolean;
  /** Growth at which it starts, and how much growth it takes. */
  delay: number;
  span: number;
}

function tracePoints(path: Path2D, { points }: FillLine) {
  path.moveTo(points[0], points[1]);
  // A walker boxed in at birth has one node: a hair of length makes the caps draw a dot.
  if (points.length === 2) path.lineTo(points[0] + 0.0025, points[1]);
  for (let i = 2; i < points.length; i += 2) path.lineTo(points[i], points[i + 1]);
}

function createPaths({ lines }: Fill): Patch['paths'] {
  const paths = new Map<string, Path2D>();
  lines.forEach((line) => {
    const path = paths.get(line.color) ?? new Path2D();
    paths.set(line.color, path);
    tracePoints(path, line);
  });
  return [...paths].map(([color, path]) => ({ color, path }));
}

/** Draws each line up to `progress` of its length. Expects the context in plan cells. */
function drawLines(context: CanvasRenderingContext2D, { fill, paths }: Patch, progress: number) {
  if (progress <= 0) return;
  context.lineWidth = fill.lineWidth;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  if (progress === 1) {
    context.setLineDash([]);
    paths.forEach(({ color, path }) => {
      context.strokeStyle = color;
      context.stroke(path);
    });
    return;
  }
  fill.lines.forEach((line) => {
    const path = new Path2D();
    tracePoints(path, line);
    const length = Math.max(1, line.length);
    context.strokeStyle = line.color;
    context.setLineDash([length * progress, length * 2]);
    context.stroke(path);
  });
}

/** Moves the context's origin to a patch's corner and its axes onto the plan's, in plan cells. */
function enterPatch(context: CanvasRenderingContext2D, { x, y }: Patch, toWorld: DomainToWorld) {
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

function drawPatch(
  context: CanvasRenderingContext2D,
  patch: Patch,
  toWorld: DomainToWorld,
  growth: number,
) {
  const { w, h, underlay, clipped, delay, span } = patch;
  context.save();
  enterPatch(context, patch, toWorld);
  if (underlay) {
    traceOutline(context, plotPolygon({ x: 0, y: 0, w, h }, UNDERLAY_INSET));
    context.globalAlpha = eases.sineInOut(progressOf(growth, delay, UNDERLAY_SPAN));
    context.fillStyle = underlay;
    context.fill();
    context.globalAlpha = 1;
    if (clipped) context.clip();
  }
  drawLines(context, patch, eases.sineInOut(progressOf(growth, delay, span)));
  context.restore();
}

const progressOf = (growth: number, delay: number, span: number) =>
  Math.min(1, Math.max(0, (growth - delay) / span));

/** Builds the picture from a seed; the function it returns draws it at a growth of 0 to 1. */
function createScene(props: SketchProps, seed: string): (growth: number) => void {
  const { context, width, height } = props;

  const tilt = (TILT * Math.PI) / 180;
  const { cols, rows, toWorld } = createTiltedLattice({ width, height, cell: PLAN_CELL, tilt });
  const layout = createFieldLayout({
    seed,
    cols,
    rows,
    plantingDensity: PLANTING_DENSITY,
  });
  const { plots, ways } = layout;
  const plotColors = colorPlots(plots, seed);

  const inView = ({ x, y, w, h }: LatticeRect) => {
    const corners = plotPolygon({ x, y, w, h }, 0).map(([cornerX, cornerY]) =>
      toWorld(cornerX, cornerY),
    );
    const xs = corners.map(([cornerX]) => cornerX);
    const ys = corners.map(([, cornerY]) => cornerY);
    return (
      Math.max(...xs) > -PLAN_CELL &&
      Math.min(...xs) < width + PLAN_CELL &&
      Math.max(...ys) > -PLAN_CELL &&
      Math.min(...ys) < height + PLAN_CELL
    );
  };

  const fields = plots.flatMap((plot, index): Patch[] => {
    if (!inView(plot)) return [];
    const { underlay, lines } = plotColors[index];
    const spec = plotFillSpec(plot, seed, lines);
    const fill = buildFill(spec);
    // Plots start in a ragged wave down the lattice.
    const ragged = Random.createRandom(`${spec.seed}/delay`).value();
    const wave = 0.75 * ((plot.y + plot.h / 2) / rows) + 0.25 * ragged;
    const { x, y, w, h } = plot;
    return [
      {
        ...{ x, y, w, h, underlay, fill },
        paths: createPaths(fill),
        clipped: plot.kind === 'earth',
        delay: wave * (1 - PLOT_SPAN),
        span: PLOT_SPAN,
      },
    ];
  });

  // A road's lines start once it has run out to its full length.
  const squiggles = ways
    .filter((way) => LAYERS.roads && way.kind === 'road')
    .flatMap((road) => {
      const delay = wayGrownAt(road, layout);
      return roadStretches(road, seed, overlayPalette.roadLines)
        .filter(inView)
        .map(({ x, y, w, h, spec }): Patch => {
          const fill = buildFill(spec);
          const paths = createPaths(fill);
          return { x, y, w, h, fill, paths, clipped: false, delay, span: 1 - delay };
        });
    });

  const overlays = createOverlays({
    seed,
    layout,
    toWorld,
    cell: PLAN_CELL,
    palette: overlayPalette,
  });

  return (growth: number) => {
    context.fillStyle = fieldPalette.ground;
    context.fillRect(0, 0, width, height);
    if (LAYERS.laneways) overlays.laneways(context, growth);
    if (LAYERS.roads) overlays.roads(context, growth);
    squiggles.forEach((patch) => drawPatch(context, patch, toWorld, growth));
    fields.forEach((patch) => drawPatch(context, patch, toWorld, growth));
    if (LAYERS.bushes) overlays.bushes(context, growth);
    if (LAYERS.trees) overlays.trees(context, growth);
  };
}

export const sketch = (props: SketchProps) => {
  const { wrap } = props;
  const params: PanelParams = { seed: SEED, animate: ANIMATE };
  let draw = createScene(props, params.seed);
  /** Whether the finished picture is already on the canvas, with nothing left to draw. */
  let settled = false;

  /** Draws again: from bare ground if the picture grows in, otherwise finished. */
  const restart = () => {
    settled = false;
    if (!params.animate) {
      props.render();
      return;
    }
    if (wrap.states.paused) props.togglePlay();
    wrap.states.timeResetted = true;
  };

  const removePanel = createPanel({
    params,
    onSeed: () => {
      draw = createScene(props, params.seed);
      restart();
    },
    onAnimate: restart,
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      removePanel();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  // An export asked for from outside (/export, the archive) gets the finished
  // picture, however early it comes. `exportFrame` saves the canvas as it stands.
  // With animate on, the shared runner (`src/index.ts`) also writes a second,
  // part-grown export about two seconds later.
  import.meta.hot?.on('mcp:export', () => {
    draw(1);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: SketchProps) => {
    if (params.animate) {
      draw(Math.min(1, playhead / GROWN_AT));
    } else if (!settled) {
      draw(1);
      settled = true;
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  // The loop always runs, so the panel can start the grow-in; a finished picture skips its frames.
  animate: true,
  duration: 8_000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
};

ssam(sketch as Sketch<'2d'>, settings);
