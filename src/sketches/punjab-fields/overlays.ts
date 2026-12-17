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

/** Bare ground left between a way's strip and the plots beside it, in cells. */
const VERGE = 0.8;
/** Distance between a road's two track lines, and their width, in cells. */
const TRACK_GAP = 1.7;
const TRACK_WIDTH = 0.28;
/** Every shadow falls this way, as an angle on the canvas (90 degrees is straight down). */
const SHADOW_ANGLE = (75 * Math.PI) / 180;
const SHADOW_DIRECTION: Point = [Math.cos(SHADOW_ANGLE), Math.sin(SHADOW_ANGLE)];
/** Shadow length of a tree and of a bush, in cells. */
const TREE_SHADOW = 1.5;
const BUSH_SHADOW = 0.4;

/** Shares of the growing time: ways run out early, plants come up as the fields beside them fill. */
const WAY_SPAN = 0.45;
const LAST_WAY_START = 0.2;
const PLANT_START = 0.25;
const PLANT_SPAN = 0.25;

type DrawLayer = (context: CanvasRenderingContext2D, growth: number) => void;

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
    const straw = rng.noise2D(x, y, 1 / 30) > 0.3;
    const treeColor = straw ? palette.straw : palette.canopy;
    return {
      at: toWorld(x, y),
      dots: isTree ? treeDots(cell, rng) : [{ x: 0, y: 0, r: cell * rng.range(0.42, 0.6) }],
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
      const grown = (way: Way) => {
        const delay = LAST_WAY_START * (way.along === 'x' ? way.y / rows : way.x / cols);
        return eases.sineInOut(progress(growth, delay, WAY_SPAN));
      };
      // Ends run on into the way they meet: a road's as far as the nearer track there.
      const reach = (way: Way) => (kind === 'road' ? (wayWidth(way) - TRACK_GAP) / 2 : VERGE);
      const line = (way: Way, offset: number) =>
        wayLine(way, offset, reach(way), grown(way), toWorld);

      context.setLineDash([]);
      context.lineCap = 'butt';
      context.strokeStyle = palette.ways[kind];
      shown.forEach((way) => {
        context.lineWidth = (wayWidth(way) - 2 * VERGE) * cell;
        strokeLine(context, line(way, 0));
      });
      if (kind !== 'road') return;

      context.strokeStyle = palette.track;
      context.lineWidth = TRACK_WIDTH * cell;
      shown.forEach((way) => {
        [-1, 1].forEach((side) => strokeLine(context, line(way, (side * TRACK_GAP) / 2)));
      });
    };

  const drawPlants =
    (group: Plant[]): DrawLayer =>
    (context, growth) => {
      const standing = group
        .map((plant) => ({
          plant,
          scale: eases.sineOut(progress(growth, plant.delay, PLANT_SPAN)),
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

const wayWidth = ({ along, w, h }: Way) => (along === 'x' ? h : w);

/** A line down a way, `offset` cells off its middle and `reach` cells past its ends. */
function wayLine(
  way: Way,
  offset: number,
  reach: number,
  grown: number,
  toWorld: DomainToWorld,
): [Point, Point] | undefined {
  if (grown <= 0) return undefined;
  const { x, y, w, h, along } = way;
  const length = (along === 'x' ? w : h) + 2 * reach;
  const across = wayWidth(way) / 2 + offset;
  return along === 'x'
    ? [toWorld(x - reach, y + across), toWorld(x - reach + length * grown, y + across)]
    : [toWorld(x + across, y - reach), toWorld(x + across, y - reach + length * grown)];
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
  if (rng.chance(0.3)) return [{ x: 0, y: 0, r: cell * rng.range(0.9, 1.15) }];
  const count = rng.rangeFloor(3, 6);
  const turn = rng.range(0, Math.PI * 2);
  const ring = cell * rng.range(0.55, 0.75);
  const outer = Array.from({ length: count }, (_, i) => {
    const angle = turn + (i / count) * Math.PI * 2;
    return {
      x: Math.cos(angle) * ring,
      y: Math.sin(angle) * ring,
      r: cell * rng.range(0.55, 0.75),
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
