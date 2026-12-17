/**
 * Punjab Fields — Weave. Each plot holds dense or open Nalee linework on its
 * own lattice within the tilted patchwork.
 *
 *   green  every node, dense lines
 *   crop   every node, lighter and thinner, straight runs
 *   earth  every other row, joined at alternate ends: a ploughman's path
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
import { formatHex, interpolate } from 'culori';
import eases from 'eases';
import { palettes } from '../../colors/mindful-palettes';
import { createNaleeSystem, makeDomain } from '../nalee';
import type { Config, DomainToWorld, Node, Walker } from '../nalee';
import { createFieldLayout, createTiltedLattice, plotPolygon } from './layout';
import type { LatticeRect, Plot, PlotKind, Way } from './layout';
import { createOverlays, wayGrownAt } from './overlays';
import { createPanel } from './panel';
import type { PanelParams } from './panel';
import { overlayPalette } from './palette';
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
interface LineProfile {
  spacing: number;
  weight: [number, number];
}

const config = {
  denseShare: 0.35,
  dense: { spacing: 4, weight: [0.48, 0.62] } satisfies LineProfile,
  open: { spacing: 8, weight: [0.61, 0.72] } satisfies LineProfile,
  underlayMix: 0.24,
  lineMix: [0.7, 0.9],
};

const [yellow, rust, amber, teal, indigo, flax, ground] = palettes[1];
const weavePalette: PlotColors[] = [yellow, rust, amber, teal, indigo, flax].map((ink) => {
  const ramp = interpolate([ground, ink], 'oklab');
  return {
    underlay: formatHex(ramp(config.underlayMix)),
    lines: config.lineMix.map((amount) => formatHex(ramp(amount))),
  };
});
/**
 * Spacing of the squiggle in the roads, in canvas units: finer than the fields',
 * so the narrow strip holds five rows, enough for a line to turn in.
 */
const ROAD_CELL = 8 / 3;
/** Line width of the squiggle as a share of `ROAD_CELL`. */
const ROAD_LINE_WEIGHT = 0.5;
/** Nodes per `walkerCount` in a road. */
const ROAD_NODES_PER_WALKER = 40;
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
/** Share of the growing time that a plot's underlay takes to come up, ahead of its lines. */
const UNDERLAY_SPAN = 0.12;

interface Fill {
  /** Nodes per `walkerCount` (Nalee starts two walkers for each): fewer make shorter lines. */
  nodesPerWalker: [number, number];
  /** Chance that a plot's walkers all run straight, with no squiggly ones. */
  flat: number;
}

const FILLS: Record<PlotKind, Fill> = {
  green: { nodesPerWalker: [60, 180], flat: 0.5 },
  crop: { nodesPerWalker: [80, 240], flat: 1 },
  earth: { nodesPerWalker: [800, 1600], flat: 1 },
};

/**
 * Keeps every other row along the plot's long side, plus one node joining each
 * pair of rows at alternate ends, so a walker can only plough up and down.
 */
function furrows(nodes: Node[], plot: LatticeRect): Node[] {
  const lengthwise = plot.w >= plot.h;
  const end = lengthwise ? plot.w : plot.h;
  const lastRow = lengthwise ? plot.h : plot.w;

  return nodes.filter(({ x, y }) => {
    const [along, row] = lengthwise ? [x, y] : [y, x];
    if (row % 2 === 0) return true;
    return row < lastRow && along === (row % 4 === 1 ? end : 0);
  });
}

/**
 * Runs both ends of a furrow on by half a cell, so it meets the next walker's
 * line in the same row instead of leaving a break.
 */
function closeBreaks(pts: Point[], [alongX, alongY]: Point): Point[] {
  const last = pts.length - 1;
  const [x, y] = pts[0];
  if (last === 0) {
    return [
      [x - alongX / 2, y - alongY / 2],
      [x + alongX / 2, y + alongY / 2],
    ];
  }
  const beyond = ([ax, ay]: Point, [bx, by]: Point): Point => [
    ax + (ax - bx) / 2,
    ay + (ay - by) / 2,
  ];
  return [beyond(pts[0], pts[1]), ...pts, beyond(pts[last], pts[last - 1])];
}

/** Whether only a bund or a laneway lies between two plots. */
const areNeighbours = (a: LatticeRect, b: LatticeRect) =>
  a.x < b.x + b.w + NEIGHBOUR_GAP &&
  b.x < a.x + a.w + NEIGHBOUR_GAP &&
  a.y < b.y + b.h + NEIGHBOUR_GAP &&
  b.y < a.y + a.h + NEIGHBOUR_GAP;

/**
 * Choose the least-used neighbouring colours across all fill types.
 */
function colorPlots(plots: Plot[]): PlotColors[] {
  const picked: PlotColors[] = [];
  plots.forEach((plot) => {
    const taken = picked.filter((_, i) => areNeighbours(plot, plots[i]));
    const uses = weavePalette.map((option) => taken.filter((other) => other === option).length);
    const fewest = Math.min(...uses);
    picked.push(Random.pick(weavePalette.filter((_, i) => uses[i] === fewest)));
  });
  return picked;
}

/** Makes a plot's outline the current path. */
function traceOutline(context: CanvasRenderingContext2D, outline: Point[]) {
  context.beginPath();
  outline.forEach(([x, y]) => context.lineTo(x, y));
  context.closePath();
}

/** Lays a plot's solid colour, faded in by `opacity`. */
function drawUnderlay(
  context: CanvasRenderingContext2D,
  outline: Point[],
  color: string,
  opacity: number,
) {
  if (opacity <= 0) return;
  context.save();
  context.globalAlpha = opacity;
  context.fillStyle = color;
  traceOutline(context, outline);
  context.fill();
  context.restore();
}

/** Draws a walker's line up to `progress` of its length. */
function drawGrowingLine(
  context: CanvasRenderingContext2D,
  walker: Walker,
  pts: Point[],
  progress: number,
) {
  if (progress <= 0) return;

  context.strokeStyle = walker.color;
  context.lineWidth = walker.size - walker.stepSize;
  context.lineCap = 'round';
  context.lineJoin = 'round';

  if (progress < 1) {
    // Nodes are one cell apart, so length follows from their number.
    const length = Math.max(1, pts.length - 1) * walker.size;
    context.setLineDash([length * progress, length * 2]);
  } else {
    context.setLineDash([]);
  }

  const [[startX, startY], ...rest] = pts;
  context.beginPath();
  context.moveTo(startX, startY);
  // A walker boxed in at birth has one node: a hair of length makes the caps draw a dot.
  if (rest.length === 0) context.lineTo(startX + 0.01, startY);
  rest.forEach(([x, y]) => context.lineTo(x, y));
  context.stroke();
}

/**
 * Fills a road with one Nalee system of constantly-turning walkers, on a fine
 * lattice centred in the road, as many rows as fit with their line width. Its
 * lines start once the road has run out to its full length.
 */
function createRoadSquiggle(
  props: SketchProps,
  road: Way,
  toWorld: DomainToWorld,
  startsAt: number,
  inView: (node: Node) => boolean,
): ((growth: number) => void) | undefined {
  const fineness = PLAN_CELL / ROAD_CELL;
  const alongX = road.along === 'x';
  const [length, width] = alongX ? [road.w, road.h] : [road.h, road.w];
  // The last column and row, counted from 0. Lengthwise the lines stop half a
  // plan cell short of the road they meet.
  const lastColumn = Math.round((length - 1) * fineness) - 1;
  const lastRow = Math.floor(width * fineness - ROAD_LINE_WEIGHT);
  const startAlong = 0.5 + 0.5 / fineness;
  const startAcross = (width - lastRow / fineness) / 2;
  const [left, top] = alongX
    ? [road.x + startAlong, road.y + startAcross]
    : [road.x + startAcross, road.y + startAlong];
  const resolution = alongX ? [lastColumn, lastRow] : [lastRow, lastColumn];
  const roadToWorld: DomainToWorld = (x, y) => toWorld(left + x / fineness, top + y / fineness);

  const nodes = makeDomain(resolution, roadToWorld).filter(inView);
  if (nodes.length === 0) return undefined;

  const config: Config = {
    resolution,
    size: ROAD_CELL,
    stepSize: ROAD_CELL * (1 - ROAD_LINE_WEIGHT),
    walkerCount: Math.max(1, Math.round(nodes.length / ROAD_NODES_PER_WALKER)),
    flat: false,
    padding: 0,
    pathStyle: (ctx, walker, pts, growth) => {
      const t = Math.min(1, Math.max(0, (growth - startsAt) / (1 - startsAt)));
      drawGrowingLine(ctx, walker, pts, eases.sineInOut(t));
    },
  };
  const { ways, roadLines } = overlayPalette;
  const drawLines = createNaleeSystem(nodes, config, roadToWorld, roadLines, ways.road);
  return (growth) => drawLines({ ...props, playhead: growth });
}

/** Builds the picture from a seed; the function it returns draws it at a growth of 0 to 1. */
function createScene(props: SketchProps, seed: string): (growth: number) => void {
  const { context, width, height } = props;

  Random.setSeed(seed);

  const tilt = (TILT * Math.PI) / 180;
  const { cols, rows, toWorld } = createTiltedLattice({ width, height, cell: PLAN_CELL, tilt });
  const layout = createFieldLayout({
    seed,
    cols,
    rows,
    plantingDensity: PLANTING_DENSITY,
  });
  const { plots } = layout;
  const plotColors = colorPlots(plots);
  const density = Random.createRandom(`${seed}-line-density`);

  const inView = ({ worldX, worldY }: Node) =>
    worldX > -config.open.spacing &&
    worldX < width + config.open.spacing &&
    worldY > -config.open.spacing &&
    worldY < height + config.open.spacing;

  const fields = plots.flatMap((plot, index) => {
    const outline = plotPolygon(plot).map(([x, y]) => toWorld(x, y));
    const profile = density.chance(config.denseShare) ? config.dense : config.open;
    if (
      outline.every(([x]) => x < 0) ||
      outline.every(([x]) => x > width) ||
      outline.every(([, y]) => y < 0) ||
      outline.every(([, y]) => y > height)
    )
      return [];

    const pitch = profile.spacing / PLAN_CELL;
    const isFurrow = plot.kind === 'earth';
    // Centre the lattice inside the underlay. Furrow ends need another half step.
    const reserve = 1 + pitch * (isFurrow ? 2 : 1);
    const area: LatticeRect = {
      x: 0,
      y: 0,
      w: Math.floor((plot.w - reserve) / pitch),
      h: Math.floor((plot.h - reserve) / pitch),
    };
    const left = plot.x + (plot.w - area.w * pitch) / 2;
    const top = plot.y + (plot.h - area.h * pitch) / 2;
    const areaToWorld: DomainToWorld = (x, y) => toWorld(left + x * pitch, top + y * pitch);
    const inside = makeDomain([area.w, area.h], areaToWorld);
    const nodes = isFurrow ? furrows(inside, area) : inside;
    const { nodesPerWalker, flat } = FILLS[plot.kind];
    const lineWidth = profile.spacing * Random.range(...profile.weight);
    // Plots start in a ragged wave down the lattice.
    const wave = 0.75 * ((plot.y + plot.h / 2) / rows) + 0.25 * Random.value();
    const delay = wave * (1 - PLOT_SPAN);

    // One cell along the plot's long side, in canvas units.
    const [originX, originY] = areaToWorld(0, 0);
    const [unitX, unitY] = area.w >= area.h ? areaToWorld(1, 0) : areaToWorld(0, 1);
    const along: Point = [unitX - originX, unitY - originY];

    const naleeConfig: Config = {
      resolution: [area.w, area.h],
      size: profile.spacing,
      stepSize: profile.spacing - lineWidth,
      walkerCount: Math.max(1, Math.round(nodes.length / Random.range(...nodesPerWalker))),
      flat: Random.chance(flat),
      padding: 0,
      pathStyle: (ctx, walker, pts, growth) => {
        const t = Math.min(1, Math.max(0, (growth - delay) / PLOT_SPAN));
        const line = isFurrow ? closeBreaks(pts, along) : pts;
        drawGrowingLine(ctx, walker, line, eases.sineInOut(t));
      },
    };
    const { underlay, lines } = plotColors[index];
    const drawLines = createNaleeSystem(nodes, naleeConfig, areaToWorld, lines, underlay);

    return [
      (growth: number) => {
        const t = Math.min(1, Math.max(0, (growth - delay) / UNDERLAY_SPAN));
        drawUnderlay(context, outline, underlay, eases.sineInOut(t));
        context.save();
        traceOutline(context, outline);
        context.clip();
        drawLines({ ...props, playhead: growth });
        context.restore();
      },
    ];
  });

  const overlays = createOverlays({
    seed,
    layout,
    toWorld,
    cell: PLAN_CELL,
    palette: overlayPalette,
  });

  // After the plots, so the roads' draws on the shared generator cannot shift them.
  const squiggles = layout.ways
    .filter((way) => LAYERS.roads && way.kind === 'road')
    .flatMap((road) => {
      const startsAt = wayGrownAt(road, layout);
      return createRoadSquiggle(props, road, toWorld, startsAt, inView) ?? [];
    });

  return (growth: number) => {
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);
    if (LAYERS.laneways) overlays.laneways(context, growth);
    if (LAYERS.roads) overlays.roads(context, growth);
    squiggles.forEach((drawSquiggle) => drawSquiggle(growth));
    fields.forEach((drawField) => drawField(growth));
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
