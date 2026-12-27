/**
 * The isometric octopus behind `octopus-pixel.ts`: pose, rasteriser and shading, with no DOM or pane
 * so it also runs in Node (see `scripts/octopus-pixel-smoke.ts`).
 *
 * Space is `[u, v, z]`: u runs right across the screen, v along the ground toward the viewer, z up.
 * That is the pixel engine's isometric camera with its ground axes turned 45° to face the screen, so
 * depths and edges agree with the engine's.
 *
 * The body is a list of overlapping balls. They are drawn into a depth buffer that remembers which
 * ball won each pixel, and every pixel is then shaded once. That is what makes per-pixel skin, light
 * and shadow affordable: markings are looked up in the winning ball's own frame (distance along the
 * arm, angle round it), so they travel with the arm and never swim.
 */
import { converter } from 'culori';
import type { Oklch } from 'culori';
import { bayerAt, clamp, clear, COS, lerp, noise, rgb, shadeEdges, SIN } from '../../pixel-engine';
import type { PixelTarget } from '../../pixel-engine';
import type { CuspPalette } from '../../colors/cusphanger';

export type Vec = [number, number, number];

export interface OctopusConfig {
  armLength: number;
  curl: number;
  curlTightness: number;
  lift: number;
  rootWidth: number;
  tipWidth: number;
  wobble: number;
  mantleHeight: number;
  mantleWidth: number;
  slump: number;
  bob: number;
  eyeSize: number;
  cupSize: number;
  cupSpacing: number;
  cupRowGap: number;
  cupStart: number;
  cupEnd: number;
  mottle: number;
  shadow: number;
}

/** What stays fixed about one arm over the loop; lengths and curl are multipliers on the config. */
export interface Arm {
  /** Direction it leaves the body, in radians: 0 is screen right, π/2 toward the viewer. */
  angle: number;
  length: number;
  curl: number;
  phase: number;
  /** Whole number of wobble cycles per loop. */
  cycles: number;
  bend: number;
}

export interface Octopus {
  arms: Arm[];
  /** Sideways lean of the mantle, -1 … 1. */
  lean: number;
  /** Offset into the noise field, so each seed gets its own markings. */
  skin: number;
}

/** Packed pixels, dark to light. */
export type Shades = number[];

export interface OctopusColors {
  ground: Shades;
  skin: Shades;
  spots: Shades;
  freckles: Shades;
  belly: Shades;
  cup: Shades;
  eye: Shades;
  pupil: number;
  glint: number;
}

type Part = 'arm' | 'mantle' | 'socket' | 'eye';

/** One ball of the body, with the frame its skin is painted in. */
interface Ball {
  part: Part;
  at: Vec;
  r: number;
  /** Along the limb. */
  tangent: Vec;
  /** Toward the underside. */
  belly: Vec;
  side: Vec;
  /** Distance along the limb in world units, offset per limb. */
  s: number;
}

interface Cup {
  at: Vec;
  /** The way the cup opens. */
  facing: Vec;
  r: number;
}

/** Per-frame working buffers, reused between frames. */
export interface Scratch {
  owner: Int32Array;
  /** 0 none, 1 rim, 2 hollow. */
  cup: Uint8Array;
  cupLight: Float32Array;
  lightMap: Float32Array;
}

const TAU = Math.PI * 2;
const STEPS = 240;
/** Toward the viewer. */
const VIEW: Vec = [0, COS, SIN];
/** Toward the light: the engine's key light (upper left, toward the viewer) in world space. */
const LIGHT: Vec = normalize([
  -0.55,
  -0.6 * SIN + 0.58 * COS,
  0.6 * COS + 0.58 * SIN,
]);
const LIGHT_U: Vec = normalize(cross(LIGHT, [0, 0, 1]));
const LIGHT_V: Vec = cross(LIGHT_U, LIGHT);
/** The light map covers ±LIGHT_SPAN world units in LIGHT_RES² cells. */
const LIGHT_SPAN = 14;
const LIGHT_RES = 640;
const EMPTY = -1e9;

/* ---------- animal ---------- */

export function createOctopus(range: (min: number, max: number) => number, count = 8): Octopus {
  const arms = Array.from({ length: count }, (_, idx): Arm => {
    const spread = TAU / count;
    return {
      // half a step off the axes, so no arm hides straight behind the mantle
      angle: (idx + 0.5) * spread + range(-0.13, 0.13),
      length: range(0.88, 1.12),
      curl: range(0.85, 1.2),
      phase: range(0, TAU),
      cycles: range(0, 1) < 0.65 ? 1 : 2,
      bend: range(-0.5, 0.5),
    };
  });
  return { arms, lean: range(-1, 1), skin: range(0, 100) };
}

/**
 * Walks an arm out from the body. It heads outward along the ground, swaying about the vertical, and
 * then rolls up by `curl` turns, eased by u^curlTightness as in the flat octopus. The roll axis leans
 * from vertical toward the viewer, most for arms that leave sideways, so those spirals stand up and
 * face the screen while the front and back ones lie lower.
 */
function armBalls(arm: Arm, idx: number, config: OctopusConfig, playhead: number): Ball[] {
  const length = config.armLength * arm.length;
  const ds = length / STEPS;
  const out: Vec = [Math.cos(arm.angle), Math.sin(arm.angle), 0];
  const sideways = Math.abs(out[0]);
  const lean = config.lift * lerp(0.45, 1, sideways) * (Math.PI / 3);
  const axis: Vec = [0, Math.sin(lean), Math.cos(lean)];
  // front and side arms roll outward and up; back arms the other way, to clear the mantle
  const dir = (out[0] >= 0 ? -1 : 1) * (out[1] < -0.6 ? -1 : 1);
  const turns = config.curl * arm.curl * TAU * dir;
  const sway = (u: number): number => {
    const t = playhead * TAU * arm.cycles + arm.phase;
    const wave = Math.sin(u * 5 - t) + 0.6 * Math.sin(u * 9 - playhead * TAU + arm.phase * 2);
    return u * (config.wobble * wave + arm.bend);
  };

  const balls: Ball[] = [];
  let at: Vec = [out[0] * 0.9, out[1] * 0.9, config.rootWidth * 0.62];
  let tangent = out;
  let sinceLast = Infinity;
  for (let step = 0; step <= STEPS; step++) {
    const u = step / STEPS;
    if (step > 0) {
      const before = (step - 1) / STEPS;
      const roll = Math.pow(u, config.curlTightness) - Math.pow(before, config.curlTightness);
      tangent = rotate(tangent, [0, 0, 1], sway(u) - sway(before));
      tangent = normalize(rotate(tangent, axis, turns * roll));
      at = add(at, tangent, ds);
    }
    const r = lerp(config.rootWidth, config.tipWidth, Math.pow(u, 0.85)) / 2;
    at[2] = Math.max(at[2], r * 0.92);
    sinceLast += ds;
    if (sinceLast < r * 0.12) continue;
    sinceLast = 0;

    // The underside faces the ground at the root and turns to the inside of the curl, and toward the
    // viewer, as the arm rolls up.
    const inside = cross(axis, tangent);
    const rolled = smoothstep(0.3, 0.7, u);
    const wanted: Vec = [0, 1, 2].map((k) => {
      const flat = (k === 2 ? -1 : 0) + VIEW[k] * 0.45;
      return lerp(flat, inside[k] * dir * 0.7 + VIEW[k] * 0.8, rolled);
    }) as Vec;
    const belly = normalize(add(wanted, tangent, -dot(wanted, tangent)));
    balls.push({
      part: 'arm',
      at: [...at],
      r,
      tangent,
      belly,
      side: cross(tangent, belly),
      s: u * length + idx * 31,
    });
  }
  return balls;
}

/** Head, mantle and eyes. The mantle bobs and breathes, more toward its crown; the head stays put. */
function bodyBalls(octopus: Octopus, config: OctopusConfig, playhead: number): Ball[] {
  const balls: Ball[] = [];
  const t = playhead * TAU;
  const count = 160;
  const lean = octopus.lean * 0.22 + 0.05 * Math.sin(t);
  const up = normalize([lean, -config.slump, 1]);
  const front = normalize(add([0, 1, 0], up, -up[1]));
  const side = cross(up, front);
  const height = config.mantleHeight * (1 + config.bob * Math.sin(t));

  for (let idx = 0; idx <= count; idx++) {
    const w = idx / count;
    const breath = 1 + config.bob * 0.6 * Math.sin(t + Math.PI) * smoothstep(0.25, 0.6, w);
    balls.push({
      part: 'mantle',
      at: [
        up[0] * w * height + octopus.lean * 0.5 * w * w,
        up[1] * w * height - config.slump * w * w,
        0.95 + up[2] * w * height,
      ],
      r: config.mantleWidth * mantleProfile(w) * breath,
      tangent: up,
      belly: [-front[0], -front[1], -front[2]],
      side,
      s: w * height + 400,
    });
  }

  const head = balls[Math.round(count * 0.2)];
  if (config.eyeSize <= 0) return balls;
  [-1, 1].forEach((dir) => {
    const r = config.eyeSize;
    const at: Vec = [
      head.at[0] + dir * head.r * 0.74,
      head.at[1] + head.r * 0.62,
      head.at[2] + r * 0.35,
    ];
    balls.push({ ...head, part: 'socket', at, r: r * 1.28 });
    balls.push({ ...head, part: 'eye', at: add(at, VIEW, r * 0.62), r });
  });
  return balls;
}

/** Mantle radius from head (0) to crown (1), as a fraction of its width. */
function mantleProfile(w: number): number {
  const stops = [0.8, 0.74, 0.68, 0.72, 0.86, 0.98, 1, 0.94, 0.8, 0.58];
  const x = clamp(w, 0, 1) * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(x));
  const f = x - idx;
  // Catmull-Rom: any kink in the slope shows up as a crease ring in the shading
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => stops[clamp(idx + k, 0, stops.length - 1)]);
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

/** Two staggered rows either side of the underside's midline, spaced by the arm's local width. */
function armCups(balls: Ball[], config: OctopusConfig): Cup[] {
  const cups: Cup[] = [];
  if (config.cupSize <= 0) return cups;
  const first = Math.floor(config.cupStart * (balls.length - 1));
  const last = Math.floor(config.cupEnd * (balls.length - 1));
  let next = balls[first].s;
  let row = 0;
  for (let idx = first; idx <= last; idx++) {
    const ball = balls[idx];
    if (ball.s < next) continue;
    const angle = (row % 2 ? 1 : -1) * config.cupRowGap;
    const facing = rotate(ball.belly, ball.tangent, angle);
    const r = ball.r * config.cupSize;
    cups.push({ at: add(ball.at, facing, ball.r * 1.03), facing, r });
    next = ball.s + r * config.cupSpacing;
    row++;
  }
  return cups;
}

/* ---------- frame ---------- */

export function createScratch(target: PixelTarget): Scratch {
  const n = target.width * target.height;
  return {
    owner: new Int32Array(n),
    cup: new Uint8Array(n),
    cupLight: new Float32Array(n),
    lightMap: new Float32Array(LIGHT_RES * LIGHT_RES),
  };
}

/** Draws one frame into the target's colour buffer. `playhead` 0 and 1 give the same picture. */
export function drawOctopus(
  target: PixelTarget,
  scratch: Scratch,
  octopus: Octopus,
  config: OctopusConfig,
  colors: OctopusColors,
  playhead: number,
): void {
  const arms = octopus.arms.map((arm, idx) => armBalls(arm, idx, config, playhead));
  const balls = [...arms.flat(), ...bodyBalls(octopus, config, playhead)];

  clear(target);
  scratch.owner.fill(-1);
  scratch.cup.fill(0);
  scratch.lightMap.fill(EMPTY);
  layGround(target);
  balls.forEach((ball, idx) => {
    drawBall(target, scratch, ball, idx);
    lightBall(scratch.lightMap, ball);
  });
  arms.forEach((arm) => armCups(arm, config).forEach((cup) => drawCup(target, scratch, cup)));

  const gaze = Math.sin(playhead * TAU) * 0.22;
  shade(target, scratch, balls, octopus.skin, config, colors, gaze);
  shadeEdges(target);
}

/** The seabed: a flat plane at z = 0, marked as ground so the engine's edges leave it alone. */
function layGround(target: PixelTarget): void {
  const { width, height, scale, originY, zb, groundZ, ground } = target;
  ground.fill(1);
  for (let iy = 0; iy < height; iy++) {
    const d = ((iy + 0.5 - originY) / (scale * SIN)) * COS;
    zb.fill(d, iy * width, (iy + 1) * width);
  }
  groundZ.set(zb);
}

const screenX = (t: PixelTarget, p: Vec): number => t.originX + p[0] * t.scale;
const screenY = (t: PixelTarget, p: Vec): number => t.originY + (p[1] * SIN - p[2] * COS) * t.scale;

function drawBall(target: PixelTarget, scratch: Scratch, ball: Ball, idx: number): void {
  const { width, height, scale, zb } = target;
  const sx = screenX(target, ball.at);
  const sy = screenY(target, ball.at);
  const depth = dot(ball.at, VIEW);
  const rp = Math.max(ball.r * scale, 0.75);
  const y1 = Math.min(height - 1, Math.ceil(sy + rp));
  const x1 = Math.min(width - 1, Math.ceil(sx + rp));
  for (let iy = Math.max(0, Math.floor(sy - rp)); iy <= y1; iy++) {
    const dy = (iy + 0.5 - sy) / rp;
    for (let ix = Math.max(0, Math.floor(sx - rp)); ix <= x1; ix++) {
      const dx = (ix + 0.5 - sx) / rp;
      const nn = dx * dx + dy * dy;
      if (nn > 1) continue;
      const d = depth + ball.r * Math.sqrt(1 - nn);
      const i = iy * width + ix;
      if (d <= zb[i]) continue;
      zb[i] = d;
      scratch.owner[i] = idx;
    }
  }
}

/** Records how far toward the light each ball reaches, for `shadowed`. */
function lightBall(map: Float32Array, ball: Ball): void {
  const k = LIGHT_RES / (LIGHT_SPAN * 2);
  const cx = (dot(ball.at, LIGHT_U) + LIGHT_SPAN) * k;
  const cy = (dot(ball.at, LIGHT_V) + LIGHT_SPAN) * k;
  const depth = dot(ball.at, LIGHT);
  const rp = ball.r * k;
  const y1 = Math.min(LIGHT_RES - 1, Math.ceil(cy + rp));
  const x1 = Math.min(LIGHT_RES - 1, Math.ceil(cx + rp));
  for (let iy = Math.max(0, Math.floor(cy - rp)); iy <= y1; iy++) {
    for (let ix = Math.max(0, Math.floor(cx - rp)); ix <= x1; ix++) {
      const nn = ((ix + 0.5 - cx) ** 2 + (iy + 0.5 - cy) ** 2) / (rp * rp);
      if (nn > 1) continue;
      const d = depth + ball.r * Math.sqrt(1 - nn);
      const i = iy * LIGHT_RES + ix;
      if (d > map[i]) map[i] = d;
    }
  }
}

/** Whether something stands between a point and the light. `jitter` frays the shadow's rim. */
function shadowed(map: Float32Array, p: Vec, jitter: number): boolean {
  const k = LIGHT_RES / (LIGHT_SPAN * 2);
  const ix = Math.floor((dot(p, LIGHT_U) + LIGHT_SPAN) * k + jitter * 5);
  const iy = Math.floor((dot(p, LIGHT_V) + LIGHT_SPAN) * k + jitter * 5);
  if (ix < 0 || iy < 0 || ix >= LIGHT_RES || iy >= LIGHT_RES) return false;
  return map[iy * LIGHT_RES + ix] - dot(p, LIGHT) > 0.16;
}

/** A flat disc on the skin, foreshortened by the way it faces: a raised rim round a hollow. */
function drawCup(target: PixelTarget, scratch: Scratch, cup: Cup): void {
  const { width, height, scale, zb } = target;
  const mx = cup.facing[0];
  const my = cup.facing[1] * SIN - cup.facing[2] * COS;
  const mz = dot(cup.facing, VIEW);
  const rp = cup.r * scale;
  if (mz < 0.12 || rp < 0.8) return;
  const sx = screenX(target, cup.at);
  const sy = screenY(target, cup.at);
  const depth = dot(cup.at, VIEW);
  const y1 = Math.min(height - 1, Math.ceil(sy + rp));
  const x1 = Math.min(width - 1, Math.ceil(sx + rp));
  for (let iy = Math.max(0, Math.floor(sy - rp)); iy <= y1; iy++) {
    for (let ix = Math.max(0, Math.floor(sx - rp)); ix <= x1; ix++) {
      const qx = (ix + 0.5 - sx) / rp;
      const qy = (iy + 0.5 - sy) / rp;
      const qz = -(mx * qx + my * qy) / mz;
      const rho = Math.sqrt(qx * qx + qy * qy + qz * qz);
      if (rho > 1) continue;
      const d = depth + qz * cup.r;
      const i = iy * width + ix;
      if (d <= zb[i]) continue;
      zb[i] = d;
      const hollow = rho < 0.55 && rp > 1.6;
      // the rim leans outward, the hollow inward, so the light catches opposite lips
      const bulge = hollow ? -0.9 : 0.7;
      scratch.cup[i] = hollow ? 2 : 1;
      scratch.cupLight[i] = keyLight(mx + qx * bulge, my + qy * bulge, mz + qz * bulge);
    }
  }
}

/** The engine's key light on a camera-space normal, with its bounce off the ground. */
function keyLight(nx: number, ny: number, nz: number): number {
  const light = clamp(-0.55 * nx - 0.6 * ny + 0.58 * nz, 0, 1);
  return ny > 0.35 ? Math.max(light, 0.12 + ny * 0.24) : light;
}

/** Neighbours sampled for contact shade, in world units. */
const NEAR: [number, number][] = Array.from({ length: 10 }, (_, idx) => {
  const angle = idx * 2.399963;
  const r = 0.14 + (idx / 9) * 0.5;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
});

function shade(
  target: PixelTarget,
  scratch: Scratch,
  balls: Ball[],
  skin: number,
  config: OctopusConfig,
  colors: OctopusColors,
  gaze: number,
): void {
  const { width, height, scale, originX, originY, zb, pix } = target;
  const near = NEAR.map(([x, y]) => [Math.round(x * scale), Math.round(y * scale)]);
  const p: Vec = [0, 0, 0];

  for (let iy = 0; iy < height; iy++) {
    for (let ix = 0; ix < width; ix++) {
      const i = iy * width + ix;
      const d = zb[i];
      const cx = (ix + 0.5 - originX) / scale;
      const cy = (iy + 0.5 - originY) / scale;
      p[0] = cx;
      p[1] = cy * SIN + d * COS;
      p[2] = -cy * COS + d * SIN;
      const ball = balls[scratch.owner[i]] as Ball | undefined;
      const bayer = bayerAt(ix, iy) - 0.5;

      // camera-space normal; the ground's is straight up
      let nx = 0;
      let ny = -COS;
      let nz = SIN;
      if (ball) {
        nx = (p[0] - ball.at[0]) / ball.r;
        ny = ((p[1] - ball.at[1]) * SIN - (p[2] - ball.at[2]) * COS) / ball.r;
        nz = ((p[1] - ball.at[1]) * COS + (p[2] - ball.at[2]) * SIN) / ball.r;
      }

      let contact = 0;
      for (const [ox, oy] of near) {
        const jx = ix + ox;
        const jy = iy + oy;
        if (jx < 0 || jy < 0 || jx >= width || jy >= height) continue;
        const qx = ox / scale;
        const qy = oy / scale;
        const qz = zb[jy * width + jx] - d;
        const above = qx * nx + qy * ny + qz * nz;
        if (above > 0.06 && qx * qx + qy * qy + qz * qz < 1.6) contact++;
      }
      // one or two stray hits are a distant limb, not a touch
      contact = Math.max(0, contact / near.length - 0.2) * 1.25;
      const dark = shadowed(scratch.lightMap, p, bayer) ? config.shadow : 0;

      if (!ball && !scratch.cup[i]) {
        const top = colors.ground.length - 1;
        const level = top - dark * 2.2 - contact * 2.6 * config.shadow + bayer * 0.7;
        pix[i] = colors.ground[clamp(Math.round(level), 0, top)];
        continue;
      }

      const light =
        (scratch.cup[i] ? scratch.cupLight[i] : keyLight(nx, ny, nz)) * (1 - dark * 0.5) -
        contact * 0.3;
      if (scratch.cup[i]) {
        const hollow = scratch.cup[i] === 2;
        pix[i] = tone(hollow ? colors.spots : colors.cup, light * (hollow ? 0.45 : 1) + 0.08, bayer);
      } else if (ball?.part === 'eye') {
        pix[i] = eyePixel(nx, ny, light, bayer, gaze, colors);
      } else if (ball) {
        pix[i] = tone(skinAt(ball, p, skin, config.mottle, colors, bayer), light, bayer);
      }
    }
  }
}

function tone(shades: Shades, light: number, bayer: number): number {
  const top = shades.length - 1;
  return shades[clamp(Math.floor(light * (top + 0.4) + 0.2 + bayer * 0.7), 0, top)];
}

/** Picks the skin at a point from its place on the limb: pale belly, dark blotches, light freckles. */
function skinAt(
  ball: Ball,
  p: Vec,
  seed: number,
  mottle: number,
  colors: OctopusColors,
  bayer: number,
): Shades {
  const n: Vec = [
    (p[0] - ball.at[0]) / ball.r,
    (p[1] - ball.at[1]) / ball.r,
    (p[2] - ball.at[2]) / ball.r,
  ];
  const under = dot(n, ball.belly);
  if (ball.part === 'arm' && under > 0.3 + bayer * 0.16) return colors.belly;
  // zero along the back; the ±π seam falls on the belly, or behind the mantle
  const angle = Math.atan2(dot(n, ball.side), -under);
  const along = ball.s + dot(n, ball.tangent) * ball.r;
  const round = angle * (ball.part === 'arm' ? 0.55 : 1.7);
  const blotch = noise(along * 2.1 + seed, round * 2.1 + 50);
  const fine = noise(along * 4.2 + seed, round * 4.2 + 90);
  if (blotch * 0.75 + fine * 0.25 > 1 - mottle + bayer * 0.05) return colors.spots;
  if (fine > 1.22 - mottle) return colors.freckles;
  return colors.skin;
}

/** A pale ball with a round iris, a slit pupil, a glint and a heavy upper lid. */
function eyePixel(
  nx: number,
  ny: number,
  light: number,
  bayer: number,
  gaze: number,
  colors: OctopusColors,
): number {
  if (ny < -0.52) return tone(colors.skin, light, bayer);
  const x = nx - gaze;
  const y = ny - 0.08;
  if ((nx + 0.28) ** 2 + (ny + 0.24) ** 2 < 0.026) return colors.glint;
  if (Math.abs(y) < 0.16 && Math.abs(x) < 0.44) return colors.pupil;
  if (x * x + y * y < 0.34) return tone(colors.freckles, light, bayer);
  return tone(colors.eye, light + 0.15, bayer);
}

/* ---------- colour ---------- */

const toP3 = converter('p3');
const toRgb = converter('rgb');

/** Packs a colour for a buffer in the given colour space. */
export function pack(color: Oklch, space: 'display-p3' | 'srgb'): number {
  const c = space === 'display-p3' ? toP3(color) : toRgb(color);
  const byte = (v: number): number => clamp(Math.round(v * 255), 0, 255);
  return rgb(byte(c.r), byte(c.g), byte(c.b));
}

/**
 * A hue-shifted ramp round a colour, like the engine's `rampOf` but longer and mixed in OKLCH: shadows
 * swing toward violet, lights toward warm yellow, each the short way round the wheel.
 */
export function shadesOf(color: Oklch, space: 'display-p3' | 'srgb', steps = 7): Shades {
  const hue = color.h ?? 0;
  return Array.from({ length: steps }, (_, idx) => {
    const x = idx / (steps - 1);
    const down = Math.max(0, 1 - x / 0.68);
    const up = Math.max(0, (x - 0.68) / 0.32);
    return pack(
      {
        mode: 'oklch',
        l: lerp(lerp(color.l, color.l * 0.36, down), Math.min(0.97, color.l + 0.17), up),
        c: color.c * (1 - down * 0.35 - up * 0.25),
        h: hue + turn(hue, 290) * down * 0.3 + turn(hue, 90) * up * 0.22,
      },
      space,
    );
  });
}

/**
 * Casts a cusphanger palette. One animal, so one hue leads the skin: the one furthest from the
 * ground's. Blotches and freckles take the others, and the belly and cups are pale tints of the lead.
 */
export function octopusColors(palette: CuspPalette, space: 'display-p3' | 'srgb'): OctopusColors {
  const bg = palette.bg.color;
  const away = (h: number): number => Math.abs(turn(bg.h ?? 0, h));
  const mids = [...palette.tiers.mid].sort((a, b) => away(b.color.h ?? 0) - away(a.color.h ?? 0));
  const pick = (idx: number): Oklch => mids[idx % mids.length].color;
  const lead = pick(0);
  const at = (color: Oklch, l: number, c: number): Oklch => ({ ...color, l, c });
  // near-black paper leaves shadows nowhere to go, so a dark seabed is lifted a little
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
    skin: shadesOf(at(lead, clamp(lead.l, 0.6, 0.7), Math.max(lead.c, 0.15)), space),
    spots: shadesOf(at(pick(1), 0.46, Math.max(pick(1).c, 0.12)), space),
    freckles: shadesOf(at(pick(2), 0.78, 0.14), space),
    belly: shadesOf(at(lead, 0.82, 0.075), space),
    cup: shadesOf(at(lead, 0.93, 0.035), space),
    eye: shadesOf(at(lead, 0.95, 0.03), space),
    pupil: pack({ mode: 'oklch', l: 0.16, c: 0.04, h: 290 }, space),
    glint: pack({ mode: 'oklch', l: 0.99, c: 0.01, h: 90 }, space),
  };
}

/** Signed shortest way from one hue to another, in degrees. */
const turn = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180;

/* ---------- maths ---------- */

function dot(a: Vec, b: Vec): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec, b: Vec): Vec {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function add(a: Vec, b: Vec, k: number): Vec {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

function normalize(a: Vec): Vec {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** Rodrigues' rotation of `v` about a unit axis. */
function rotate(v: Vec, axis: Vec, angle: number): Vec {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = cross(axis, v);
  const k = dot(axis, v) * (1 - c);
  return [0, 1, 2].map((i) => v[i] * c + x[i] * s + axis[i] * k) as Vec;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
