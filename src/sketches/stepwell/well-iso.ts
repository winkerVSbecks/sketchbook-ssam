/**
 * The isometric stepwell behind `pixel.ts`: rasteriser, light, people and shading, with no DOM or pane
 * so it also runs in Node (see `scripts/stepwell-smoke.ts`).
 *
 * The camera and the finishing touches are the pixel engine's. The near half of the well is cut away
 * as in an architect's section, because at this angle it would hide everything else. The stone never
 * moves, so what each pixel shows is worked out once, along with how much sky it sees; a frame only
 * has to redo the sun's shadows, the water and the people.
 */
import type { Oklch } from 'culori';
import { bayerAt, clamp, clear, COS, createTarget, hash, lerp, noise, R2, shadeEdges, SIN } from '../../pixel-engine';
import type { PixelTarget } from '../../pixel-engine';
import type { CuspPalette } from '../../colors/cusphanger';
import { pack, shadesOf } from '../tentacle/octopus-iso';
import type { Shades } from '../tentacle/octopus-iso';
import { climb, clip, edgeOf, flights, halfOf, lastOf, pointOn, terraces, topAt } from './well';
import type { Box, Side, Vec3, WellShape } from './well';

export interface WellConfig {
  /** Where the sun is, in degrees: 0 is straight from the viewer, negative from the left. */
  sun: number;
  /** Height of the sun, in degrees. */
  height: number;
  /** How far the sun swings to either side in a loop, in degrees. */
  swing: number;
  /** Height of the water above the lowest terrace. */
  water: number;
  /** How far the reflections waver, in pixels. */
  ripple: number;
  /** Distance between people on a path, in metres. 0 leaves the well empty. */
  spacing: number;
  /** How uneven the stone is. */
  weather: number;
}

export interface WellColors {
  ground: Shades;
  stone: Shades;
  terrace: Shades;
  patch: Shades;
  earth: Shades;
  water: Shades;
  /** Clothes, one ramp each. */
  cloth: Shades[];
  skin: Shades;
  brass: Shades;
}

/** A view along one direction: two screen axes and the way toward the eye, or the light. */
interface View {
  right: Vec3;
  down: Vec3;
  toward: Vec3;
  scale: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/** What a pixel shows. The first three are the way a stone face points. */
const enum Face {
  none,
  x,
  y,
  top,
  cutX,
  cutY,
  water,
  pool,
}

interface Path {
  side: Side;
  /** Whether it gets down to the water. */
  wet: boolean;
  points: Vec3[];
  /** Distance walked at every point. */
  at: number[];
  length: number;
}

export interface Well {
  shape: WellShape;
  boxes: Box[];
  /** Depth of the bottom of the block. */
  base: number;
  /** What each pixel shows when nobody is about, and how near it is. */
  face: Uint8Array;
  depth: Float32Array;
  sky: Float32Array;
  /** The same for what the water mirrors. */
  mirror: { face: Uint8Array; depth: Float32Array };
  waterline: number;
  sunMap: Float32Array;
  paths: Path[];
  skin: number;
}

const EMPTY = -1e9;
const DEEP = 1.1;
const BASE = 0.9;
const SUN_RES = 1000;
const SKY_RES = 420;
const TAU = Math.PI * 2;

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec3): Vec3 => a.map((v) => v / Math.hypot(...a)) as Vec3;

/** The engine's own camera. */
const cameraOf = (t: PixelTarget): View => ({
  right: [1 / R2, -1 / R2, 0],
  down: [SIN / R2, SIN / R2, -COS],
  toward: [COS / R2, COS / R2, SIN],
  scale: t.scale,
  originX: t.originX,
  originY: t.originY,
  width: t.width,
  height: t.height,
});

/** A square view from the light, wide enough to hold the whole block. */
function lightView(toward: Vec3, res: number, shape: WellShape): View {
  const right = unit(cross([0, 0, 1], toward));
  const down = cross(right, toward);
  const middle: Vec3 = [-shape.pool, -shape.pool, (shape.tiers * shape.rise) / 2];
  const scale = res / (rimOf(shape) * 3.1);
  return {
    right,
    down,
    toward,
    scale,
    originX: res / 2 - dot(middle, right) * scale,
    originY: res / 2 - dot(middle, down) * scale,
    width: res,
    height: res,
  };
}

/* ---------- rasteriser ---------- */

/** Draws the parallelogram at `o` spanned by `e` and `f`, keeping the nearest depth at each pixel. */
function quad(
  view: View,
  o: Vec3,
  e: Vec3,
  f: Vec3,
  depth: Float32Array,
  face?: Uint8Array,
  id = 0,
): void {
  const { right, down, toward, scale, width, height } = view;
  const ox = view.originX + dot(o, right) * scale - 0.5;
  const oy = view.originY + dot(o, down) * scale - 0.5;
  const ex = dot(e, right) * scale;
  const ey = dot(e, down) * scale;
  const fx = dot(f, right) * scale;
  const fy = dot(f, down) * scale;
  const det = ex * fy - ey * fx;
  if (Math.abs(det) < 1e-9) return;
  const od = dot(o, toward);
  const ed = dot(e, toward);
  const fd = dot(f, toward);
  const x0 = Math.max(0, Math.ceil(ox + Math.min(0, ex, fx, ex + fx)));
  const x1 = Math.min(width - 1, Math.floor(ox + Math.max(0, ex, fx, ex + fx)));
  const y0 = Math.max(0, Math.ceil(oy + Math.min(0, ey, fy, ey + fy)));
  const y1 = Math.min(height - 1, Math.floor(oy + Math.max(0, ey, fy, ey + fy)));
  for (let iy = y0; iy <= y1; iy++) {
    const qy = iy - oy;
    for (let ix = x0; ix <= x1; ix++) {
      const qx = ix - ox;
      const s = (qx * fy - qy * fx) / det;
      const t = (ex * qy - ey * qx) / det;
      // a hair over, so that two faces that share an edge leave no gap
      if (s < -1e-6 || t < -1e-6 || s > 1.000001 || t > 1.000001) continue;
      const d = od + s * ed + t * fd;
      const i = iy * width + ix;
      if (d <= depth[i]) continue;
      depth[i] = d;
      if (face) face[i] = id;
    }
  }
}

/** The three faces of a box that a view can see. `paint` names a face from its axis. */
function drawBox(
  view: View,
  { min, max }: Box,
  depth: Float32Array,
  face?: Uint8Array,
  paint?: (axis: number) => number,
): void {
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(view.toward[axis]) < 1e-6) continue;
    const o: Vec3 = [...min];
    if (view.toward[axis] > 0) o[axis] = max[axis];
    const e: Vec3 = [0, 0, 0];
    const f: Vec3 = [0, 0, 0];
    e[(axis + 1) % 3] = size[(axis + 1) % 3];
    f[(axis + 2) % 3] = size[(axis + 2) % 3];
    // where a top meets the wall that stands on it, the wall wins
    if (axis === 2) o[2] -= 1e-3;
    quad(view, o, e, f, depth, face, paint?.(axis) ?? 0);
  }
}

/** How much of the light at a point is blocked by what the light saw first. */
function blocked(view: View, map: Float32Array, p: Vec3, frayX = 0, frayY = 0): boolean {
  const ix = Math.floor(view.originX + dot(p, view.right) * view.scale + frayX);
  const iy = Math.floor(view.originY + dot(p, view.down) * view.scale + frayY);
  if (ix < 0 || iy < 0 || ix >= view.width || iy >= view.height) return false;
  return map[iy * view.width + ix] - dot(p, view.toward) > 0.11;
}

/* ---------- well ---------- */

export const rimOf = (shape: WellShape): number => edgeOf(shape, shape.tiers) + 1.6;

/** A target whose camera fits the whole block, however many tiers it has. */
export function frameWell(shape: WellShape, size: number): PixelTarget {
  const rim = rimOf(shape);
  const wide = (rim + shape.pool) * Math.SQRT2;
  const scale = (size * 0.86) / wide;
  // the back corner of the rim is the highest point on screen, the front of the base the lowest
  const top = -rim * Math.SQRT2 * 0.5 - shape.tiers * shape.rise * (Math.sqrt(3) / 2);
  const bottom = shape.pool * Math.SQRT2 * 0.5 + 2 * (Math.sqrt(3) / 2);
  return createTarget({
    width: size,
    height: size,
    scale,
    originY: size / 2 - ((top + bottom) / 2) * scale,
  });
}

export function createWell(
  t: PixelTarget,
  shape: WellShape,
  config: WellConfig,
  random: () => number,
): Well {
  const outer = rimOf(shape);
  const base = -DEEP - BASE;
  const keep: Box = {
    min: [-outer, -outer, base],
    max: [shape.pool, shape.pool, shape.tiers * shape.rise],
  };
  const boxes = clip(
    [...terraces(shape, outer, DEEP), ...flights(shape, '-x'), ...flights(shape, '-y')],
    keep,
  );
  const n = t.width * t.height;
  const camera = cameraOf(t);
  const well: Well = {
    shape,
    boxes,
    base,
    face: new Uint8Array(n),
    depth: new Float32Array(n).fill(EMPTY),
    sky: new Float32Array(n),
    mirror: { face: new Uint8Array(n), depth: new Float32Array(n).fill(EMPTY) },
    waterline: config.water,
    sunMap: new Float32Array(SUN_RES * SUN_RES),
    paths: [],
    skin: random() * 100,
  };

  for (const box of boxes) {
    drawBox(camera, box, well.depth, well.face, (axis) => {
      if (axis === 2) return Face.top;
      const cut = box.max[axis] > shape.pool - 1e-6;
      return axis === 0 ? (cut ? Face.cutX : Face.x) : cut ? Face.cutY : Face.y;
    });
  }
  fillPool(camera, well);
  mirrorStone(camera, well);
  bakeSky(t, well);
  const starts: [Side, number][] = [['-x', -0.6], ['-y', -0.6], ['-x', 0.1], ['-y', 0.1]];
  for (let [side, start] of starts) {
    let path = walk(shape, side, start, config, random);
    // where the stairs are not laid evenly a way can end short of the water: look for another
    for (let tries = 0; !path.wet && tries < 24; tries++) {
      side = random() < 0.5 ? '-x' : '-y';
      start = random() * 1.3 - 0.9;
      path = walk(shape, side, start, config, random);
    }
    if (path.wet) well.paths.push(path);
  }
  return well;
}

/** Water up to the waterline: its surface, and the two sides the cut lays open. */
function fillPool(camera: View, well: Well): void {
  const { shape, waterline: z, depth, face } = well;
  const near = shape.pool;
  // a flooded terrace is covered too, as far back as the wall behind it
  const far = -edgeOf(shape, Math.min(shape.tiers, Math.max(0, Math.ceil(z / shape.rise))));
  const wide = near - far;
  quad(camera, [far, far, z], [wide, 0, 0], [0, wide, 0], depth, face, Face.water);
  // The sides are a hair behind the cut, so that stone cut through under water still shows as stone.
  const front = near - 1e-3;
  const side = (from: number, to: number, bottom: number, top: number) => {
    const tall: Vec3 = [0, 0, top - bottom];
    quad(camera, [front, from, bottom], [0, to - from, 0], tall, depth, face, Face.pool);
    quad(camera, [from, front, bottom], [to - from, 0, 0], tall, depth, face, Face.pool);
  };
  side(-near, near, -DEEP, Math.min(z, 0));
  for (let tier = 0; tier * shape.rise < z && tier < shape.tiers; tier++) {
    side(-edgeOf(shape, tier + 1), near, tier * shape.rise, Math.min(z, (tier + 1) * shape.rise));
  }
}

/** Stands the walls on their heads in the water. */
function mirrorStone(camera: View, well: Well): void {
  const { waterline: z, mirror } = well;
  for (const { min, max } of well.boxes) {
    if (max[2] <= z) continue;
    const box: Box = {
      min: [min[0], min[1], 2 * z - max[2]],
      max: [max[0], max[1], 2 * z - Math.max(min[2], z)],
    };
    drawBox(camera, box, mirror.depth, mirror.face, (axis) => [Face.x, Face.y, Face.none][axis]);
  }
}

/** Looks up from every pixel in many directions and counts how often there is sky. */
function bakeSky(t: PixelTarget, well: Well): void {
  const count = 28;
  const map = new Float32Array(SKY_RES * SKY_RES);
  const normals: Record<number, Vec3> = {
    [Face.x]: [1, 0, 0],
    [Face.y]: [0, 1, 0],
    [Face.cutX]: [1, 0, 0],
    [Face.cutY]: [0, 1, 0],
  };
  const total = new Float32Array(4);
  const p: Vec3 = [0, 0, 0];
  for (let k = 0; k < count; k++) {
    const up = Math.sqrt((k + 0.5) / count);
    const turn = k * 2.399963;
    const flat = Math.sqrt(1 - up * up);
    const toward: Vec3 = [Math.cos(turn) * flat, Math.sin(turn) * flat, up];
    const view = lightView(toward, SKY_RES, well.shape);
    map.fill(EMPTY);
    for (const box of well.boxes) drawBox(view, box, map);
    for (let i = 0; i < well.face.length; i++) {
      const n = normals[well.face[i]] ?? [0, 0, 1];
      const facing = dot(n, toward);
      if (facing <= 0) continue;
      place(t, i, well.face[i] ? well.depth[i] : groundDepth(t, i, well.base), p);
      if (!blocked(view, map, p)) well.sky[i] += facing;
    }
    total[0] += toward[0] > 0 ? toward[0] : 0;
    total[1] += toward[1] > 0 ? toward[1] : 0;
    total[2] += toward[2];
  }
  for (let i = 0; i < well.sky.length; i++) {
    const n = normals[well.face[i]];
    well.sky[i] /= n ? total[n[0] ? 0 : 1] : total[2];
  }
}

/** The world point behind pixel `i` at depth `d`. */
function place(t: PixelTarget, i: number, d: number, out: Vec3): void {
  const cx = ((i % t.width) + 0.5 - t.originX) / t.scale;
  const cy = (Math.floor(i / t.width) + 0.5 - t.originY) / t.scale;
  const v = cy * SIN + d * COS;
  out[0] = (cx + v) / R2;
  out[1] = (v - cx) / R2;
  out[2] = d * SIN - cy * COS;
}

/** Depth of a level plane at height `z` behind pixel `i`. */
function groundDepth(t: PixelTarget, i: number, z: number): number {
  const cy = (Math.floor(i / t.width) + 0.5 - t.originY) / t.scale;
  return (z + cy * COS) / SIN;
}

/* ---------- people ---------- */

/**
 * One way down a wall from the rim to the water, from `start` along it, -1 to 1: along the terrace to
 * the nearest flight, down it, a step out, and on to the next. Where every V stands over the top of a
 * bastion there is always a flight at hand to either side. A tier without one ends the way.
 */
function walk(shape: WellShape, side: Side, start: number, config: WellConfig, random: () => number): Path {
  const { tiers, rise, stair, ledge } = shape;
  const half = halfOf(shape);
  const dry = Math.ceil(Math.max(0, config.water) / rise);
  const points: Vec3[] = [];
  // the cut takes away everything past the pool
  const cut = shape.pool - 0.4;
  const fits = (tier: number, j: number) =>
    Math.abs(j) <= lastOf(shape, Math.max(0, tier)) && j * half < cut;
  /** Every flight of a tier, by the place of its top and the way down from it. */
  const flightsOf = (tier: number) => {
    const last = lastOf(shape, tier);
    return Array.from({ length: last * 2 + 1 }, (_, i) => i - last)
      .filter((top) => fits(tier, top) && topAt(shape, side, tier, top))
      .flatMap((top) => [-1, 1].map((way) => ({ top, way })))
      .filter(({ top, way }) => fits(tier, top + way) && !topAt(shape, side, tier, top + way));
  };
  let wet = true;
  let j = Math.round(lastOf(shape, tiers - 1) * start);
  if (!topAt(shape, side, tiers - 1, j)) j++;
  for (let tier = tiers - 1; tier >= dry; tier--) {
    const all = flightsOf(tier);
    const inside = all.filter(({ top, way }) => fits(tier - 1, top + way));
    const ways = inside.length ? inside : all;
    if (!ways.length) {
      wet = false;
      break;
    }
    const near = Math.min(...ways.map(({ top }) => Math.abs(top - j)));
    const close = ways.filter(({ top }) => Math.abs(top - j) === near);
    const { top, way } = close[Math.floor(random() * close.length)];
    if (tier === tiers - 1) points.push(pointOn(side, top * half, edgeOf(shape, tiers) + 1.2, tiers * rise));
    else if (top !== j) points.push(pointOn(side, top * half, edgeOf(shape, tier + 1) + ledge / 2, (tier + 1) * rise));
    const on = edgeOf(shape, tier) + ledge + stair / 2;
    for (let s = 0; s <= 24; s++) {
      const u = (top + way * (s / 24)) * half;
      points.push(pointOn(side, u, on, tier * rise + climb(shape, side, tier, u)));
    }
    j = top + way;
    points.push(pointOn(side, j * half, edgeOf(shape, tier) + ledge / 2, tier * rise));
  }
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    at.push(at[i - 1] + Math.hypot(...points[i].map((v, k) => v - points[i - 1][k])));
  }
  return { side, wet, points, at, length: at[at.length - 1] };
}

function along(path: Path, s: number): Vec3 {
  let i = 1;
  while (i < path.at.length - 1 && path.at[i] < s) i++;
  const [a, b] = [path.points[i - 1], path.points[i]];
  const k = clamp((s - path.at[i - 1]) / (path.at[i] - path.at[i - 1] || 1), 0, 1);
  // steps are taken one at a time, so height is not eased
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), k < 1 ? a[2] : b[2]];
}

interface Person {
  at: Vec3;
  cloth: number;
  /** Carrying a full pot, on the way up. */
  pot: boolean;
  stride: boolean;
  /** Facing left on screen. */
  left: boolean;
}

/**
 * Everyone on the stairs. They walk down one behind another and come back up the same way with water.
 * In a loop each takes the place, and the clothes, of the one `cloth` places ahead, so it closes.
 */
function people(well: Well, config: WellConfig, cloth: number, playhead: number): Person[] {
  if (config.spacing <= 0) return [];
  return well.paths.flatMap((path, order) => {
    const round = path.length * 2;
    const count = Math.max(cloth, Math.round(round / config.spacing / cloth) * cloth);
    return Array.from({ length: count }, (_, i): Person => {
      const s = (((i + 0.25 + order * 0.25 + playhead * cloth) / count) % 1) * round;
      const up = s > path.length;
      const here = up ? round - s : s;
      const at = along(path, here);
      const ahead = along(path, here + (up ? -0.2 : 0.2));
      const left = ahead[0] - ahead[1] < at[0] - at[1];
      // those coming up keep to the wall, so that nobody walks through anybody
      const out = path.side[1] === 'x' ? 0 : 1;
      at[out] += (up ? 0.13 : -0.13) * (path.side[0] === '-' ? -1 : 1);
      return {
        at,
        cloth: i % cloth,
        pot: up,
        stride: Math.floor(s * 3) % 2 === 0,
        left,
      };
    });
  });
}

/* ---------- frame ---------- */

/** The sun's direction for a point in the loop. */
export function sunAt(config: WellConfig, playhead: number): Vec3 {
  const turn = ((config.sun + config.swing * Math.sin(playhead * TAU)) * Math.PI) / 180;
  const up = (config.height * Math.PI) / 180;
  // 45° is straight from the viewer in the engine's ground axes
  const around = Math.PI / 4 - turn;
  return [Math.cos(around) * Math.cos(up), Math.sin(around) * Math.cos(up), Math.sin(up)];
}

/** Draws one frame into the target's colour buffer. `playhead` 0 and 1 give the same picture. */
export function drawWell(
  t: PixelTarget,
  well: Well,
  config: WellConfig,
  colors: WellColors,
  playhead: number,
): void {
  const { width, height, pix, zb, ground, groundZ } = t;
  const sun = sunAt(config, playhead);
  const view = lightView(sun, SUN_RES, well.shape);
  well.sunMap.fill(EMPTY);
  for (const box of well.boxes) drawBox(view, box, well.sunMap);
  // in the same order at both ends of the loop, or two people level with each other would swap
  const crowd = people(well, config, colors.cloth.length, playhead).sort(
    (a, b) => a.at[0] + a.at[1] - b.at[0] - b.at[1] || a.at[0] - b.at[0],
  );
  for (const { at } of crowd) {
    const body: Box = {
      min: [at[0] - 0.13, at[1] - 0.13, at[2]],
      max: [at[0] + 0.13, at[1] + 0.13, at[2] + 1.05],
    };
    drawBox(view, body, well.sunMap);
  }

  clear(t);
  ground.fill(0);
  const p: Vec3 = [0, 0, 0];
  for (let iy = 0; iy < height; iy++) {
    for (let ix = 0; ix < width; ix++) {
      const i = iy * width + ix;
      const face = well.face[i];
      if (face === Face.none) {
        ground[i] = 1;
        zb[i] = groundDepth(t, i, well.base);
        groundZ[i] = zb[i];
        place(t, i, zb[i], p);
        const bayer = bayerAt(ix, iy) - 0.5;
        const dark = blocked(view, well.sunMap, p, bayer * 5, bayer * 5) ? 1 : 0;
        const top = colors.ground.length - 1;
        const level = top - dark * 2.2 - (1 - Math.min(1, well.sky[i])) * 1.6 + bayer * 0.7;
        pix[i] = colors.ground[clamp(Math.round(level), 0, top)];
        continue;
      }
      zb[i] = well.depth[i];
      groundZ[i] = EMPTY;
      place(t, i, zb[i], p);
      pix[i] =
        face === Face.water
          ? waterPixel(t, well, config, colors, sun, view, i, p, playhead)
          : stonePixel(well, config, colors, sun, view, face, p, well.sky[i], ix, iy);
    }
  }
  shadeEdges(t);
  for (const person of crowd) drawPerson(t, person, colors, blockedFeet(view, well, person));
}

const blockedFeet = (view: View, well: Well, { at }: Person): boolean =>
  blocked(view, well.sunMap, [at[0], at[1], at[2] + 1.15]);

function stonePixel(
  well: Well,
  config: WellConfig,
  colors: WellColors,
  sun: Vec3,
  view: View,
  face: number,
  p: Vec3,
  sky: number,
  ix: number,
  iy: number,
): number {
  const bayer = bayerAt(ix, iy) - 0.5;
  const axis = face === Face.x || face === Face.cutX ? 0 : face === Face.top ? 2 : 1;
  if (face === Face.pool) return tone(colors.water, 0.1 + 0.3 * smooth(-1.2, 0.6, p[2] - well.waterline), bayer);
  const facing = Math.max(0, sun[axis]);
  const lit = facing > 0 && !blocked(view, well.sunMap, p) ? facing : 0;
  let light = 0.1 + 0.36 * sky + 0.72 * lit;

  if (face === Face.cutX || face === Face.cutY) {
    // strata, bending a little, and stones in the earth
    const flat = axis === 0 ? p[1] : p[0];
    const layer = noise(p[2] * 1.5 + noise(flat * 0.35, 3) * 1.4 + well.skin, 7);
    const rock = noise(flat * 2.2 + 40, p[2] * 2.6 + well.skin);
    return tone(colors.earth, light * (0.62 + 0.5 * layer) + (rock > 0.78 ? 0.14 : 0), bayer);
  }
  const wide = axis === 0 ? p[1] : p[0];
  const high = axis === 2 ? p[1] : p[2];
  const stain = noise(wide * 0.9 + well.skin, high * 1.3 + axis * 20);
  const grain = noise(wide * 3.4 + well.skin, high * 3.4 + axis * 30);
  const worn = (stain - 0.5) * 0.22 + (grain - 0.5) * 0.14;
  // here and there a joint between two blocks, on the walls
  const course = Math.floor(p[2] / 0.375);
  const block = Math.floor(wide / 0.8 + hash(course, axis));
  if (axis !== 2) light += (hash(block, course) - 0.5) * 0.12 * config.weather;
  if (stain * 0.7 + grain * 0.3 > 1 - config.weather * 0.4 + bayer * 0.05) {
    return tone(colors.patch, light, bayer);
  }
  return tone(axis === 2 ? colors.terrace : colors.stone, light + worn * config.weather, bayer);
}

/** Still water: the walls upside down and darker, broken by slow ripples. */
function waterPixel(
  t: PixelTarget,
  well: Well,
  config: WellConfig,
  colors: WellColors,
  sun: Vec3,
  view: View,
  i: number,
  p: Vec3,
  playhead: number,
): number {
  const ix = i % t.width;
  const iy = Math.floor(i / t.width);
  const bayer = bayerAt(ix, iy) - 0.5;
  const phase = playhead * TAU;
  const wave =
    Math.sin(iy * 0.55 + phase * 2 + p[0]) + 0.7 * Math.sin(iy * 0.21 - phase * 3 + p[1] * 2);
  const j = i + Math.round(wave * config.ripple);
  const face = well.mirror.face[j];
  let light = 0.62;
  if (face === Face.x || face === Face.y) {
    const q: Vec3 = [0, 0, 0];
    place(t, j, well.mirror.depth[j], q);
    q[2] = 2 * well.waterline - q[2];
    const axis = face === Face.x ? 0 : 1;
    const lit = sun[axis] > 0 && !blocked(view, well.sunMap, q) ? sun[axis] : 0;
    light = 0.16 + 0.55 * lit;
  }
  // a glint on the crests that the sun reaches
  if (wave > 1.45 && !blocked(view, well.sunMap, p)) light += 0.3;
  return tone(colors.water, light, bayer);
}

/**
 * The two poses of a walk, facing right. 1 to 3 is cloth from light to dark, `s` skin, `h` hair or a
 * turban; the pot goes on top.
 */
const POSES = [
  ['..hh..', '.hss..', '.hss..', '..s...', '.1123.', '112233', '1.12.3', 's.12.s', '.1223.', '.1223.', '112233', '112233', '.s..s.'],
  ['..hh..', '.hss..', '.hss..', '..s...', '.1123.', '.1223.', '.1223.', '.1s23.', '.1223.', '.1223.', '.12233', '.12233', '..ss..'],
];
const POT = ['..pp..', '.pppp.', '.pppp.', '..pp..'];

function drawPerson(t: PixelTarget, person: Person, colors: WellColors, dark: boolean): void {
  const { at, cloth, pot, stride, left } = person;
  const { scale, width, height, zb, pix } = t;
  const sx = Math.round(t.originX + ((at[0] - at[1]) / R2) * scale);
  const sy = Math.round(t.originY + (((at[0] + at[1]) / R2) * SIN - at[2] * COS) * scale);
  const foot = ((at[0] + at[1]) / R2) * COS + at[2] * SIN;
  const pose = POSES[stride ? 0 : 1];
  const rows = pot ? [...POT, ...pose] : pose;
  rows.forEach((row, line) => {
    const up = rows.length - 1 - line;
    [...row].forEach((mark, column) => {
      if (mark === '.') return;
      const ix = sx + (left ? 2 - column : column - 3);
      const iy = sy - up;
      if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
      const i = iy * width + ix;
      // leaning a little toward the viewer, so that nobody sinks into the step behind
      const d = foot + (up / scale) * (SIN / COS) + 0.3;
      if (d < zb[i]) return;
      zb[i] = d;
      // the light comes from the left whichever way they face
      const lightSide = left ? column > 3 : column < 2;
      const [shades, level] =
        mark === 's'
          ? [colors.skin, 3]
          : mark === 'h'
            ? cloth === 0
              ? [colors.cloth[1], 5]
              : [colors.skin, 0]
            : mark === 'p'
              ? [colors.brass, lightSide ? 6 : 4]
              : [colors.cloth[cloth], left ? 2 + Number(mark) : 6 - Number(mark)];
      pix[i] = shades[clamp(level - (dark ? 2 : 0), 0, shades.length - 1)];
    });
  });
}

function tone(shades: Shades, light: number, bayer: number): number {
  const top = shades.length - 1;
  return shades[clamp(Math.floor(light * (top + 0.4) + 0.2 + bayer * 0.7), 0, top)];
}

const smooth = (a: number, b: number, x: number): number => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/* ---------- colour ---------- */

const WATER_HUE = 220;

const turn = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180;

/**
 * Casts a cusphanger palette the way the octopus does: the hue furthest from the ground's leads, as
 * the stone, and the others take the water, the earth and the clothes.
 */
export function wellColors(palette: CuspPalette, space: 'display-p3' | 'srgb'): WellColors {
  const bg = palette.bg.color;
  const away = (h: number): number => Math.abs(turn(bg.h ?? 0, h));
  const mids = [...palette.tiers.mid].sort((a, b) => away(b.color.h ?? 0) - away(a.color.h ?? 0));
  const lead = mids[0].color;
  // The bluest of the rest is the water, drawn most of the way to blue: no water is red or brown.
  const wet = (c: Oklch): number => Math.abs(turn(WATER_HUE, c.h ?? 0));
  const others = mids.slice(1).map((m) => m.color);
  const water = [...others].sort((a, b) => wet(a) - wet(b))[0] ?? lead;
  const rest = others.filter((c) => c !== water);
  const pick = (idx: number): Oklch => rest[idx % rest.length] ?? lead;
  const at = (color: Oklch, l: number, c: number): Oklch => ({ ...color, l, c });
  const off = turn(WATER_HUE, water.h ?? 0);
  const pool: Oklch = { ...at(water, 0.55, 0.12), h: WATER_HUE + clamp(off, -45, 45) };
  const floor = bg.l < 0.5 ? { ...bg, l: bg.l + 0.13, c: bg.c * 1.3 } : bg;
  return {
    ground: Array.from({ length: 6 }, (_, idx) => {
      const k = 1 - idx / 5;
      return pack(
        {
          ...floor,
          l: floor.l * (1 - k * 0.52),
          c: floor.c + k * 0.05,
          h: (floor.h ?? 0) + turn(floor.h ?? 0, 290) * k * 0.3,
        },
        space,
      );
    }),
    stone: shadesOf(at(lead, 0.68, Math.max(lead.c, 0.13)), space),
    terrace: shadesOf(at(lead, 0.8, 0.09), space),
    patch: shadesOf(at(pick(0), 0.66, 0.12), space),
    earth: shadesOf(at(pick(0), 0.46, 0.09), space),
    water: shadesOf(pool, space),
    cloth: [pick(1), pick(0), water].map((c, k) => shadesOf(at(c, 0.7 + k * 0.08, 0.18), space)),
    skin: shadesOf({ mode: 'oklch', l: 0.52, c: 0.09, h: 55 }, space),
    brass: shadesOf({ mode: 'oklch', l: 0.72, c: 0.13, h: 80 }, space),
  };
}
