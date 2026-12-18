/**
 * Draws the farmsteads' buildings and compound walls (`pind.ts`) as flat-roofed
 * boxes, square to the tilted lattice, in the block plants' projection: each
 * level up moves the roof as far right and up as a block level does
 * (`RISE` sprite pixels at the blocks' scale), light comes from the north-west
 * (west walls lit, south walls in shade), and shadows fall the block shadows'
 * way and length, into the same shadow layer.
 *
 * Unlike the plants they are not sprites of square blocks: their edges are
 * dead straight, along the lattice. Every corner is put on a whole device
 * pixel, so they stay crisp and do not shimmer as the view moves.
 *
 * A building draws its visible walls, farthest first, dark doors and windows
 * on those seen broadside (south-facing, in shade: the lit west walls show
 * only as a sliver on the tilted lattice), then its roof: a rim in a darker tone all round, the roof
 * inside it, and for the largest an open courtyard showing its far inner walls
 * and the yard's earth.
 */
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import type { DomainToWorld } from '../nalee';
import type { LatticeRect } from './layout';
import type { GrowthSpan } from './overlays';
import type { BuildingTones, PindTones } from './palette';
import { outlineOf, piecesOf } from './pind';
import type { Building, Farmstead } from './pind';
import { EDGE, RISE, SHADOW_ANGLE, SHADOW_SLOPE } from './voxels';

/** The parapet rim's width, in plan cells. */
const RIM = 0.8;
/** The compound wall's height, in block levels. */
const WALL_LEVELS = 1;
/** Doors and windows: width in plan cells, and how many a wall has per this many cells of it. */
const DOOR_WIDTH = 1.4;
const WINDOW_WIDTH = 1;
const OPENING_EVERY = 3.5;
const MOST_OPENINGS = 4;
/** A door's top, and a window's bottom and top, as shares of its storey's height. */
const DOOR_TOP = 0.85;
const WINDOW_BAND: [number, number] = [0.3, 0.75];
/**
 * How squarely a wall must face the viewer to carry doors and windows: the
 * share of the roof's lift it shows, out of the most (`SQRT2`).
 */
const BROADSIDE = 0.9;

/** One thing to draw: a building, or a piece of compound wall. */
interface Item {
  outline: Point[];
  pieces: LatticeRect[];
  levels: number;
  tones: BuildingTones;
  /** Whether it has a rim round its roof. */
  rimmed: boolean;
  building?: Building;
  middle: Point;
  grows: GrowthSpan;
}

export interface PindLayer {
  body: (context: CanvasRenderingContext2D, growth: number, size?: number) => void;
  /** Shadows, opaque, in device pixels, into the shadow layer's scratch canvas. */
  cast: (
    scratch: CanvasRenderingContext2D,
    context: CanvasRenderingContext2D,
    growth: number,
    size: number,
  ) => void;
}

interface PindDrawConfig {
  farmsteads: Farmstead[];
  /** The tile's lattice to canvas units. */
  toWorld: DomainToWorld;
  /** Lattice spacing in canvas units. */
  cell: number;
  tones: PindTones;
  shadow: string;
  /** When something standing `y` cells down its tile comes up. */
  grows: (y: number) => GrowthSpan;
}

export function drawFarmsteads(config: PindDrawConfig): PindLayer {
  const { farmsteads, toWorld, cell, tones, shadow, grows } = config;
  const rectOutline = ({ x, y, w, h }: LatticeRect): Point[] => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  const items: Item[] = farmsteads.flatMap(({ buildings, wall }) => [
    ...wall.map(
      (piece): Item => ({
        outline: rectOutline(piece),
        pieces: [piece],
        levels: WALL_LEVELS,
        tones: { roof: tones.wall.top, rim: tones.wall.top, lit: tones.wall.side, shade: tones.wall.side },
        rimmed: false,
        middle: toWorld(piece.x + piece.w / 2, piece.y + piece.h / 2),
        grows: grows(piece.y),
      }),
    ),
    ...buildings.map(
      (building): Item => ({
        outline: outlineOf(building),
        pieces: piecesOf(building),
        levels: building.levels,
        tones: building.brick ? tones.brick : tones.plaster,
        rimmed: true,
        building,
        middle: toWorld(building.x + building.w / 2, building.y + building.h / 2),
        grows: grows(building.y),
      }),
    ),
  ]);
  // Nearer is south and west: drawn last, as the blocks are.
  items.sort((a, b) => a.middle[1] - a.middle[0] - (b.middle[1] - b.middle[0]));

  /** What stands at this growth, and how to put the lattice on device pixels. */
  const standing = (context: CanvasRenderingContext2D, growth: number, size: number) => {
    const m = context.getTransform();
    // Device pixels per sprite pixel, as the blocks have it.
    const unit = Math.max(1, Math.round((cell / EDGE) * m.a * size));
    const exact = (x: number, y: number): Point => {
      const [wx, wy] = toWorld(x, y);
      return [m.a * wx + m.c * wy + m.e, m.b * wx + m.d * wy + m.f];
    };
    const device = (x: number, y: number): Point => {
      const [dx, dy] = exact(x, y);
      return [Math.round(dx), Math.round(dy)];
    };
    const { width, height } = context.canvas;
    const margin = 64 * unit;
    const shown = items
      .map((item) => {
        const grown = eases.sineOut(progressIn(growth, item.grows));
        return { item, levels: item.levels * grown };
      })
      .filter(({ item, levels }) => {
        if (levels <= 0) return false;
        const [x, y] = device(...item.outline[0]);
        return x > -margin && y > -margin && x < width + margin && y < height + margin;
      });
    return { shown, unit, device, exact };
  };

  return {
    body: (context, growth, size = 1) => {
      const { shown, unit, device, exact } = standing(context, growth, size);
      if (shown.length === 0) return;
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      shown.forEach(({ item, levels }) => {
        const rise = Math.max(1, Math.round(levels * RISE * unit));
        drawWalls(context, item, rise, device, exact, tones.openings);
        drawRoof(context, item, rise, device, tones.courtyard);
      });
      context.restore();
    },
    cast: (scratch, context, growth, size) => {
      const { shown, unit, exact } = standing(context, growth, size);
      scratch.fillStyle = shadow;
      shown.forEach(({ item, levels }) => {
        const length = levels * SHADOW_SLOPE * EDGE * unit;
        const [sx, sy] = [Math.cos(SHADOW_ANGLE) * length, Math.sin(SHADOW_ANGLE) * length];
        item.pieces.forEach(({ x, y, w, h }) => {
          const corners = rectOutline({ x, y, w, h }).map(([cx, cy]) => exact(cx, cy));
          const swept = [...corners, ...corners.map(([px, py]): Point => [px + sx, py + sy])];
          fillPolygon(
            scratch,
            convexHull(swept).map(([px, py]) => [Math.round(px), Math.round(py)]),
          );
        });
      });
    },
  };
}

type ToDevice = (x: number, y: number) => Point;

/**
 * The walls that face the viewer (south and west), farthest first, each lit or
 * in shade by which way it faces, with doors and windows on the lit ones.
 */
function drawWalls(
  context: CanvasRenderingContext2D,
  item: Item,
  rise: number,
  device: ToDevice,
  exact: ToDevice,
  openings: string,
) {
  const ground = item.outline.map(([x, y]) => device(x, y));
  const clockwise = signedArea(ground) > 0;
  const walls = ground
    .map((from, i) => {
      const to = ground[(i + 1) % ground.length];
      const [ex, ey] = [to[0] - from[0], to[1] - from[1]];
      // Outward, on the canvas, where y runs down.
      const [nx, ny] = clockwise ? [ey, -ex] : [-ey, ex];
      return { i, from, to, nx, ny, depth: (from[1] + to[1] - from[0] - to[0]) / 2 };
    })
    // The roof moves up and right, so only walls facing down or left show.
    .filter(({ nx, ny }) => ny - nx > 0)
    .sort((a, b) => a.depth - b.depth);
  walls.forEach(({ i, from, to, nx, ny }) => {
    const lit = -nx >= ny;
    context.fillStyle = lit ? item.tones.lit : item.tones.shade;
    fillPolygon(context, [from, to, [to[0] + rise, to[1] - rise], [from[0] + rise, from[1] - rise]]);
    // Openings go on the walls seen broadside. On the tilted lattice the
    // west-facing (lit) walls are seen almost edge on, too thin to hold them.
    const broadside = (ny - nx) / Math.hypot(nx, ny) > BROADSIDE;
    if (broadside && item.building) drawOpenings(context, item, i, rise, exact, openings);
  });
}

/**
 * Doors and windows on wall `edge` of a building: a few, spaced along it and
 * seeded by the building, a door on the ground and windows in each storey.
 */
function drawOpenings(
  context: CanvasRenderingContext2D,
  item: Item,
  edge: number,
  rise: number,
  exact: ToDevice,
  color: string,
) {
  const building = item.building!;
  const [a, b] = [item.outline[edge], item.outline[(edge + 1) % item.outline.length]];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const rng = Random.createRandom(`${building.seed}/wall/${edge}`);
  const count = Math.max(1, Math.min(MOST_OPENINGS, Math.floor(length / OPENING_EVERY)));
  const storeys = Math.max(1, Math.round(building.levels / 2));
  const door = rng.rangeFloor(0, Math.max(1, count));
  context.fillStyle = color;
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5 + rng.range(-0.15, 0.15)) / count;
    for (let storey = 0; storey < storeys; storey++) {
      const isDoor = storey === 0 && k === door;
      const half = (isDoor ? DOOR_WIDTH : WINDOW_WIDTH) / 2 / length;
      const [bottom, top] = isDoor ? [0, DOOR_TOP] : WINDOW_BAND;
      const at = (along: number, up: number): Point => {
        const [x, y] = exact(a[0] + (b[0] - a[0]) * along, a[1] + (b[1] - a[1]) * along);
        const lift = ((storey + up) / storeys) * rise;
        return [Math.round(x + lift), Math.round(y - lift)];
      };
      fillPolygon(context, [
        at(t - half, bottom),
        at(t + half, bottom),
        at(t + half, top),
        at(t - half, top),
      ]);
    }
  }
}

/** The flat roof, lifted by `rise`: rim all round, the roof inside, then any courtyard. */
function drawRoof(
  context: CanvasRenderingContext2D,
  item: Item,
  rise: number,
  device: ToDevice,
  courtyardColor: string,
) {
  const lifted = (x: number, y: number): Point => {
    const [dx, dy] = device(x, y);
    return [dx + rise, dy - rise];
  };
  const { tones, building } = item;
  const roofOf = (points: Point[]) => points.map(([x, y]) => lifted(x, y));
  context.fillStyle = item.rimmed ? tones.rim : tones.roof;
  fillPolygon(context, roofOf(item.outline));
  if (!item.rimmed || !building) return;

  // Inside the rim: the whole footprint pulled in, less the notch pushed out.
  const inner = inset(building, RIM);
  context.save();
  tracePolygon(context, roofOf(rectCorners(inner)));
  context.clip();
  context.beginPath();
  tracePath(context, roofOf(rectCorners(inner)));
  if (building.notch) tracePath(context, roofOf(rectCorners(inset(building.notch, -RIM))));
  context.fillStyle = tones.roof;
  context.fill('evenodd');
  context.restore();

  const yard = building.courtyard;
  if (!yard) return;
  // A rim round the courtyard too; inside it the far inner walls, then the floor where it shows.
  context.fillStyle = tones.rim;
  fillPolygon(context, roofOf(rectCorners(inset(yard, -RIM))));
  const opening = roofOf(rectCorners(yard));
  context.fillStyle = tones.shade;
  fillPolygon(context, opening);
  context.save();
  tracePolygon(context, opening);
  context.clip();
  context.fillStyle = courtyardColor;
  fillPolygon(
    context,
    rectCorners(yard).map(([x, y]) => device(x, y)),
  );
  context.restore();
}

const rectCorners = ({ x, y, w, h }: LatticeRect): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** A rectangle pulled in by `by` all round (pushed out if it is negative). */
const inset = ({ x, y, w, h }: LatticeRect, by: number): LatticeRect => ({
  x: x + by,
  y: y + by,
  w: w - 2 * by,
  h: h - 2 * by,
});

function tracePath(context: CanvasRenderingContext2D, points: Point[]) {
  points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
  context.closePath();
}

function tracePolygon(context: CanvasRenderingContext2D, points: Point[]) {
  context.beginPath();
  tracePath(context, points);
}

function fillPolygon(context: CanvasRenderingContext2D, points: Point[]) {
  tracePolygon(context, points);
  context.fill();
}

/** Twice the signed area, positive when the points run clockwise on a canvas (y down). */
const signedArea = (points: Point[]) =>
  points.reduce((total, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return total + x * ny - nx * y;
  }, 0);

/** The convex hull of some points (Andrew's monotone chain). */
export function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]) => {
    const hull: Point[] = [];
    list.forEach((point) => {
      while (hull.length >= 2 && cross(hull[hull.length - 2], hull[hull.length - 1], point) <= 0)
        hull.pop();
      hull.push(point);
    });
    hull.pop();
    return hull;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

const progressIn = (growth: number, { delay, span }: GrowthSpan) =>
  Math.min(1, Math.max(0, (growth - delay) / span));
