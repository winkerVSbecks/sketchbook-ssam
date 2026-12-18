/**
 * Trees and bushes as small stacks of cubes, in a fixed oblique projection.
 *
 * A plant is a set of voxels on a whole-block grid: `i` runs east, `j` south and
 * `k` up. It is rasterised once into a sprite of square sprite pixels, each
 * holding a tone (top, lit west side or shaded south side, of leaf or trunk),
 * and its cast shadow into a second sprite on the ground. The drawer scales
 * both by a whole number of device pixels, so every block stays square and crisp.
 *
 * Projection: a cube's top face is `EDGE` sprite pixels square, and each level up
 * moves it `RISE` pixels right and `RISE` up, so the west and south sides show as
 * staircase bands. Light comes from the north-west: tops are lightest, west sides
 * lit, south sides in shade, and shadows fall south and a little east.
 *
 * Everything here is pure, so `scripts/punjab-fields-smoke.ts` can check it.
 */
import Random from 'canvas-sketch-util/random';

/** Side of a cube's top face, in sprite pixels. */
export const EDGE = 2;
/** How far each level up moves a cube, right and up, in sprite pixels. */
export const RISE = 1;
/** Every shadow falls this way, as an angle on the canvas (90 degrees is straight down). */
export const SHADOW_ANGLE = (75 * Math.PI) / 180;
/**
 * Shadow length per level of height, in blocks: long, low evening light, so a
 * tree throws a narrow shadow two to three times its height (2.5 times the 0.6
 * it once was). A bush or mound's is as much longer, for its height.
 */
export const SHADOW_SLOPE = 1.5;

export type Material = 'leaf' | 'trunk';
export type Face = 'top' | 'lit' | 'shade';

/** Tones in a sprite: 0 is empty, the rest index `TONES`. */
export const TONES: ReadonlyArray<readonly [Material, Face]> = [
  ['leaf', 'top'],
  ['leaf', 'lit'],
  ['leaf', 'shade'],
  ['trunk', 'top'],
  ['trunk', 'lit'],
  ['trunk', 'shade'],
];
const toneOf = (material: Material, face: Face) =>
  1 + TONES.findIndex(([m, f]) => m === material && f === face);

export interface Voxel {
  i: number;
  j: number;
  k: number;
  material: Material;
}

/** A plant's blocks, standing on the ground at block (0, 0). */
export interface VoxelPlant {
  voxels: Voxel[];
  /** Levels from the ground to the top of the highest block. */
  height: number;
}

/** A grid of sprite pixels, placed against the plant's foot. */
export interface Sprite {
  width: number;
  height: number;
  /** Sprite pixel offset of the grid's top-left corner from the plant's foot. */
  left: number;
  top: number;
  /** Row by row; 0 is empty. In a shadow every filled pixel is 1. */
  pixels: Uint8Array;
}

/**
 * A tree: a trunk of one or two blocks under a crown. Shapes vary by seed: a
 * round crown, a tall narrow one, or a wide flat one.
 */
export function voxelTree(rng: typeof Random): VoxelPlant {
  const trunk = rng.rangeFloor(1, 3);
  const shape = rng.pick(['round', 'round', 'tall', 'wide']) as 'round' | 'tall' | 'wide';
  const radius = { round: rng.range(1.6, 2.4), tall: rng.range(1, 1.5), wide: rng.range(2.3, 2.9) }[
    shape
  ];
  const levels = { round: rng.rangeFloor(3, 5), tall: rng.rangeFloor(5, 7), wide: 2 }[shape];
  const crown = blob(rng, radius, levels, trunk);
  const stem: Voxel[] = Array.from({ length: trunk }, (_, k) => ({
    i: 0,
    j: 0,
    k,
    material: 'trunk',
  }));
  return plantOf([...stem, ...crown]);
}

/** A bush: a low mound of leaf, one or two levels, straight off the ground. */
export function voxelBush(rng: typeof Random): VoxelPlant {
  return plantOf(blob(rng, rng.range(0.9, 1.7), rng.rangeFloor(1, 3), 0));
}

/**
 * A hay mound: a low dome of straw straight off the ground, three levels high
 * and six to eight blocks across, about the spread of a tree's crown seen from
 * above, yet no taller than the lowest tree. Most are round; some are drawn
 * out one way into a ridge. Each level is the base ellipse shrunk by the
 * heap's profile (`PROFILE`), and only over blocks of the level below whose
 * four sides are covered, so every level steps in from the one under it and
 * the top stays rounded. Its blocks are `leaf`, the material that takes the
 * plant's own tones, which for a mound are the straw ones.
 */
const PROFILE = [1, 0.72, 0.42];
export function voxelMound(rng: typeof Random): VoxelPlant {
  const shape = rng.pick(['round', 'round', 'long']) as 'round' | 'long';
  const r = rng.range(2.8, 3.4);
  const across = rng.chance(0.5);
  const [long, short] = [r * 1.2, r * 0.75];
  const [rx, ry] = { round: [r, r], long: across ? [long, short] : [short, long] }[shape];
  const reach = Math.ceil(Math.max(rx, ry) * 1.15);
  const voxels: Voxel[] = [];
  let below = new Set<string>();
  const inside = (i: number, j: number) =>
    [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].every(([di, dj]) => below.has(`${i + di},${j + dj}`));
  PROFILE.forEach((profile, k) => {
    const here = new Set<string>();
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const key = `${i},${j}`;
        const d = Math.hypot(i / (rx * profile), j / (ry * profile));
        // Only a level's rim is ever nicked, and rarely, so the dome stays whole.
        const kept = d <= 1.15 && !(d > 0.9 && rng.chance(0.15));
        if (kept && (k === 0 || inside(i, j))) here.add(key);
      }
    }
    here.forEach((key) => {
      const [i, j] = key.split(',').map(Number);
      voxels.push({ i, j, k, material: 'leaf' });
    });
    below = here;
  });
  return plantOf(voxels);
}

/**
 * How far a plant's body, and with `shadow` its shadow too, reaches from its
 * foot in any direction, in blocks: the radius of the smallest circle round the
 * foot that holds them.
 */
export function spriteReach({ voxels }: VoxelPlant, shadow = false): number {
  let reach = 0;
  const sprites = shadow ? [rasterise(voxels), rasteriseShadow(voxels)] : [rasterise(voxels)];
  sprites.forEach(({ width, left, top, pixels }) =>
    pixels.forEach((tone, index) => {
      if (tone === 0) return;
      const [x, y] = [left + (index % width), top + Math.floor(index / width)];
      // The pixel's farthest corner from the foot.
      const dx = Math.max(Math.abs(x), Math.abs(x + 1));
      const dy = Math.max(Math.abs(y), Math.abs(y + 1));
      reach = Math.max(reach, Math.hypot(dx, dy) / EDGE);
    }),
  );
  return reach;
}

/**
 * Leaf blocks inside an ellipsoid of `radius` blocks across and `levels` high,
 * starting `base` levels up. Some edge blocks are knocked off, so no two match;
 * the middle column always stays, so nothing floats.
 */
function blob(rng: typeof Random, radius: number, levels: number, base: number): Voxel[] {
  const reach = Math.ceil(radius);
  const middle = (levels - 1) / 2;
  const voxels: Voxel[] = [];
  for (let level = 0; level < levels; level++) {
    // Rounder at the middle level, narrower at the top and bottom.
    const across = levels === 1 ? 1 : 1 - ((level - middle) / (middle + 1)) ** 2;
    const r = radius * Math.sqrt(across);
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const d = Math.hypot(i, j);
        const inside = d <= r + 0.35;
        const edge = d > r - 0.6;
        const kept = i === 0 && j === 0 ? true : inside && !(edge && rng.chance(0.3));
        if (kept) voxels.push({ i, j, k: base + level, material: 'leaf' });
      }
    }
  }
  return voxels;
}

function plantOf(voxels: Voxel[]): VoxelPlant {
  return { voxels, height: Math.max(...voxels.map(({ k }) => k)) + 1 };
}

/** The voxels up to `levels` levels, for a plant still coming up. */
export const grownTo = ({ voxels }: VoxelPlant, levels: number): Voxel[] =>
  voxels.filter(({ k }) => k < levels);

/** Paints into a sparse map of sprite pixels, so the bounds come last. */
class Canvas {
  readonly cells = new Map<string, { x: number; y: number; tone: number }>();
  fill(x: number, y: number, w: number, h: number, tone: number) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++)
        this.cells.set(`${x + dx},${y + dy}`, { x: x + dx, y: y + dy, tone });
    }
  }
  sprite(): Sprite {
    const cells = [...this.cells.values()];
    if (cells.length === 0)
      return { width: 0, height: 0, left: 0, top: 0, pixels: new Uint8Array() };
    const left = Math.min(...cells.map(({ x }) => x));
    const top = Math.min(...cells.map(({ y }) => y));
    const width = Math.max(...cells.map(({ x }) => x)) - left + 1;
    const height = Math.max(...cells.map(({ y }) => y)) - top + 1;
    const pixels = new Uint8Array(width * height);
    cells.forEach(({ x, y, tone }) => (pixels[(y - top) * width + (x - left)] = tone));
    return { width, height, left, top, pixels };
  }
}

/**
 * Sprite pixel offset of the plant's foot: the middle of block (0, 0) on the
 * ground. Every block corner sits on a multiple of `EDGE` from it, give or take
 * `RISE` per level.
 */
const FOOT = EDGE / 2;

/** The plant's blocks as seen, back to front, so nearer faces cover farther ones. */
export function rasterise(voxels: Voxel[]): Sprite {
  const canvas = new Canvas();
  // Seen from the south-west and above: farther is north, east and lower.
  const order = [...voxels].sort((a, b) => a.k + a.j - a.i - (b.k + b.j - b.i) || a.k - b.k);
  order.forEach(({ i, j, k, material }) => {
    const x = i * EDGE + k * RISE - FOOT;
    const y = j * EDGE - k * RISE - FOOT;
    for (let t = 0; t < RISE; t++) {
      // Each step of the rise leaves a column showing on the west and a row on the south.
      canvas.fill(x + t, y - t, 1, EDGE, toneOf(material, 'lit'));
      canvas.fill(x + t, y - t + EDGE - 1, EDGE, 1, toneOf(material, 'shade'));
    }
    canvas.fill(x + RISE, y - RISE, EDGE, EDGE, toneOf(material, 'top'));
  });
  return canvas.sprite();
}

/**
 * Where the blocks shade the ground: each block's footprint, cast along the
 * light for its height, in whole blocks.
 */
export function rasteriseShadow(voxels: Voxel[]): Sprite {
  const canvas = new Canvas();
  const [dx, dy] = [Math.cos(SHADOW_ANGLE) * SHADOW_SLOPE, Math.sin(SHADOW_ANGLE) * SHADOW_SLOPE];
  voxels.forEach(({ i, j, k }) => {
    for (let t = 0; t <= k + 1; t++) {
      const [ci, cj] = [i + Math.round(t * dx), j + Math.round(t * dy)];
      canvas.fill(ci * EDGE - FOOT, cj * EDGE - FOOT, EDGE, EDGE, 1);
    }
  });
  return canvas.sprite();
}
