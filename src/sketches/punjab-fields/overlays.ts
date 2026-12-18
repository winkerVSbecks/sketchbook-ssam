/**
 * What lies on top of the fields: roads, laneways, trees and bushes, all flat
 * marks in the language of the fills. Everything is placed once, in canvas
 * units; the drawers returned only grow it.
 *
 * Plants are round dots by default. With `plants: 'blocks'` they are stacks of
 * cubes instead (`voxels.ts`), drawn in whole device pixels so they stay crisp
 * at any zoom and while the view moves. Given plots to stand on (`hay`), blocks
 * also bring hay mounds: low domes of straw near a corner or edge of some plots;
 * given farmsteads (`pind`), their buildings, as blocks too.
 *
 * `timing` says when each thing grows. `'staggered'` (the default, Weave's) runs
 * the ways out early, one after another down and across the canvas, and raises
 * the plants down the canvas as the fields beside them fill. `'together'`
 * (Fields') runs every way out over the whole growing time and raises every
 * plant, mound and shadow at once in its last third.
 */
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import type { Coord, DomainToWorld } from '../nalee';
import type { FieldLayout, Planting, Plot, Way, WayKind } from './layout';
import type { OverlayPalette, Tones } from './palette';
import type { Farmstead } from './pind';
import {
  EDGE,
  grownTo,
  rasterise,
  rasteriseShadow,
  spriteReach,
  TONES,
  voxelBush,
  voxelMound,
  voxelTree,
} from './voxels';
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

/** Share of the plots a mound may stand on (`hay`) that have one, or a pair. */
export const HAY_SHARE = 1 / 12;
/** Share of those with a mound that have a pair. */
const HAY_PAIR = 0.2;
/** Mound shapes made per tile; each mound takes one by seed. */
const HAY_SHAPES = 5;
/** Room left between a mound's body and its plot's edge, in plan cells. */
const HAY_INSET = 1;
/** Room left between a mound's body and a plant's, and between the footprints of a pair. */
const HAY_CLEAR = 0.5;
/** No mound stands this near a shown farmstead's plot, in plan cells, nor on it. */
export const HAY_PIND_GAP = 6;
/** Places tried in a plot before it goes without. */
const HAY_TRIES = 16;

/** Staggered shares of the growing time: ways run out early, plants rise as the fields fill. */
const WAY_SPAN = 0.45;
const LAST_WAY_START = 0.2;
const PLANT_START = 0.25;
const PLANT_SPAN = 0.25;
/** Growth at which every plant starts to come up, together: it takes the last third. */
const PLANTS_TOGETHER_START = 2 / 3;

/** When things grow: see the top of this file. */
export type GrowthTiming = 'staggered' | 'together';

/** The growth at which something starts, and how much growth it takes. */
export interface GrowthSpan {
  delay: number;
  span: number;
}

/** `size` enlarges plants where they stand; ways ignore it. */
type DrawLayer = (context: CanvasRenderingContext2D, growth: number, size?: number) => void;

export interface Overlays {
  roads: DrawLayer;
  laneways: DrawLayer;
  trees: DrawLayer;
  bushes: DrawLayer;
  /** Draws nothing unless the plants are blocks and plots were given for them. */
  hayMounds: DrawLayer;
  /** The farmsteads' buildings: nothing unless the plants are blocks and farmsteads were given. */
  pind: DrawLayer;
  /**
   * Block plants only: their shadows, opaque, in device pixels, into a scratch
   * canvas (`drawShadowLayer`) for the layers named. Block layers draw no
   * shadow themselves, so every shadow lies under every plant. Dots draw their
   * own and this draws nothing.
   */
  shadows: CastShadows;
}

export type BlockLayerName = 'trees' | 'bushes' | 'hayMounds' | 'pind';

type CastShadows = (
  scratch: CanvasRenderingContext2D,
  context: CanvasRenderingContext2D,
  growth: number,
  size: number,
  layers: BlockLayerName[],
) => void;

/** A layer of blocks: its bodies, and its shadows cast into a scratch canvas. */
export interface BlockLayer {
  body: DrawLayer;
  cast: (
    scratch: CanvasRenderingContext2D,
    context: CanvasRenderingContext2D,
    growth: number,
    size: number,
  ) => void;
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
  /** Plots of the layout hay mounds may stand on. Only block plants bring mounds. */
  hay?: Plot[];
  /** When ways and plants grow: `'staggered'` (the default) or `'together'`. */
  timing?: GrowthTiming;
  /**
   * Farmsteads (`pind.ts`), with blocks only: `layer` draws their buildings and
   * walls (`pind-draw.ts`) as the `pind` layer, with their rings of trees as
   * blocks, its shadows with the rest.
   * `shown` says whether farmsteads are shown, read as each frame is drawn:
   * while they are, no mound stands on or right beside one.
   */
  pind?: { farmsteads: Farmstead[]; shown: () => boolean; layer?: BlockLayer };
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
  /** When it comes up. */
  grows: GrowthSpan;
}

export function createOverlays(config: OverlayConfig): Overlays {
  const { seed, layout, toWorld, cell, palette, plants: style = 'dots' } = config;
  const timing = config.timing ?? 'staggered';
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
      grows: plantGrowth(timing, y, rows),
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
        eases.sineInOut(progressIn(growth, wayGrowth(timing, way, { cols, rows })));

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
          scale: size * eases.sineOut(progressIn(growth, plant.grows)),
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

  const nothing: DrawLayer = () => {};
  const blockLayer = (kind: Planting['kind'], group: Plant[]) => {
    const { shapes, placed } = blockPlants(kind, group, seed);
    return drawBlocks(shapes, placed, cell, palette);
  };
  const hayLayer = (): BlockLayer | undefined => {
    if (!config.hay?.length) return undefined;
    const shapes = moundShapes(seed);
    const mounds = placeMounds({ seed, layout, plots: config.hay, shapes });
    const pind = config.pind;
    const pindPlots = pind?.farmsteads.map(({ plot }) => plot) ?? [];
    const placed = mounds.map(
      (mound): BlockPlant => ({
        at: toWorld(mound.x, mound.y),
        tones: 'hay',
        grows: plantGrowth(timing, mound.y, rows),
        shape: mound.shape,
        hidden: pind && standsOn(pindPlots, mound, HAY_PIND_GAP) ? pind.shown : undefined,
      }),
    );
    return drawBlocks(shapes, placed, cell, palette);
  };
  /** The farmsteads' rings of trees, in the tile's own tree shapes and the canopy greens. */
  const ringLayer = (): BlockLayer | undefined => {
    const farmsteads = config.pind?.farmsteads ?? [];
    if (!farmsteads.some(({ trees }) => trees.length)) return undefined;
    const placed = farmsteads.flatMap(({ trees }) =>
      trees.map(
        ({ x, y, shape }): BlockPlant => ({
          at: toWorld(x, y),
          tones: 'canopy',
          grows: plantGrowth(timing, y, rows),
          shape,
        }),
      ),
    );
    // The tile's tree shapes, as `pind.ts` picks them (`treeShapes`).
    return drawBlocks(blockShapes('tree', Random.createRandom(`${seed}-blocks-tree`)), placed, cell, palette);
  };
  const wayLayers = { roads: drawWays('road'), laneways: drawWays('laneway') };
  if (style !== 'blocks') {
    return {
      ...wayLayers,
      trees: drawPlants(trees),
      bushes: drawPlants(bushes),
      hayMounds: nothing,
      pind: nothing,
      shadows: () => {},
    };
  }
  const layers: Partial<Record<BlockLayerName, BlockLayer>> = {
    trees: blockLayer('tree', trees),
    bushes: blockLayer('bush', bushes),
    hayMounds: hayLayer(),
    pind: both(config.pind?.layer, ringLayer()),
  };
  return {
    ...wayLayers,
    trees: layers.trees!.body,
    bushes: layers.bushes!.body,
    hayMounds: layers.hayMounds?.body ?? nothing,
    pind: layers.pind?.body ?? nothing,
    shadows: (scratch, context, growth, size, names) =>
      names.forEach((name) => layers[name]?.cast(scratch, context, growth, size)),
  };
}

/**
 * Two layers drawn as one: the first's bodies, then the second's. Their
 * silhouettes never overlap (`pind.ts` keeps the ring trees clear of the
 * buildings), so the order between them does not show.
 */
function both(first?: BlockLayer, second?: BlockLayer): BlockLayer | undefined {
  if (!first || !second) return first ?? second;
  return {
    body: (context, growth, size) => {
      first.body(context, growth, size);
      second.body(context, growth, size);
    },
    cast: (scratch, context, growth, size) => {
      first.cast(scratch, context, growth, size);
      second.cast(scratch, context, growth, size);
    },
  };
}

/** Something drawn as blocks: one of its tile's shapes, in its own tones. */
interface BlockPlant {
  at: Point;
  tones: keyof OverlayPalette['blocks'];
  /** When it comes up, its shadow with it. */
  grows: GrowthSpan;
  shape: number;
  /** Asked as each frame is drawn: if it says so, this one is left out, shadow and all. */
  hidden?: () => boolean;
}

/**
 * Trees or bushes as blocks. The shapes come from their own generator, so the
 * dots and everything else stay as they were; each plant picks one, so a row is
 * not all alike.
 */
function blockPlants(kind: Planting['kind'], group: Plant[], seed: string) {
  const rng = Random.createRandom(`${seed}-blocks-${kind}`);
  const shapes = blockShapes(kind, rng);
  const placed = group.map(
    ({ at, tones, grows }): BlockPlant => ({
      at,
      tones,
      grows,
      shape: rng.rangeFloor(0, shapes.length),
    }),
  );
  return { shapes, placed };
}

/**
 * Draws blocks. Sprites are drawn with the transform set aside, at whole device
 * pixels, scaled by a whole number of pixels per sprite pixel.
 */
function drawBlocks(
  shapes: VoxelPlant[],
  unsorted: BlockPlant[],
  cell: number,
  palette: OverlayPalette,
): BlockLayer {
  // Nearer is south and west: it is drawn last, over what stands behind it.
  const placed = [...unsorted].sort((a, b) => a.at[1] - a.at[0] - (b.at[1] - b.at[0]));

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

  /** What stands at this growth near the canvas, with its foot in device pixels. */
  const standingIn = (context: CanvasRenderingContext2D, growth: number, size: number) => {
    const m = context.getTransform();
    // Device pixels per sprite pixel: never less than one, always whole.
    const unit = blockUnit(cell, m.a, size);
    const { width, height } = context.canvas;
    // Room for the longest shadow, in device pixels.
    const margin = 48 * EDGE * unit;
    const standing = placed
      .filter((plant) => !plant.hidden?.())
      .map((plant) => {
        const {
          at: [x, y],
          shape,
        } = plant;
        const grown = eases.sineOut(progressIn(growth, plant.grows));
        return {
          plant,
          shape,
          levels: Math.ceil(shapes[shape].height * grown),
          foot: [Math.round(m.a * x + m.c * y + m.e), Math.round(m.b * x + m.d * y + m.f)] as Point,
        };
      })
      .filter(({ levels, foot: [x, y] }) => {
        const near = x > -margin && y > -margin && x < width + margin && y < height + margin;
        return levels > 0 && near;
      });
    return { standing, unit };
  };

  return {
    body: (context, growth, size = 1) => {
      const { standing, unit } = standingIn(context, growth, size);
      if (standing.length === 0) return;
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.imageSmoothingEnabled = false;
      standing.forEach(({ plant, shape, levels, foot }) =>
        drawSprite(context, bodyOf(shape, palette.blocks[plant.tones], levels), foot, unit),
      );
      context.restore();
    },
    cast: (scratch, context, growth, size) => {
      const { standing, unit } = standingIn(context, growth, size);
      standing.forEach(({ shape, levels, foot }) =>
        drawSprite(scratch, shadowOf(shape, levels), foot, unit),
      );
    },
  };
}

/**
 * Lays shadows over what is drawn so far, as one layer: `cast` draws them
 * opaque into a scratch canvas the size of the canvas, with no transform, and
 * that goes over the canvas once at `alpha`, so where shadows overlap, within
 * a tile or across tiles, they stay one flat tone.
 */
export function drawShadowLayer(
  context: CanvasRenderingContext2D,
  alpha: number,
  cast: (scratch: CanvasRenderingContext2D) => void,
) {
  const { width, height } = context.canvas;
  const canvas = scratchFor(width, height);
  if (!canvas) return;
  const scratch = canvas.getContext('2d')!;
  scratch.setTransform(1, 0, 0, 1, 0, 0);
  scratch.clearRect(0, 0, width, height);
  scratch.imageSmoothingEnabled = false;
  cast(scratch);
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = alpha;
  context.drawImage(canvas, 0, 0, width, height, 0, 0, width, height);
  context.restore();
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

/** A hay mound, at a point of its tile's lattice, as one of the tile's mound shapes. */
export interface Mound extends Coord {
  shape: number;
}

/** Whether a mound stands on one of these plots, or within `margin` cells of one. */
export const standsOn = (plots: Plot[], { x, y }: Coord, margin = 0) =>
  plots.some(
    (plot) =>
      x > plot.x - margin &&
      x < plot.x + plot.w + margin &&
      y > plot.y - margin &&
      y < plot.y + plot.h + margin,
  );

/** The shapes a tile's hay mounds choose from. */
export const moundShapes = (seed: string): VoxelPlant[] => {
  const rng = Random.createRandom(`${seed}-hay`);
  return Array.from({ length: HAY_SHAPES }, () => voxelMound(rng));
};

interface MoundConfig {
  seed: string;
  layout: FieldLayout;
  /** The plots a mound may stand on. */
  plots: Plot[];
  shapes: VoxelPlant[];
}

/**
 * Hay mounds for some plots: on about `HAY_SHARE` of them one, now and then a
 * pair, by chances seeded by the plot's place alone. A mound stands near a
 * corner or along an edge, its body `HAY_INSET` inside the plot, and clear of
 * every tree and bush (at the farthest any of the tile's shapes reach). Shadows
 * may fall across edges: they lie under every plant.
 * A plot with no such place goes without.
 */
export function placeMounds({ seed, layout, plots, shapes }: MoundConfig): Mound[] {
  const reachOf = (kind: Planting['kind']) => {
    const plants = blockShapes(kind, Random.createRandom(`${seed}-blocks-${kind}`));
    return Math.max(...plants.map((plant) => spriteReach(plant)));
  };
  const plantReach = { tree: reachOf('tree'), bush: reachOf('bush') };
  const reaches = shapes.map((plant) => spriteReach(plant));
  // The two of a pair stand closer: only their footprints keep apart.
  const feet = shapes.map(
    ({ voxels }) => Math.max(...voxels.map(({ i, j }) => Math.hypot(i, j))) + 1,
  );

  const fits = (plot: Plot, { x, y, shape }: Mound, others: Mound[]) => {
    // A hair less, so a mound put exactly `room` in is not lost to rounding.
    const room = reaches[shape] + HAY_INSET - 1e-9;
    const inside =
      x - plot.x >= room &&
      plot.x + plot.w - x >= room &&
      y - plot.y >= room &&
      plot.y + plot.h - y >= room;
    const clear = (other: Coord, reach: number) =>
      Math.hypot(other.x - x, other.y - y) >= reaches[shape] + reach + HAY_CLEAR;
    return (
      inside &&
      layout.plantings.every((planting) => clear(planting, plantReach[planting.kind])) &&
      others.every(
        (other) => Math.hypot(other.x - x, other.y - y) >= feet[shape] + feet[other.shape],
      )
    );
  };

  return plots.flatMap((plot) => {
    const rng = Random.createRandom(`${seed}/plot/${plot.x},${plot.y}/hay`);
    if (!rng.chance(HAY_SHARE)) return [];
    const pair = rng.chance(HAY_PAIR);
    const pickShape = () => rng.rangeFloor(0, shapes.length);
    for (let attempt = 0; attempt < HAY_TRIES; attempt++) {
      const shape = pickShape();
      const room = reaches[shape] + HAY_INSET;
      // Near a corner, or anywhere along one edge, `room` in from it.
      const corner = rng.chance(0.5);
      const [right, bottom] = [rng.chance(0.5), rng.chance(0.5)];
      const alongX = plot.w >= plot.h;
      const [nearX, nearY] = [
        right ? plot.x + plot.w - room : plot.x + room,
        bottom ? plot.y + plot.h - room : plot.y + room,
      ];
      const first: Mound = corner
        ? { x: nearX, y: nearY, shape }
        : alongX
          ? { x: rng.range(plot.x + room, plot.x + plot.w - room), y: nearY, shape }
          : { x: nearX, y: rng.range(plot.y + room, plot.y + plot.h - room), shape };
      if (!fits(plot, first, [])) continue;
      if (!pair) return [first];
      // The second sits beside the first, along the plot's longer side.
      const other = pickShape();
      const step = (feet[shape] + feet[other] + HAY_CLEAR) * (rng.chance(0.5) ? 1 : -1);
      const second: Mound = alongX
        ? { x: first.x + step, y: first.y, shape: other }
        : { x: first.x, y: first.y + step, shape: other };
      return fits(plot, second, [first]) ? [first, second] : [first];
    }
    return [];
  });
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

let scratch: HTMLCanvasElement | undefined;
/**
 * One scratch canvas for the shadows of every tile, kept the canvas's size
 * exactly, as on a fresh load: left larger (after a reel, or a 2160 take), it
 * rasterised a shadow at the canvas's edge a pixel or two differently.
 */
function scratchFor(w: number, h: number): HTMLCanvasElement | undefined {
  if (w <= 0 || h <= 0) return undefined;
  scratch ??= document.createElement('canvas');
  // Setting a size clears the canvas, so only when it changes.
  if (scratch.width !== w) scratch.width = w;
  if (scratch.height !== h) scratch.height = h;
  return scratch;
}

const progressIn = (growth: number, { delay, span }: GrowthSpan) =>
  Math.min(1, Math.max(0, (growth - delay) / span));

type Lattice = Pick<FieldLayout, 'cols' | 'rows'>;

const wayDelay = ({ along, x, y }: Way, { cols, rows }: Lattice) =>
  LAST_WAY_START * (along === 'x' ? y / rows : x / cols);

/** When a way runs out to its full length. */
export const wayGrowth = (timing: GrowthTiming, way: Way, lattice: Lattice): GrowthSpan =>
  timing === 'together'
    ? { delay: 0, span: 1 }
    : { delay: wayDelay(way, lattice), span: WAY_SPAN };

/** The growth at which a way has run out to its full length, staggered: Weave's roads start then. */
export const wayGrownAt = (way: Way, lattice: Lattice) => wayDelay(way, lattice) + WAY_SPAN;

/** When a plant or mound standing `y` cells down a layout `rows` high comes up. */
export const plantGrowth = (timing: GrowthTiming, y: number, rows: number): GrowthSpan =>
  timing === 'together'
    ? { delay: PLANTS_TOGETHER_START, span: 1 - PLANTS_TOGETHER_START }
    : { delay: PLANT_START + (1 - PLANT_START - PLANT_SPAN) * (y / rows), span: PLANT_SPAN };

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
