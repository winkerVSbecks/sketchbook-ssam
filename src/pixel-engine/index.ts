/**
 * Pixel engine — a depth-buffered, dithered software rasteriser for pixel-art primitives.
 *
 * Ported from pixel-plays `src/engine.js` by Varun Vachhar
 * (https://github.com/winkerVSbecks/pixel-plays), MIT licence.
 *
 * Differences from the source:
 * - width, height, pixel scale, camera origin and shadow direction are per-target options rather than
 *   fixed 360×280×10 constants;
 * - all state lives on a `PixelTarget` passed to every draw call, not in module-level live bindings;
 * - nothing touches `window`/`document` at import time, and a target can be created without a canvas
 *   (Node tests, offscreen work);
 * - the cricket-game parts (grass, leaves, trees, figures, arrow, halo dots, `fit`) are left out.
 *
 * The camera is a fixed orthographic isometric view: world x/y lie on the ground plane, z points up.
 * Depth `d` grows toward the viewer, so a larger value wins the depth test.
 */

/** An sRGB colour as 0–255 channels. Ramps are cached per array instance, so reuse colour constants. */
export type Color = readonly [number, number, number];

/** A world-space point `[x, y, z]`. */
export type Vec3 = readonly [number, number, number];

/** A five-step hue-shifted ramp of packed pixels, darkest first. */
export type Ramp = readonly [number, number, number, number, number];

/**
 * How `sphere` shades:
 * - `dither` (default): five-step ramp with Bayer dither
 * - `rough`: as dither, plus per-pixel grain
 * - `gloss`: as dither, with a white specular highlight
 * - `solid`: flat bands, no dither, darkest step skipped
 */
export type ShadeMode = 'dither' | 'rough' | 'gloss' | 'solid';

/** Screen-space projection of a world point. `d` is depth toward the viewer. */
export type Projected = { sx: number; sy: number; d: number };

/** A ground-plane point recovered from screen space. */
export type GroundPoint = { x: number; y: number };

export type PixelTargetOptions = {
  /** Buffer width in pixels. Default 360. */
  width?: number;
  /** Buffer height in pixels. Default 280. */
  height?: number;
  /** Pixels per world unit. Default 10. */
  scale?: number;
  /** Screen x of the world origin. Default `width / 2`. */
  originX?: number;
  /** Screen y of the world origin. Default `height / 2 + 17`. */
  originY?: number;
  /** Ground offset per unit of height for cast shadows. Default 0.9. */
  shadowX?: number;
  /** Ground offset per unit of height for cast shadows. Default -0.6. */
  shadowY?: number;
  /** Optional canvas to present into; it is resized to `width × height`. */
  canvas?: HTMLCanvasElement;
};

/**
 * A render target: its own buffers and camera. Pixels are packed `0xAABBGGRR`, which is the byte order
 * of `ImageData` on little-endian machines.
 */
export type PixelTarget = {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  readonly shadowX: number;
  readonly shadowY: number;
  /** Expected depth step between vertically adjacent ground pixels, used by `shadeEdges`. */
  readonly gradientY: number;
  readonly canvas: HTMLCanvasElement | null;
  readonly ctx: CanvasRenderingContext2D | null;
  readonly image: ImageData | null;
  /** Colour buffer. */
  readonly pix: Uint32Array;
  /** Depth buffer. */
  readonly zb: Float32Array;
  /** 1 where the pixel belongs to the ground (receives shadows, never edge-shaded). */
  readonly ground: Uint8Array;
  /** Depth of the ground at each pixel; a pixel whose depth equals it is showing ground. */
  readonly groundZ: Float32Array;
  /** Pending shadow strength per pixel (0 none, 1 soft, 2 contact), consumed by `applyShadows`. */
  readonly shadowMask: Uint8Array;
  /** When set, `sphere` appends `ix, iy, depth, colour` quads here instead of drawing. */
  capture: number[] | null;
};

/** Depth of an empty pixel. Anything drawn is nearer. */
export const FAR = -1e9;

export const SIN = 0.5;
export const COS = Math.sqrt(3) / 2;
export const R2 = Math.SQRT2;

/** 4×4 Bayer matrix as thresholds in (0, 1). */
export const BAYER: readonly number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (v) => (v + 0.5) / 16,
);

/** Shadows drift toward this violet. */
export const COOL: Color = [46, 38, 84];
/** Lights drift toward this warm yellow. */
export const WARM: Color = [255, 232, 180];

/** Depth jump that counts as an edge in `shadeEdges`. */
export const EDGE = 0.28;

export function createTarget(options: PixelTargetOptions = {}): PixelTarget {
  const width = options.width ?? 360;
  const height = options.height ?? 280;
  const scale = options.scale ?? 10;
  const canvas = options.canvas ?? null;
  const n = width * height;

  let ctx: CanvasRenderingContext2D | null = null;
  let image: ImageData | null = null;
  let pix: Uint32Array;
  if (canvas) {
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext('2d');
  }
  if (ctx) {
    image = ctx.createImageData(width, height);
    pix = new Uint32Array(image.data.buffer);
  } else {
    pix = new Uint32Array(n);
  }

  const target: PixelTarget = {
    width,
    height,
    scale,
    originX: options.originX ?? width / 2,
    originY: options.originY ?? height / 2 + 17,
    shadowX: options.shadowX ?? 0.9,
    shadowY: options.shadowY ?? -0.6,
    gradientY: COS / (scale * SIN),
    canvas,
    ctx,
    image,
    pix,
    zb: new Float32Array(n),
    ground: new Uint8Array(n),
    groundZ: new Float32Array(n),
    shadowMask: new Uint8Array(n),
    capture: null,
  };
  clear(target);
  return target;
}

/**
 * Resets the target for a new frame: fills colour with `background`, empties depth and ground, and
 * drops pending shadows. Empty pixels count as ground (`groundZ === zb`), so objects get a dark
 * silhouette against the background in `shadeEdges`.
 */
export function clear(t: PixelTarget, background = rgb(0, 0, 0)): void {
  t.pix.fill(background);
  t.zb.fill(FAR);
  t.groundZ.fill(FAR);
  t.ground.fill(0);
  t.shadowMask.fill(0);
}

/** Marks everything drawn so far as ground: it receives shadows and is left alone by `shadeEdges`. */
export function bakeGround(t: PixelTarget): void {
  for (let i = 0; i < t.zb.length; i++) {
    if (t.zb[i] <= FAR) continue;
    t.ground[i] = 1;
    t.groundZ[i] = t.zb[i];
  }
}

/** Writes the colour buffer to the target's canvas, if it has one. */
export function present(t: PixelTarget): void {
  if (t.ctx && t.image) t.ctx.putImageData(t.image, 0, 0);
}

/* ---------- colour ---------- */

/** Packs 0–255 channels into an opaque pixel. */
export const rgb = (r: number, g: number, b: number): number =>
  ((255 << 24) |
    (Math.min(255, b | 0) << 16) |
    (Math.min(255, g | 0) << 8) |
    Math.min(255, r | 0)) >>>
  0;

/** Unpacks a pixel into 0–255 channels. */
export const channels = (p: number): Color => [p & 255, (p >> 8) & 255, (p >> 16) & 255];

/** Parses `#rgb` or `#rrggbb` into a `Color`. */
export function hexColor(hex: string): Color {
  let h = hex.replace(/^#/, '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = Number.parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const ramps = new WeakMap<Color, Ramp>();

/** Hue-shifted five-step ramp: shadows drift to violet, lights drift to warm yellow. Cached per colour. */
export function rampOf(c: Color): Ramp {
  const cached = ramps.get(c);
  if (cached) return cached;
  const mix = (m: number, tone: Color, k: number) =>
    rgb(lerp(c[0] * m, tone[0], k), lerp(c[1] * m, tone[1], k), lerp(c[2] * m, tone[2], k));
  const ramp: Ramp = [
    mix(0.4, COOL, 0.34),
    mix(0.62, COOL, 0.18),
    mix(0.84, COOL, 0.05),
    mix(1, WARM, 0),
    mix(1.1, WARM, 0.22),
  ];
  ramps.set(c, ramp);
  return ramp;
}

/** Bayer threshold for a pixel. */
export const bayerAt = (ix: number, iy: number): number => BAYER[(iy & 3) * 4 + (ix & 3)];

/** Multiplies pixel `i`'s channels in place. */
export function tint(t: PixelTarget, i: number, r: number, g: number, b: number): void {
  const c = t.pix[i];
  t.pix[i] = rgb((c & 255) * r, ((c >> 8) & 255) * g, ((c >> 16) & 255) * b);
}

/* ---------- maths ---------- */

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (t: number): number => t * t * (3 - 2 * t);

/** Deterministic hash of a 2D point into [0, 1). */
export function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth value noise in [0, 1). */
export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = ease(x - ix);
  const fy = ease(y - iy);
  return lerp(
    lerp(hash(ix, iy), hash(ix + 1, iy), fx),
    lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx),
    fy,
  );
}

/* ---------- camera ---------- */

export function project(t: PixelTarget, x: number, y: number, z: number): Projected {
  const u = (x - y) / R2;
  const v = (x + y) / R2;
  return {
    sx: t.originX + u * t.scale,
    sy: t.originY + (v * SIN - z * COS) * t.scale,
    d: v * COS + z * SIN,
  };
}

/** Inverse of `project` for points on the ground plane (z = 0). */
export function unproject(t: PixelTarget, sx: number, sy: number): GroundPoint {
  const u = (sx - t.originX) / t.scale;
  const v = (sy - t.originY) / (t.scale * SIN);
  return { x: (u + v) / R2, y: (v - u) / R2 };
}

/* ---------- primitives ---------- */

/** A lit, depth-tested sphere of world radius `r`. */
export function sphere(
  t: PixelTarget,
  x: number,
  y: number,
  z: number,
  r: number,
  c: Color,
  mode: ShadeMode = 'dither',
): void {
  const { width: W, height: H, zb } = t;
  const ramp = rampOf(c);
  const p = project(t, x, y, z);
  const rp = Math.max(r * t.scale, 0.75);
  const y0 = Math.max(0, Math.floor(p.sy - rp));
  const y1 = Math.min(H - 1, Math.ceil(p.sy + rp));
  const x0 = Math.max(0, Math.floor(p.sx - rp));
  const x1 = Math.min(W - 1, Math.ceil(p.sx + rp));
  for (let iy = y0; iy <= y1; iy++) {
    for (let ix = x0; ix <= x1; ix++) {
      const dx = (ix + 0.5 - p.sx) / rp;
      const dy = (iy + 0.5 - p.sy) / rp;
      const nn = dx * dx + dy * dy;
      if (nn > 1) continue;
      const nz = Math.sqrt(1 - nn);
      const d = p.d + r * nz;
      const i = iy * W + ix;
      if (d <= zb[i]) continue;
      shadePixel(t, ix, iy, d, dx, dy, nz, ramp, mode);
    }
  }
}

/**
 * Lights and writes one surface pixel that has passed the depth test. The normal `(nx, ny, nz)` is
 * unit length in camera space: x right, y down the screen, z toward the viewer. `sphere` and
 * `cylinder` both shade through here, so equal normals give equal tones and the two meet seamlessly.
 */
function shadePixel(
  t: PixelTarget,
  ix: number,
  iy: number,
  d: number,
  nx: number,
  ny: number,
  nz: number,
  ramp: Ramp,
  mode: ShadeMode,
): void {
  // key light from the upper left, toward the viewer
  let l = clamp(-0.55 * nx - 0.6 * ny + 0.58 * nz, 0, 1);
  if (mode === 'rough') l += (hash(ix, iy) - 0.5) * 0.55;
  if (ny > 0.35) l = Math.max(l, 0.12 + ny * 0.24); // warm light bouncing off the ground
  const dithered = ramp[clamp(Math.floor(l * 4.4 + 0.2 + (bayerAt(ix, iy) - 0.5) * 0.7), 0, 4)];
  if (t.capture) {
    t.capture.push(ix, iy, d, dithered);
    return;
  }
  const i = iy * t.width + ix;
  t.zb[i] = d;
  if (mode === 'gloss' && l > 0.9) t.pix[i] = rgb(255, 250, 232);
  // flat bands with no dither read as sharp shapes against a textured ground
  else if (mode === 'solid') t.pix[i] = ramp[clamp(Math.floor(l * 4.4 + 0.2), 1, 4)];
  else t.pix[i] = dithered;
}

/**
 * A lit, depth-tested solid cylinder of world radius `r` from `a` to `b`, with flat end caps,
 * rasterised analytically in one pass: each pixel's view ray is intersected with the cylinder under
 * the orthographic camera, giving an exact surface depth and normal, then shaded exactly like
 * `sphere`. Unlike `capsule` it stamps no spheres, so its ends are flat discs; put a `sphere` of the
 * same radius on an end to round it. A zero-length cylinder draws as a sphere. Honours `capture`.
 *
 * An addition to the pixel-plays original, which has no cylinder.
 */
export function cylinder(
  t: PixelTarget,
  a: Vec3,
  b: Vec3,
  r: number,
  c: Color,
  mode: ShadeMode = 'dither',
): void {
  const { width: W, height: H, zb, scale: S } = t;
  const pa = project(t, a[0], a[1], a[2]);
  const pb = project(t, b[0], b[1], b[2]);
  // camera space in pixel units: x right, y down, z toward the viewer (depth × scale); orthonormal,
  // because project's screen and depth axes are an orthonormal basis of world space
  const az = pa.d * S;
  const ex = pb.sx - pa.sx;
  const ey = pb.sy - pa.sy;
  const ez = pb.d * S - az;
  const L = Math.hypot(ex, ey, ez);
  if (!(L > 1e-6)) {
    sphere(t, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, r, c, mode);
    return;
  }
  const ramp = rampOf(c);
  const rp = Math.max(r * S, 0.75);
  const rr = rp * rp;
  // unit axis
  const wx = ex / L;
  const wy = ey / L;
  const wz = ez / L;
  // the side is visible unless the axis points (almost) straight at the camera, where it is edge-on
  const sideA = 1 - wz * wz;
  const hasSide = sideA > 1e-9;
  const hasCaps = Math.abs(wz) > 1e-9;
  // the screen silhouette lies inside the 2D stadium of radius rp round the projected axis
  const sl2 = ex * ex + ey * ey;
  const y0 = Math.max(0, Math.floor(Math.min(pa.sy, pb.sy) - rp));
  const y1 = Math.min(H - 1, Math.ceil(Math.max(pa.sy, pb.sy) + rp));
  const x0 = Math.max(0, Math.floor(Math.min(pa.sx, pb.sx) - rp));
  const x1 = Math.min(W - 1, Math.ceil(Math.max(pa.sx, pb.sx) + rp));
  for (let iy = y0; iy <= y1; iy++) {
    const qy = iy + 0.5 - pa.sy;
    for (let ix = x0; ix <= x1; ix++) {
      const qx = ix + 0.5 - pa.sx;
      // cheap reject: distance from the pixel to the projected axis segment
      const s2 = sl2 > 0 ? clamp((qx * ex + qy * ey) / sl2, 0, 1) : 0;
      const ox = qx - s2 * ex;
      const oy = qy - s2 * ey;
      if (ox * ox + oy * oy > rr) continue;
      // the pixel's ray minus a, as a function of camera depth z: (qx, qy, qz + z)
      const qz = -az;
      const qw = qx * wx + qy * wy + qz * wz;
      let best = -Infinity;
      let nx = 0;
      let ny = 0;
      let nz = 0;
      if (hasSide) {
        // |p + z e⊥|² = rp² with p = q⊥ and e⊥ = ẑ − wz·w, so |e⊥|² = sideA and p·e⊥ = pz
        const px = qx - qw * wx;
        const py = qy - qw * wy;
        const pz = qz - qw * wz;
        const halfB = pz;
        const cc = px * px + py * py + pz * pz - rr;
        const disc = halfB * halfB - sideA * cc;
        if (disc >= 0) {
          // the nearer root
          const z = (-halfB + Math.sqrt(disc)) / sideA;
          const along = qw + z * wz;
          if (along >= 0 && along <= L) {
            best = z;
            const hx = qx - along * wx;
            const hy = qy - along * wy;
            const hz = qz + z - along * wz;
            nx = hx / rp;
            ny = hy / rp;
            nz = hz / rp;
          }
        }
      }
      if (hasCaps) {
        // the cap facing the viewer: at b when the axis leans toward the camera, else at a
        const front = wz > 0 ? L : 0;
        const z = (front - qw) / wz;
        if (z > best) {
          const hx = qx - front * wx;
          const hy = qy - front * wy;
          const hz = qz + z - front * wz;
          if (hx * hx + hy * hy + hz * hz <= rr) {
            best = z;
            const sign = wz > 0 ? 1 : -1;
            nx = sign * wx;
            ny = sign * wy;
            nz = sign * wz;
          }
        }
      }
      if (best === -Infinity) continue;
      const d = best / S;
      const i = iy * W + ix;
      if (d <= zb[i]) continue;
      shadePixel(t, ix, iy, d, nx, ny, nz, ramp, mode);
    }
  }
}

/**
 * A tapered tube from `a` (radius `r0`) to `b` (radius `r1`), stamped as overlapping spheres.
 * `colorOf(z)` picks the colour per stamp, so a tube can band by height.
 */
export function capsule(
  t: PixelTarget,
  a: Vec3,
  b: Vec3,
  r0: number,
  r1: number,
  colorOf: Color | ((z: number) => Color),
  mode: ShadeMode = 'dither',
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(1, Math.ceil(len / (Math.min(r0, r1) * 0.45)));
  for (let k = 0; k <= n; k++) {
    const s = k / n;
    const z = lerp(a[2], b[2], s);
    const c = typeof colorOf === 'function' ? colorOf(z) : colorOf;
    sphere(t, lerp(a[0], b[0], s), lerp(a[1], b[1], s), z, lerp(r0, r1, s), c, mode);
  }
}

/**
 * An axis-aligned box with grained top and the two visible sides (+y, +x), splatted from world-space
 * samples. `seed` offsets the grain.
 */
export function box(
  t: PixelTarget,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  c: Color,
  seed = 0,
): void {
  const { width: W, height: H, zb, pix } = t;
  const ramp = rampOf(c);
  const paint = (x: number, y: number, z: number, base: number, grain: number) => {
    const p = project(t, x, y, z);
    const ix = p.sx | 0;
    const iy = p.sy | 0;
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const i = iy * W + ix;
    if (p.d <= zb[i]) return;
    zb[i] = p.d;
    pix[i] =
      ramp[clamp(Math.floor(base + (grain - 0.5) * 1.3 + (bayerAt(ix, iy) - 0.5) * 0.5), 0, 4)];
  };
  // sample density is tied to scale so a larger pixel scale leaves no holes
  const step = 0.45 / t.scale;
  const longX = x1 - x0 >= y1 - y0;
  for (let a = x0; a <= x1; a += step) {
    for (let b = y0; b <= y1; b += step) {
      paint(a, b, z1, 3.4, longX ? noise(a * 0.8 + seed, b * 9) : noise(a * 9, b * 0.8 + seed));
    }
  }
  for (let a = x0; a <= x1; a += step) {
    for (let b = z0; b <= z1; b += step) paint(a, y1, b, 2.3, noise(a * 0.8 + seed, b * 9));
  }
  for (let a = y0; a <= y1; a += step) {
    for (let b = z0; b <= z1; b += step) paint(x1, a, b, 1.2, noise(a * 0.8 + seed, b * 9));
  }
}

/** A single depth-tested pixel at a world point. */
export function plot(t: PixelTarget, x: number, y: number, z: number, color: number): void {
  const p = project(t, x, y, z);
  const ix = p.sx | 0;
  const iy = p.sy | 0;
  if (ix < 0 || iy < 0 || ix >= t.width || iy >= t.height) return;
  const i = iy * t.width + ix;
  if (p.d <= t.zb[i]) return;
  t.zb[i] = p.d;
  t.pix[i] = color;
}

/* ---------- shadows and edges ---------- */

/**
 * Queues an elliptical ground shadow for a sphere at (x, y, z) of radius `r`, offset along the target's
 * shadow direction by its height. `strength` 1 is soft, 2 is a contact shadow; `dither` frays the rim.
 */
export function castShadow(
  t: PixelTarget,
  x: number,
  y: number,
  z: number,
  r: number,
  strength = 1,
  dither = 0.4,
): void {
  const { width: W, height: H, shadowMask } = t;
  const p = project(t, x + t.shadowX * z, y + t.shadowY * z, 0);
  const rx = r * t.scale * 1.05;
  const ry = rx * SIN + 1;
  const y0 = Math.max(0, Math.floor(p.sy - ry));
  const y1 = Math.min(H - 1, Math.ceil(p.sy + ry));
  const x0 = Math.max(0, Math.floor(p.sx - rx));
  const x1 = Math.min(W - 1, Math.ceil(p.sx + rx));
  for (let iy = y0; iy <= y1; iy++) {
    for (let ix = x0; ix <= x1; ix++) {
      const dx = (ix + 0.5 - p.sx) / rx;
      const dy = (iy + 0.5 - p.sy) / ry;
      if (dx * dx + dy * dy + (bayerAt(ix, iy) - 0.5) * dither > 1) continue;
      const i = iy * W + ix;
      if (shadowMask[i] < strength) shadowMask[i] = strength;
    }
  }
}

/**
 * Darkens queued shadows on visible ground (pixels marked `ground` whose depth still equals `refZ`)
 * and clears the queue.
 */
export function applyShadows(t: PixelTarget, refZ: Float32Array = t.groundZ): void {
  const { pix, shadowMask, ground, zb } = t;
  for (let i = 0; i < pix.length; i++) {
    const s = shadowMask[i];
    if (!s) continue;
    shadowMask[i] = 0;
    if (!ground[i] || zb[i] !== refZ[i]) continue;
    if (s === 1) tint(t, i, 0.54, 0.52, 0.72);
    else tint(t, i, 0.36, 0.34, 0.56);
  }
}

/**
 * Pixel-art edges from the depth buffer. Ground is never touched, so nothing halos around an object:
 * an object darkens its own silhouette against the ground, and gets a warm rim only over another object.
 */
export function shadeEdges(t: PixelTarget): void {
  const { width: W, height: H, zb, groundZ, pix, gradientY } = t;
  for (let iy = 1; iy < H - 1; iy++) {
    for (let ix = 1; ix < W - 1; ix++) {
      const i = iy * W + ix;
      const d = zb[i];
      if (d < -1e8 || d === groundZ[i]) continue;
      const a = i - W;
      const b = i + W;
      const c = i - 1;
      const e = i + 1;
      if (
        zb[a] === groundZ[a] ||
        zb[b] === groundZ[b] ||
        zb[c] === groundZ[c] ||
        zb[e] === groundZ[e]
      ) {
        tint(t, i, 0.68, 0.66, 0.76);
      } else if (d - zb[a] - gradientY > EDGE || d - zb[c] > EDGE) {
        const p = pix[i];
        pix[i] = rgb(
          lerp(p & 255, WARM[0], 0.3),
          lerp((p >> 8) & 255, WARM[1], 0.3),
          lerp((p >> 16) & 255, WARM[2], 0.22),
        );
      } else if (zb[e] - d > EDGE || zb[b] - gradientY - d > EDGE) {
        tint(t, i, 0.74, 0.72, 0.82);
      }
    }
  }
}
