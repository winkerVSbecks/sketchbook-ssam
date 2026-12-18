/**
 * What lies on top of the fields: roads, laneways, trees and bushes, all flat
 * marks in the language of the fills. Everything is placed once, in canvas
 * units; the drawers returned only grow it.
 *
 * Plants are round dots by default. With `plants: 'blocks'` they are stacks of
 * cubes instead (`voxels.ts`), drawn in whole device pixels so they stay crisp
 * at any zoom and while the view moves.
 */
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import type { DomainToWorld } from '../nalee';
import type { FieldLayout, Planting, Way, WayKind } from './layout';
import type { OverlayPalette, Tones } from './palette';
import { EDGE, rasterise, rasteriseShadow, TONES, grownTo, voxelBush, voxelTree } from './voxels';
import type { Sprite, VoxelPlant } from './voxels';

/** How far a way's strip runs on past its ends, in cells, so no seam shows where ways meet. */
const REACH = 0.5;
/** Every shadow falls this way, as an angle on the canvas (90 degrees is straight down). */
const SHADOW_ANGLE = (75 * Math.PI) / 180;
const SHADOW_DIRECTION: Point = [Math.cos(SHADOW_ANGLE), Math.sin(SHADOW_ANGLE)];
/** Shadow length of a tree and of a bush, in cells. */
const TREE_SHADOW = 2.6;
const BUSH_SHADOW = 0.8;

/** Side of a block, in plan cells. */
const BLOCK = 1;
/** Block shapes made per tile and kind; each plant takes one by seed. */
const SHAPES = { tree: 7, bush: 5 };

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
  /** How trees and bushes are drawn: round dots (the default) or blocks. */
  plants?: PlantStyle;
}

export type PlantStyle = 'dots' | 'blocks';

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
  /** Which tones it takes as blocks. */
  tones: keyof OverlayPalette['blocks'];
  /** Shadow length in canvas units. */
  shadow: number;
  /** Growth at which it starts to come up. */
  delay: number;
}

export function createOverlays(config: OverlayConfig): Overlays {
  const { seed, layout, toWorld, cell, palette, plants: style = 'dots' } = config;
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
      tones: isTree ? (straw ? 'straw' : 'canopy') : 'bush',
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

  const blocks = style === 'blocks';
  return {
    roads: drawWays('road'),
    laneways: drawWays('laneway'),
    trees: blocks ? drawBlocks('tree', trees, cell, palette, seed) : drawPlants(trees),
    bushes: blocks ? drawBlocks('bush', bushes, cell, palette, seed) : drawPlants(bushes),
  };
}

/** A plant as blocks: one of its tile's shapes, in its own tones. */
interface BlockPlant {
  plant: Plant;
  shape: number;
}

/**
 * Draws plants as blocks. The shapes come from their own generator, so the dots
 * and everything else stay as they were; each plant picks one, so a row is not
 * all alike. Sprites are drawn with the transform set aside, at whole device
 * pixels, scaled by a whole number of pixels per sprite pixel.
 */
function drawBlocks(
  kind: Planting['kind'],
  group: Plant[],
  cell: number,
  palette: OverlayPalette,
  seed: string,
): DrawLayer {
  const rng = Random.createRandom(`${seed}-blocks-${kind}`);
  const shapes = blockShapes(kind, rng);
  const placed: BlockPlant[] = group
    .map((plant) => ({ plant, shape: rng.rangeFloor(0, shapes.length) }))
    // Nearer is south and west: it is drawn last, over what stands behind it.
    .sort((a, b) => a.plant.at[1] - a.plant.at[0] - (b.plant.at[1] - b.plant.at[0]));

  const bodies = new Map<string, SpriteImage>();
  const shadows = new Map<string, SpriteImage>();
  const bodyOf = (shape: number, tones: Tones, levels: number) =>
    cached(bodies, `${shape}:${levels}:${tones.top}`, () => {
      const trunk = palette.blocks.trunk;
      const colours = TONES.map(([material, face]) => (material === 'leaf' ? tones : trunk)[face]);
      return [rasterise(grownTo(shapes[shape], levels)), colours];
    });
  const shadowOf = (shape: number, levels: number) =>
    cached(shadows, `${shape}:${levels}`, () => [
      rasteriseShadow(grownTo(shapes[shape], levels)),
      [palette.shadow],
    ]);

  return (context, growth, size = 1) => {
    const m = context.getTransform();
    // Device pixels per sprite pixel: never less than one, always whole.
    const unit = blockUnit(cell, m.a, size);
    const { width, height } = context.canvas;
    const standing = placed
      .map(({ plant, shape }) => {
        const [x, y] = plant.at;
        const grown = eases.sineOut(progress(growth, plant.delay, PLANT_SPAN));
        return {
          plant,
          shape,
          levels: Math.ceil(shapes[shape].height * grown),
          foot: [Math.round(m.a * x + m.c * y + m.e), Math.round(m.b * x + m.d * y + m.f)] as Point,
        };
      })
      .filter(({ levels, foot: [x, y] }) => {
        const margin = 24 * EDGE * unit;
        const near = x > -margin && y > -margin && x < width + margin && y < height + margin;
        return levels > 0 && near;
      });
    if (standing.length === 0) return;

    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.imageSmoothingEnabled = false;
    // Shadows go on opaque into a scratch canvas, then over the fields in one
    // pass, so where they overlap they stay one flat tone.
    const cast = standing.map(({ shape, levels, foot }) => ({
      sprite: shadowOf(shape, levels),
      foot,
    }));
    const box = clip(spriteBounds(cast, unit), width, height);
    const scratch = scratchFor(box.w, box.h);
    if (scratch) {
      const scratchContext = scratch.getContext('2d')!;
      scratchContext.clearRect(0, 0, box.w, box.h);
      scratchContext.imageSmoothingEnabled = false;
      cast.forEach(({ sprite, foot }) =>
        drawSprite(scratchContext, sprite, [foot[0] - box.x, foot[1] - box.y], unit),
      );
      context.globalAlpha = palette.shadowAlpha;
      context.drawImage(scratch, 0, 0, box.w, box.h, box.x, box.y, box.w, box.h);
      context.globalAlpha = 1;
    }
    standing.forEach(({ plant, shape, levels, foot }) =>
      drawSprite(context, bodyOf(shape, palette.blocks[plant.tones], levels), foot, unit),
    );
    context.restore();
  };
}

type SpriteImage = Sprite & { image: CanvasImageSource };

/**
 * Device pixels per sprite pixel, for a canvas `scale` (zoom times pixel ratio):
 * never less than one, always whole, so blocks stay square and crisp.
 */
export const blockUnit = (cell: number, scale: number, size = 1) =>
  Math.max(1, Math.round(((BLOCK * cell) / EDGE) * scale * size));

/** The shapes a tile's plants of one kind choose from. */
export function blockShapes(kind: Planting['kind'], rng: typeof Random): VoxelPlant[] {
  return Array.from({ length: SHAPES[kind] }, () =>
    kind === 'tree' ? voxelTree(rng) : voxelBush(rng),
  );
}

/** A sprite painted once at one canvas pixel per sprite pixel, kept under `key`. */
function cached(
  store: Map<string, SpriteImage>,
  key: string,
  make: () => [Sprite, string[]],
): SpriteImage {
  const made = store.get(key);
  if (made) return made;
  const [sprite, colours] = make();
  const image = document.createElement('canvas');
  image.width = Math.max(1, sprite.width);
  image.height = Math.max(1, sprite.height);
  const imageContext = image.getContext('2d')!;
  sprite.pixels.forEach((tone, index) => {
    if (tone === 0) return;
    imageContext.fillStyle = colours[tone - 1];
    imageContext.fillRect(index % sprite.width, Math.floor(index / sprite.width), 1, 1);
  });
  const done = { ...sprite, image };
  store.set(key, done);
  return done;
}

function drawSprite(
  context: CanvasRenderingContext2D,
  sprite: SpriteImage,
  [x, y]: Point,
  unit: number,
) {
  if (sprite.width === 0) return;
  const { image, left, top, width, height } = sprite;
  context.drawImage(image, x + left * unit, y + top * unit, width * unit, height * unit);
}

/** The device pixel box round some placed sprites. */
function spriteBounds(placed: { sprite: Sprite; foot: Point }[], unit: number): Box {
  const lefts = placed.map(({ sprite, foot }) => foot[0] + sprite.left * unit);
  const tops = placed.map(({ sprite, foot }) => foot[1] + sprite.top * unit);
  const rights = placed.map(({ sprite, foot }) => foot[0] + (sprite.left + sprite.width) * unit);
  const bottoms = placed.map(({ sprite, foot }) => foot[1] + (sprite.top + sprite.height) * unit);
  const [x, y] = [Math.min(...lefts), Math.min(...tops)];
  return { x, y, w: Math.max(...rights) - x, h: Math.max(...bottoms) - y };
}

/** A box cut down to the canvas. */
function clip({ x, y, w, h }: Box, width: number, height: number): Box {
  const [left, top] = [Math.max(0, x), Math.max(0, y)];
  return { x: left, y: top, w: Math.min(width, x + w) - left, h: Math.min(height, y + h) - top };
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

let scratch: HTMLCanvasElement | undefined;
/** One scratch canvas for every tile, grown as needed. */
function scratchFor(w: number, h: number): HTMLCanvasElement | undefined {
  if (w <= 0 || h <= 0) return undefined;
  scratch ??= document.createElement('canvas');
  if (scratch.width < w) scratch.width = w;
  if (scratch.height < h) scratch.height = h;
  return scratch;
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
