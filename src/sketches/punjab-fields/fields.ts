/**
 * Fields of Punjab: farmland from straight above. One tilted lattice covers the
 * canvas; `layout.ts` cuts it into plots and each plot is filled by its own
 * Nalee system on the lattice nodes inside it.
 *
 *   green  every node, dense dark lines
 *   crop   every node, lighter and thinner, straight runs
 *   earth  every other row, joined at alternate ends: a ploughman's path
 *
 * `overlays.ts` lays roads, laneways, bushes and trees over them; `LAYERS` turns each off.
 */
import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import { clipDomain, createNaleeSystem, makeDomain } from '../nalee';
import type { Config, Node, Walker } from '../nalee';
import { createFieldLayout, createTiltedLattice, plotPolygon } from './layout';
import type { Plot, PlotKind } from './layout';
import { createOverlays } from './overlays';
import { createFieldPalette, createOverlayPalette } from './palette';

const SEED = 'punjab';
/** Angle of the whole patchwork, in degrees. */
const TILT = 35;
/** Lattice spacing in canvas units. */
const CELL = 8;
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

interface Fill {
  /** Line width as a share of the cell, picked from this range per plot. */
  weight: [number, number];
  /** Nodes per `walkerCount` (Nalee starts two walkers for each): fewer make shorter lines. */
  nodesPerWalker: [number, number];
  /** Chance that a plot's walkers all run straight, with no squiggly ones. */
  flat: number;
}

const FILLS: Record<PlotKind, Fill> = {
  green: { weight: [0.7, 0.84], nodesPerWalker: [30, 90], flat: 0.5 },
  crop: { weight: [0.42, 0.6], nodesPerWalker: [40, 120], flat: 1 },
  earth: { weight: [0.5, 0.65], nodesPerWalker: [400, 800], flat: 1 },
};

/**
 * Keeps every other row along the plot's long side, plus one node joining each
 * pair of rows at alternate ends, so a walker can only plough up and down.
 */
function furrows(nodes: Node[], plot: Plot): Node[] {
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
    const length = Math.max(1, pts.length - 1) * CELL;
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

export const sketch = (props: SketchProps) => {
  const { wrap, context, width, height } = props;
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }

  Random.setSeed(SEED);
  const palette = createFieldPalette();

  const tilt = (TILT * Math.PI) / 180;
  const { cols, rows, toWorld } = createTiltedLattice({ width, height, cell: CELL, tilt });
  const layout = createFieldLayout({ seed: SEED, cols, rows });
  const { plots } = layout;
  const domain = makeDomain([cols, rows], toWorld);

  const inView = ({ worldX, worldY }: Node) =>
    worldX > -CELL && worldX < width + CELL && worldY > -CELL && worldY < height + CELL;

  const fields = plots.flatMap((plot) => {
    const inside = clipDomain(domain, plotPolygon(plot));
    if (!inside.some(inView)) return [];

    const nodes = plot.kind === 'earth' ? furrows(inside, plot) : inside;
    const { weight, nodesPerWalker, flat } = FILLS[plot.kind];
    const lineWidth = CELL * Random.range(...weight);
    // Plots start in a ragged wave down the lattice.
    const wave = 0.75 * ((plot.y + plot.h / 2) / rows) + 0.25 * Random.value();
    const delay = wave * (1 - PLOT_SPAN);

    // One cell along the plot's long side, in canvas units.
    const [originX, originY] = toWorld(0, 0);
    const [unitX, unitY] = plot.w >= plot.h ? toWorld(1, 0) : toWorld(0, 1);
    const along: Point = [unitX - originX, unitY - originY];

    const config: Config = {
      resolution: [cols, rows],
      size: CELL,
      stepSize: CELL - lineWidth,
      walkerCount: Math.max(1, Math.round(nodes.length / Random.range(...nodesPerWalker))),
      flat: Random.chance(flat),
      padding: 0,
      pathStyle: (ctx, walker, pts, growth) => {
        const t = Math.min(1, Math.max(0, (growth - delay) / PLOT_SPAN));
        const line = plot.kind === 'earth' ? closeBreaks(pts, along) : pts;
        drawGrowingLine(ctx, walker, line, eases.sineInOut(t));
      },
    };
    const inks = Random.pick(palette.inks[plot.kind]);
    return [createNaleeSystem(nodes, config, toWorld, inks, palette.ground)];
  });

  const overlays = createOverlays({
    seed: SEED,
    layout,
    toWorld,
    cell: CELL,
    palette: createOverlayPalette(),
  });

  const draw = (growth: number) => {
    context.fillStyle = palette.ground;
    context.fillRect(0, 0, width, height);
    if (LAYERS.laneways) overlays.laneways(context, growth);
    if (LAYERS.roads) overlays.roads(context, growth);
    fields.forEach((drawField) => drawField({ ...props, playhead: growth }));
    if (LAYERS.bushes) overlays.bushes(context, growth);
    if (LAYERS.trees) overlays.trees(context, growth);
  };

  // An export asked for from outside (/export, the archive) gets the finished
  // picture, however early it comes. `exportFrame` saves the canvas as it stands.
  import.meta.hot?.on('mcp:export', () => {
    draw(1);
    props.exportFrame();
  });

  wrap.render = ({ playhead }: SketchProps) => draw(Math.min(1, playhead / GROWN_AT));
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 8_000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
