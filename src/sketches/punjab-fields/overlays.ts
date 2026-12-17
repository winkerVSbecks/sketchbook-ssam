/**
 * What lies on top of the fields: roads, laneways, trees and bushes, all flat
 * marks in the language of the fills. Everything is placed once, in canvas
 * units; the drawers returned only grow it.
 */
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import type { DomainToWorld } from '../nalee';
import type { FieldLayout, Planting, Way, WayKind } from './layout';
import type { OverlayPalette } from './palette';

/** How far a way's strip runs on past its ends, in cells, so no seam shows where ways meet. */
const REACH = 0.5;
/** Every shadow falls this way, as an angle on the canvas (90 degrees is straight down). */
const SHADOW_ANGLE = (75 * Math.PI) / 180;
const SHADOW_DIRECTION: Point = [Math.cos(SHADOW_ANGLE), Math.sin(SHADOW_ANGLE)];
/** Shadow length of a tree and of a bush, in cells. */
const TREE_SHADOW = 2.6;
const BUSH_SHADOW = 0.8;

/** Shares of the growing time: ways run out early, plants come up as the fields beside them fill. */
const WAY_SPAN = 0.45;
const LAST_WAY_START = 0.2;
const PLANT_START = 0.25;
const PLANT_SPAN = 0.25;

/** `size` enlarges plants where they stand; ways ignore it. */
type DrawLayer = (context: CanvasRenderingContext2D, growth: number, size?: number) => void;

export interface Overlays {
  roads: DrawLayer;
  laneways: DrawLayer;
  trees: DrawLayer;
  bushes: DrawLayer;
}

interface OverlayConfig {
  seed: string;
  layout: FieldLayout;
  toWorld: DomainToWorld;
  /** Lattice spacing in canvas units. */
  cell: number;
  palette: OverlayPalette;
}

/** A dot of a plant, relative to where it stands. */
interface Dot {
  x: number;
  y: number;
  r: number;
}

interface Plant {
  at: Point;
  dots: Dot[];
  color: string;
  /** Shadow length in canvas units. */
  shadow: number;
  /** Growth at which it starts to come up. */
  delay: number;
}

export function createOverlays(config: OverlayConfig): Overlays {
  const { seed, layout, toWorld, cell, palette } = config;
  const { ways, plantings, cols, rows } = layout;
  // Its own generator, so the plants cannot shift the fills.
  const rng = Random.createRandom(`${seed}-overlays`);

  const place = (planting: Planting): Plant => {
    const { kind, x, y } = planting;
    const isTree = kind === 'tree';
    // Smooth noise, so trees of one tone stand together.
    const straw = rng.noise2D(x, y, 1 / 60) > 0.3;
    const treeColor = straw ? palette.straw : palette.canopy;
    return {
      at: toWorld(x, y),
      dots: isTree ? treeDots(cell, rng) : [{ x: 0, y: 0, r: cell * rng.range(0.84, 1.2) }],
      color: isTree ? treeColor : palette.bush,
      shadow: cell * (isTree ? TREE_SHADOW : BUSH_SHADOW),
      delay: PLANT_START + (1 - PLANT_START - PLANT_SPAN) * (y / rows),
    };
  };
  const plants = (kind: Planting['kind']) =>
    plantings
      .filter((planting) => planting.kind === kind)
      .map(place)
      // Down the canvas, so a nearer tree overlaps the one behind it.
      .sort((a, b) => a.at[1] - b.at[1]);

  const trees = plants('tree');
  const bushes = plants('bush');

  const drawWays =
    (kind: WayKind): DrawLayer =>
    (context, growth) => {
      const shown = ways.filter((way) => way.kind === kind);
      const grown = (way: Way) =>
        eases.sineInOut(progress(growth, wayDelay(way, { cols, rows }), WAY_SPAN));

      context.setLineDash([]);
      context.lineCap = 'butt';
      context.strokeStyle = palette.ways[kind];
      shown.forEach((way) => {
        context.lineWidth = wayWidth(way) * cell;
        strokeLine(context, wayLine(way, grown(way), toWorld));
      });
    };

  const drawPlants =
    (group: Plant[]): DrawLayer =>
    (context, growth, size = 1) => {
      const standing = group
        .map((plant) => ({
          plant,
          scale: size * eases.sineOut(progress(growth, plant.delay, PLANT_SPAN)),
        }))
        .filter(({ scale }) => scale > 0);

      // One path for all the shadows: where they overlap they stay one flat tone.
      context.save();
      context.globalAlpha = palette.shadowAlpha;
      context.fillStyle = palette.shadow;
      context.beginPath();
      standing.forEach(({ plant, scale }) => traceDots(context, plant, scale, plant.shadow));
      context.fill();
      context.restore();

      standing.forEach(({ plant, scale }) => {
        context.fillStyle = plant.color;
        context.beginPath();
        traceDots(context, plant, scale, 0);
        context.fill();
      });
    };

  return {
    roads: drawWays('road'),
    laneways: drawWays('laneway'),
    trees: drawPlants(trees),
    bushes: drawPlants(bushes),
  };
}

const progress = (growth: number, delay: number, span: number) =>
  Math.min(1, Math.max(0, (growth - delay) / span));

const wayDelay = ({ along, x, y }: Way, { cols, rows }: Pick<FieldLayout, 'cols' | 'rows'>) =>
  LAST_WAY_START * (along === 'x' ? y / rows : x / cols);

/** The growth at which a way has run out to its full length. */
export const wayGrownAt = (way: Way, lattice: Pick<FieldLayout, 'cols' | 'rows'>) =>
  wayDelay(way, lattice) + WAY_SPAN;

const wayWidth = ({ along, w, h }: Way) => (along === 'x' ? h : w);

/** The line down the middle of a way, run out to `grown` of its length. */
function wayLine(way: Way, grown: number, toWorld: DomainToWorld): [Point, Point] | undefined {
  if (grown <= 0) return undefined;
  const { x, y, w, h, along } = way;
  const length = (along === 'x' ? w : h) + 2 * REACH;
  const across = wayWidth(way) / 2;
  return along === 'x'
    ? [toWorld(x - REACH, y + across), toWorld(x - REACH + length * grown, y + across)]
    : [toWorld(x + across, y - REACH), toWorld(x + across, y - REACH + length * grown)];
}

function strokeLine(context: CanvasRenderingContext2D, line: [Point, Point] | undefined) {
  if (!line) return;
  const [[fromX, fromY], [toX, toY]] = line;
  context.beginPath();
  context.moveTo(fromX, fromY);
  context.lineTo(toX, toY);
  context.stroke();
}

/** A tree from above: one round crown, or a tight ring of three to five dots. */
function treeDots(cell: number, rng: typeof Random): Dot[] {
  if (rng.chance(0.3)) return [{ x: 0, y: 0, r: cell * rng.range(1.6, 2) }];
  const count = rng.rangeFloor(3, 6);
  const turn = rng.range(0, Math.PI * 2);
  const ring = cell * rng.range(0.95, 1.25);
  const outer = Array.from({ length: count }, (_, i) => {
    const angle = turn + (i / count) * Math.PI * 2;
    return {
      x: Math.cos(angle) * ring,
      y: Math.sin(angle) * ring,
      r: cell * rng.range(0.95, 1.25),
    };
  });
  // The middle dot closes the hole a wide ring leaves.
  return [{ x: 0, y: 0, r: ring / 2 }, ...outer];
}

/** Adds a plant's dots to the current path, moved `shadow` units along the shadow direction. */
function traceDots(
  context: CanvasRenderingContext2D,
  { at, dots }: Plant,
  scale: number,
  shadow: number,
) {
  const centreX = at[0] + SHADOW_DIRECTION[0] * shadow * scale;
  const centreY = at[1] + SHADOW_DIRECTION[1] * shadow * scale;
  dots.forEach(({ x, y, r }) => {
    const [dotX, dotY, radius] = [centreX + x * scale, centreY + y * scale, r * scale];
    context.moveTo(dotX + radius, dotY);
    context.arc(dotX, dotY, radius, 0, Math.PI * 2);
  });
}
