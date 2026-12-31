import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { interpolate, formatHex, wcagContrast } from 'culori';
import { logColors, randomPalette } from '../../colors';
import { createButton, createDrift, createShell, createToggleGroup, iconColors, icons } from '../../ui';
import type { Camera, IconPainter, Rect, SceneView } from '../../ui';

/**
 * A pattern with a secret: flow-field-nalee with the light taken out of it.
 *
 * A form is raymarched in front of a rippled backdrop, and nalee walkers follow
 * the flow over both. On the page every line has the same ink and the same
 * weight, so the form is there only in which way the lines run. The loupe reads
 * the same lines and gives back what was left out: the light, as line weight,
 * and the parts of the form, as colour.
 *
 * Toolbar: the five forms, the loupe, everything shown at once, a drifting loupe (its path loops,
 * for recording) and new colours. What the window leaves out is in `config`.
 */

const FORMS = { knot: 0, gyroid: 1, pebble: 2, rings: 3, 'twisted ring': 4 };

interface Config {
  seed: number;
  form: number;
  lattice: 'flow' | 'grid';
  pitch: number;
  weight: number;
  hint: number;
  minWeight: number;
  maxWeight: number;
  gamma: number;
  ripple: number;
  turnChance: number;
  maxSteps: number;
  paletteSeed: number;
  hatchDir: { x: number; y: number; z: number };
  spin: number;
  tilt: number;
  size: number;
  lightAngle: number;
  lightHeight: number;
  magnification: number;
  loupeSize: number;
}

const config: Config = {
  seed: 5,
  form: FORMS.rings,
  lattice: 'flow',
  // distance between neighbouring rows, and between nodes along a row
  pitch: 9,
  // width of every line on the page, as a fraction of the pitch
  weight: 0.42,
  // how much of the light the page lets through without the loupe
  hint: 0,
  // line width in full light and full shade, in the loupe
  minWeight: 0.2,
  maxWeight: 0.92,
  gamma: 1,
  // how much the backdrop swells, so its lines bend as much as the form's do
  ripple: 1.6,
  turnChance: 0.02,
  maxSteps: 400,
  // which palette, and which of its colours is the paper; `seed` leaves these alone
  paletteSeed: 4,
  hatchDir: { x: 0.35, y: 1, z: 0.25 },
  spin: 0.5,
  tilt: 0.9,
  size: 1.1,
  lightAngle: 0.7,
  lightHeight: 0.9,
  magnification: 2,
  loupeSize: 0.25,
};

/** Turns that show each form well, set when the toolbar switches to it. */
const VIEWS: Record<number, Pick<Config, 'spin' | 'tilt' | 'size'>> = {
  [FORMS.knot]: { spin: 0.35, tilt: 0.4, size: 1 },
  [FORMS.gyroid]: { spin: 0.5, tilt: 0.9, size: 1.1 },
  [FORMS.pebble]: { spin: -0.35, tilt: 0.25, size: 1 },
  [FORMS.rings]: { spin: 0.5, tilt: 0.9, size: 1.1 },
  [FORMS['twisted ring']]: { spin: 0.4, tilt: 0.6, size: 0.95 },
};

const VERT = /* glsl */ `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;

uniform vec2 uResolution;
uniform vec3 uHatchDir;
uniform vec3 uLightDir;
uniform vec2 uTurn;
uniform float uSize;
uniform float uRipple;
uniform int uForm;

out vec4 outColor;

const float FOCAL = 3.2;
const vec3 RO = vec3(0.0, 0.0, 6.4);
const float FAR = 9.0;
const float PI = 3.14159265;

// world point → pixel coords (GL convention, y up)
vec2 world2scr2D(vec3 p) {
  vec2 uv = FOCAL * p.xy / (RO.z - p.z);
  return 0.5 * (uv * uResolution.y + uResolution);
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float ellipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  return k0 * (k0 - 1.0) / length(p / (r * r));
}

// Two strands winding round a ring three times each make one trefoil.
vec2 knot(vec3 p) {
  float a = atan(p.y, p.x);
  vec2 q = vec2(length(p.xy) - 1.05, p.z);
  q *= rot(a * 1.5);
  float part = floor(mod(a / (2.0 * PI) * 3.0, 3.0));
  q.x = abs(q.x) - 0.42;
  return vec2((length(q) - 0.27) * 0.7, 2.0 + part);
}

// A ball carved into the two sides of a gyroid.
vec2 gyroid(vec3 p) {
  vec3 q = p * 3.1 + 0.4;
  float g = dot(sin(q), cos(q.yzx));
  float shell = abs(g) / 5.0 - 0.09;
  float ball = length(p) - 1.5;
  float d = max(shell, ball);
  return vec2(d * 0.75, ball > shell - 0.004 ? 4.0 : g > 0.0 ? 2.0 : 3.0);
}

// Soft boulders run together, with two holes worn through.
vec2 pebble(vec3 p) {
  float d = ellipsoid(p - vec3(-0.45, 0.35, 0.0), vec3(1.0, 1.15, 0.62));
  d = smin(d, ellipsoid(p - vec3(0.75, -0.45, 0.1), vec3(0.95, 0.85, 0.6)), 0.7);
  d = smin(d, ellipsoid(p - vec3(-0.65, -1.05, 0.0), vec3(0.6, 0.55, 0.45)), 0.6);
  vec3 a = p - vec3(-0.4, 0.5, 0.0);
  a.xz *= rot(0.35);
  vec3 b = p - vec3(0.8, -0.45, 0.0);
  b.xz *= rot(-0.4);
  float ha = ellipsoid(a, vec3(0.42, 0.55, 3.0));
  float hb = ellipsoid(b, vec3(0.42, 0.32, 3.0));
  float holes = min(ha, hb);
  float carved = -smin(-d, holes, 0.35);
  float part = holes < 0.2 ? 3.0 : 2.0;
  return vec2(carved * 0.7, part);
}

float ellipseRing(vec3 p, float a, float b, float r) {
  // nearest point on an ellipse in xy, by a few Newton-like turns
  vec2 q = abs(p.xy);
  float t = PI * 0.25;
  for (int i = 0; i < 4; i++) {
    vec2 e = vec2(a * cos(t), b * sin(t));
    vec2 ev = vec2((a * a - b * b) * pow(cos(t), 3.0) / a, (b * b - a * a) * pow(sin(t), 3.0) / b);
    vec2 ra = e - ev, qa = q - ev;
    float rr = length(ra), rq = max(length(qa), 1e-5);
    float dc = rr * asin(clamp((ra.x * qa.y - ra.y * qa.x) / (rr * rq), -1.0, 1.0));
    t = clamp(t + dc / sqrt(max(a * a + b * b - dot(e, e), 1e-5)), 0.0, PI * 0.5);
  }
  return length(vec2(length(q - vec2(a * cos(t), b * sin(t))), p.z)) - r;
}

// Borromean rings: no two are linked, but the three can't come apart.
vec2 rings(vec3 p) {
  vec2 res = vec2(ellipseRing(p.xyz, 1.55, 0.88, 0.2), 2.0);
  float d = ellipseRing(p.yzx, 1.55, 0.88, 0.2);
  if (d < res.x) res = vec2(d, 3.0);
  d = ellipseRing(p.zxy, 1.55, 0.88, 0.2);
  if (d < res.x) res = vec2(d, 4.0);
  return res * vec2(0.9, 1.0);
}

// A square bar bent into a ring and given three quarter-turns on the way round.
vec2 twisted(vec3 p) {
  float a = atan(p.y, p.x);
  vec2 q = vec2(length(p.xy) - 1.12, p.z);
  q *= rot(a * 0.75);
  vec2 b = abs(q) - 0.4;
  float d = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.04;
  // by face: each one runs into the next where the ring closes
  float face = abs(q.x) > abs(q.y) ? (q.x > 0.0 ? 0.0 : 2.0) : (q.y > 0.0 ? 1.0 : 3.0);
  return vec2(d * 0.6, 2.0 + mod(face, 3.0));
}

// .x = distance, .y = part of the form (1 is the backdrop)
vec2 map(vec3 p) {
  p /= uSize;
  p.yz *= rot(uTurn.y);
  p.xz *= rot(uTurn.x);
  vec2 res;
  if (uForm == 0) res = knot(p);
  else if (uForm == 1) res = gyroid(p);
  else if (uForm == 2) res = pebble(p);
  else if (uForm == 3) res = rings(p);
  else res = twisted(p);
  return vec2(res.x * uSize, res.y);
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(1.0, -1.0) * 0.0008;
  return normalize(
    e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x +
    e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x
  );
}

float softShadow(vec3 p, vec3 l) {
  float res = 1.0;
  float t = 0.03;
  for (int i = 0; i < 64; i++) {
    float h = map(p + l * t).x;
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.015, 0.25);
    if (res < 0.001 || t > 5.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.01 + 0.2 * float(i) / 4.0;
    occ += (h - map(p + n * h).x) * sca;
    sca *= 0.9;
  }
  return clamp(1.0 - 1.6 * occ, 0.0, 1.0);
}

float swell(vec2 p) {
  return uRipple * (
    0.34 * sin(1.7 * p.x + 1.1 * sin(1.3 * p.y + 0.6)) * cos(1.5 * p.y - 0.8 * sin(1.1 * p.x)) +
    0.12 * sin(2.9 * p.y + 1.9 * p.x + 2.0)
  );
}

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - uResolution) / uResolution.y;
  vec3 rd = normalize(vec3(uv, -FOCAL));
  float t = 3.2;
  float part = 1.0;
  for (int i = 0; i < 300; i++) {
    vec2 h = map(RO + rd * t);
    if (abs(h.x) < 0.0006) { part = h.y; break; }
    t += h.x;
    if (t > FAR) break;
  }

  vec3 pos, n;
  float light = 1.0;
  if (part > 1.0) {
    pos = RO + rd * t;
    n = calcNormal(pos);
    float dif = clamp(dot(n, uLightDir), 0.0, 1.0) * softShadow(pos + n * 0.004, uLightDir);
    float occ = calcAO(pos, n);
    light = 0.18 * occ + 0.82 * dif * mix(0.5, 1.0, occ);
  } else {
    // the backdrop: a swelling sheet behind the form
    pos = RO + rd * (RO.z / -rd.z);
    vec2 e = vec2(0.01, 0.0);
    n = normalize(vec3(
      swell(pos.xy - e.xy) - swell(pos.xy + e.xy),
      swell(pos.xy - e.yx) - swell(pos.xy + e.yx), 0.02));
  }

  // The flow runs along the surface, across the hatch direction. It is pushed
  // through the camera as a short segment, since it foreshortens with depth.
  vec2 dir = vec2(0.0);
  vec3 along = cross(n, uHatchDir);
  if (length(along) > 0.02) {
    vec2 d = world2scr2D(pos + normalize(along) * 0.01) - world2scr2D(pos);
    if (length(d) > 1e-6) dir = normalize(d);
  }
  dir.y = -dir.y; // canvas is y-down
  outColor = vec4(dir * 0.5 + 0.5, light, part / 255.0);
}`;

// Decoded G-buffer, row-major in canvas coordinates (y down).
interface Field {
  w: number;
  h: number;
  fx: Float32Array;
  fy: Float32Array;
  light: Float32Array;
  id: Uint8Array;
}

interface Sample {
  x: number;
  y: number;
  fx: number;
  fy: number;
  light: number;
  id: number;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown';
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

function createFieldRenderer(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  // Unpremultiplied and un-antialiased so readPixels returns exactly what was written.
  const ctx = canvas.getContext('webgl2', {
    antialias: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  if (!ctx) throw new Error('WebGL2 unavailable');
  const gl: WebGL2RenderingContext = ctx;

  const program = gl.createProgram();
  if (!program) throw new Error('Failed to create program');
  gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(program) ?? 'unknown'}`);
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const posLoc = gl.getAttribLocation(program, 'aPosition');
  const uniform = (name: string) => gl.getUniformLocation(program, name);

  function render(): Field {
    const { x, y, z } = config.hatchDir;
    const hl = Math.hypot(x, y, z) || 1;
    const lx = -Math.sin(config.lightAngle);
    const lz = Math.cos(config.lightAngle);
    const ll = Math.hypot(lx, config.lightHeight, lz);

    gl.viewport(0, 0, w, h);
    gl.useProgram(program);
    gl.uniform2f(uniform('uResolution'), w, h);
    gl.uniform3f(uniform('uHatchDir'), x / hl, y / hl, z / hl);
    gl.uniform3f(uniform('uLightDir'), lx / ll, config.lightHeight / ll, lz / ll);
    gl.uniform2f(uniform('uTurn'), config.spin, config.tilt);
    gl.uniform1f(uniform('uSize'), config.size);
    gl.uniform1f(uniform('uRipple'), config.ripple);
    gl.uniform1i(uniform('uForm'), config.form);
    gl.enableVertexAttribArray(posLoc);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);

    const field: Field = {
      w,
      h,
      fx: new Float32Array(w * h),
      fy: new Float32Array(w * h),
      light: new Float32Array(w * h),
      id: new Uint8Array(w * h),
    };
    for (let glRow = 0; glRow < h; glRow++) {
      const row = h - 1 - glRow;
      for (let col = 0; col < w; col++) {
        const s = (glRow * w + col) * 4;
        const d = row * w + col;
        field.fx[d] = (px[s] / 255) * 2 - 1;
        field.fy[d] = (px[s + 1] / 255) * 2 - 1;
        field.light[d] = px[s + 2] / 255;
        field.id[d] = px[s + 3];
      }
    }
    return field;
  }

  function dispose() {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  return { render, dispose };
}

/**
 * Bilinear flow and light, nearest part. Null off the page. Where two flows meet
 * and cancel out it reads just beside, so the page has no holes.
 */
function sample(field: Field, x: number, y: number): Sample | null {
  const { w, h } = field;
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return null;
  for (const reach of [0, 2, 4, 8, 14]) {
    for (const [dx, dy] of reach ? BESIDE : [[0, 0]]) {
      const s = read(field, x + dx * reach, y + dy * reach);
      if (s) return { ...s, x, y, id: field.id[Math.round(y) * w + Math.round(x)] };
    }
  }
  return null;
}
const BESIDE = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function read(field: Field, x: number, y: number): Sample | null {
  const { w, h } = field;
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return null;
  const id = field.id[Math.round(y) * w + Math.round(x)];

  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, w - 1);
  const y1 = Math.min(y0 + 1, h - 1);
  const tx = x - x0;
  const ty = y - y0;
  const i00 = y0 * w + x0;
  const i10 = y0 * w + x1;
  const i01 = y1 * w + x0;
  const i11 = y1 * w + x1;
  const lerp2 = (a: Float32Array) =>
    (a[i00] * (1 - tx) + a[i10] * tx) * (1 - ty) + (a[i01] * (1 - tx) + a[i11] * tx) * ty;

  const fx = lerp2(field.fx);
  const fy = lerp2(field.fy);
  const len = Math.hypot(fx, fy);
  if (len < 0.5) return null;
  return { x, y, fx: fx / len, fy: fy / len, light: lerp2(field.light), id };
}

// One lattice point. `ways` are the nodes a walker can step to from here.
interface LatticeNode extends Sample {
  ways: number[];
  taken: boolean;
}

interface Bucket {
  add: (x: number, y: number, i: number) => void;
  near: (x: number, y: number, r: number) => number[];
}

function createBucket(cell: number): Bucket {
  const cells = new Map<string, number[]>();
  return {
    add(x, y, i) {
      const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
    },
    near(x, y, r) {
      const found: number[] = [];
      for (let row = Math.floor((y - r) / cell); row <= Math.floor((y + r) / cell); row++) {
        for (let col = Math.floor((x - r) / cell); col <= Math.floor((x + r) / cell); col++) {
          found.push(...(cells.get(`${col},${row}`) ?? []));
        }
      }
      return found;
    },
  };
}

/**
 * Jobard & Lefer's evenly-spaced streamlines at one constant separation, each
 * resampled to one point per pitch. See flow-field for the tone-driven version.
 */
function traceRows(field: Field, pitch: number): Sample[][] {
  const h = 1.5;
  const near = createBucket(pitch);
  const points: { x: number; y: number; row: number; arc: number }[] = [];

  function occupied(x: number, y: number, r: number, row = -1, arc = 0): boolean {
    return near.near(x, y, r).some((i) => {
      const p = points[i];
      if (p.row === row && Math.abs(p.arc - arc) < 3 * pitch) return false;
      return Math.hypot(p.x - x, p.y - y) < r;
    });
  }

  // rows run on from the form to the backdrop, so its outline leaves no gap
  function step(s: Sample, dir: number): Sample | null {
    const mid = sample(field, s.x + s.fx * dir * h * 0.5, s.y + s.fy * dir * h * 0.5);
    if (!mid) return null;
    return sample(field, s.x + mid.fx * dir * h, s.y + mid.fy * dir * h);
  }

  const rows: Sample[][] = [];

  function trace(x: number, y: number): boolean {
    const seed = sample(field, x, y);
    if (!seed || occupied(x, y, pitch * 0.98)) return false;
    const row = rows.length;
    const own: { s: Sample; arc: number }[] = [{ s: seed, arc: 0 }];
    for (const dir of [1, -1]) {
      let s = seed;
      for (let n = 1; n < 4000; n++) {
        const next = step(s, dir);
        const arc = dir * n * h;
        if (!next || occupied(next.x, next.y, pitch * 0.8, row, arc)) break;
        // a row that comes back round to its own start closes there
        if (own.some((o) => Math.abs(o.arc - arc) >= 3 * pitch && Math.hypot(o.s.x - next.x, o.s.y - next.y) < pitch * 0.8)) break;
        own.push({ s: next, arc });
        s = next;
      }
    }
    own.sort((a, b) => a.arc - b.arc);
    for (const { s, arc } of own) {
      near.add(s.x, s.y, points.length);
      points.push({ x: s.x, y: s.y, row, arc });
    }
    const stride = Math.max(1, Math.round(pitch / h));
    rows.push(own.filter((_, i) => i % stride === 0).map((o) => o.s));
    return true;
  }

  const seeds: number[][] = [];
  for (let y = pitch / 2; y < field.h; y += pitch) {
    for (let x = pitch / 2; x < field.w; x += pitch) seeds.push([x, y]);
  }

  // Breadth-first from the first row outward, one pitch to either side
  for (const [sx, sy] of Random.shuffle(seeds)) {
    if (!trace(sx, sy)) continue;
    for (let q = rows.length - 1; q < rows.length; q++) {
      for (const s of rows[q]) {
        for (const side of [pitch, -pitch]) trace(s.x - s.fy * side, s.y + s.fx * side);
      }
    }
  }
  return rows;
}

function crosses(a: Sample, b: Sample, c: Sample, d: Sample): boolean {
  const side = (p: Sample, q: Sample, r: Sample) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

function flowLattice(field: Field, pitch = config.pitch): LatticeNode[] {
  const nodes: LatticeNode[] = [];
  const edges: [number, number][] = [];
  const nodesNear = createBucket(pitch);
  const edgesNear = createBucket(pitch);

  function connect(a: number, b: number) {
    nodes[a].ways.push(b);
    nodes[b].ways.push(a);
    edgesNear.add((nodes[a].x + nodes[b].x) / 2, (nodes[a].y + nodes[b].y) / 2, edges.length);
    edges.push([a, b]);
  }

  const rowOf: number[] = [];
  traceRows(field, pitch).forEach((row, r) => {
    row.forEach((s, i) => {
      const n = nodes.length;
      nodes.push({ ...s, ways: [], taken: false });
      rowOf.push(r);
      nodesNear.add(s.x, s.y, n);
      if (i > 0) connect(n - 1, n);
    });
  });

  // Rungs, shortest first, each kept only if it crosses nothing kept before it
  const rungs: { a: number; b: number; length: number }[] = [];
  nodes.forEach((p, a) => {
    for (const b of nodesNear.near(p.x, p.y, pitch * 1.5)) {
      const q = nodes[b];
      if (b <= a || rowOf[a] === rowOf[b]) continue;
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      const along = Math.abs((q.x - p.x) * p.fx + (q.y - p.y) * p.fy);
      if (length < pitch * 1.5 && along < length * 0.6) rungs.push({ a, b, length });
    }
  });
  rungs.sort((r, s) => r.length - s.length);
  for (const { a, b } of rungs) {
    const p = nodes[a];
    const q = nodes[b];
    const blocked = edgesNear
      .near((p.x + q.x) / 2, (p.y + q.y) / 2, pitch * 2)
      .some((e) => crosses(p, q, nodes[edges[e][0]], nodes[edges[e][1]]));
    if (!blocked) connect(a, b);
  }
  return nodes;
}

function gridLattice(field: Field, pitch = config.pitch): LatticeNode[] {
  const cols = Math.floor(field.w / pitch);
  const nodes: LatticeNode[] = [];
  const at = new Map<number, number>();
  for (let row = 0; row * pitch < field.h; row++) {
    for (let col = 0; col < cols; col++) {
      const s = sample(field, (col + 0.5) * pitch, (row + 0.5) * pitch);
      if (!s) continue;
      const n = nodes.length;
      nodes.push({ ...s, ways: [], taken: false });
      at.set(row * cols + col, n);
      for (const back of [col > 0 ? row * cols + col - 1 : -1, (row - 1) * cols + col]) {
        const m = at.get(back);
        if (m === undefined) continue;
        nodes[n].ways.push(m);
        nodes[m].ways.push(n);
      }
    }
  }
  return nodes;
}

/**
 * Walk from `start` until boxed in. `heading` is +1 or -1 along the flow. The
 * drift between the flow and the steps taken so far is carried over, so on the
 * square grid a walker staircases along the true angle.
 */
function walk(nodes: LatticeNode[], start: LatticeNode, heading: number): LatticeNode[] {
  const curved = config.lattice === 'flow';
  const path: LatticeNode[] = [];
  let node = start;
  let driftX = 0;
  let driftY = 0;

  for (let n = 0; n < config.maxSteps; n++) {
    const wantX = node.fx * heading;
    const wantY = node.fy * heading;
    const free = node.ways
      .map((w) => nodes[w])
      .filter((next) => !next.taken)
      .map((next) => {
        const length = Math.hypot(next.x - node.x, next.y - node.y);
        const dx = (next.x - node.x) / length;
        const dy = (next.y - node.y) / length;
        const ahead = dx * wantX + dy * wantY;
        return { next, dx, dy, ahead, score: dx * (wantX + driftX) + dy * (wantY + driftY) };
      });
    if (free.length === 0) break;

    let onward = free.filter((f) => f.ahead > (curved ? 0.65 : 0.05));
    const sideways = free.filter((f) => !onward.includes(f));
    if (sideways.length > 0 && Random.chance(config.turnChance)) onward = [];

    let step;
    if (onward.length > 0) {
      step = onward.reduce((a, b) => (b.score > a.score ? b : a));
      driftX = Math.max(-1, Math.min(1, driftX + wantX - step.dx));
      driftY = Math.max(-1, Math.min(1, driftY + wantY - step.dy));
    } else {
      step = Random.pick(sideways.length > 0 ? sideways : free);
      heading = -heading;
      driftX = 0;
      driftY = 0;
    }

    // The field is a direction without a sign: keep going the way we were
    // when it flips between one node and the next.
    if (step.next.fx * node.fx + step.next.fy * node.fy < 0) heading = -heading;
    node = step.next;
    node.taken = true;
    path.push(node);
  }
  return path;
}

function runWalkers(nodes: LatticeNode[]): Sample[][] {
  const lines: Sample[][] = [];
  for (const start of Random.shuffle(nodes.slice()) as LatticeNode[]) {
    if (start.taken) continue;
    start.taken = true;
    const ahead = walk(nodes, start, 1);
    const behind = walk(nodes, start, -1);
    const path = [...behind.reverse(), start, ...ahead];
    if (path.length > 1) lines.push(path);
  }
  return lines;
}

/** One node's stretch of a line: from halfway to the node before to halfway to the node after. */
interface Stretch {
  x: number;
  y: number;
  /** x, y and light at the start, the bend and the end. */
  from: number[];
  bend: number[];
  until: number[];
  part: number;
}

function stretches(lines: Sample[][]): Stretch[] {
  const of = (s: Sample) => [s.x, s.y, s.light];
  const half = (a: Sample, b: Sample) => [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.light + b.light) / 2];
  return lines.flatMap((line) =>
    line.map((s, i) => ({
      x: s.x,
      y: s.y,
      from: i > 0 ? half(line[i - 1], s) : of(s),
      bend: of(s),
      until: i < line.length - 1 ? half(s, line[i + 1]) : of(s),
      part: s.id,
    }))
  );
}

/** Draw stretches at the weight their light asks for; `amount` 0 leaves them all at `weight`. */
function drawStretch(
  c: CanvasRenderingContext2D,
  { from, bend, until }: Stretch,
  color: string,
  amount: number
) {
  const width = (light: number) => {
    const shade = 1 - Math.pow(light, config.gamma);
    const full = config.minWeight + (config.maxWeight - config.minWeight) * shade;
    return config.pitch * (config.weight * (1 - amount) + full * amount);
  };
  c.strokeStyle = color;
  const pieces = amount > 0 ? 5 : 1;
  if (pieces === 1) {
    c.lineWidth = width(0);
    c.beginPath();
    c.moveTo(from[0], from[1]);
    c.quadraticCurveTo(bend[0], bend[1], until[0], until[1]);
    c.stroke();
    return;
  }
  let [x, y] = from;
  for (let k = 1; k <= pieces; k++) {
    const t = k / pieces;
    const [px, py, light] = bend.map(
      (b, j) => (1 - t) * (1 - t) * from[j] + 2 * t * (1 - t) * b + t * t * until[j]
    );
    c.lineWidth = width(light);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(px, py);
    c.stroke();
    x = px;
    y = py;
  }
}

/**
 * A random palette, given jobs by contrast: the page has to read as one even
 * pattern, and the form has to stand clear of the backdrop in the loupe.
 */
function pickColors() {
  Random.setSeed(config.paletteSeed);
  const colors: string[] = [...new Set(Random.shuffle([...randomPalette()]) as string[])];
  const against = (paper: string) =>
    colors
      .filter((c) => c !== paper)
      .sort((a, b) => wcagContrast(b, paper) - wcagContrast(a, paper));
  const clear = (paper: string) => {
    const others = against(paper);
    return wcagContrast(others[Math.min(2, others.length - 1)], paper);
  };

  // the first colour that the form's three parts all show up on, or else the best there is
  const bg =
    colors.find((c) => clear(c) >= 2 && wcagContrast(against(c)[0], c) >= 4.5) ??
    colors.reduce((a, b) => (clear(b) > clear(a) ? b : a));
  const others = against(bg);
  const ink = others[0];
  // the ink is never seen in the loupe, so it is free to be a part there too
  const parts = Random.shuffle(others.slice(0, 3)) as string[];
  const pale = formatHex(interpolate([bg, ink], 'oklab')(0.25))!;
  return { bg, ink, pale, parts };
}

const LINE = 2.5;

const ring = (
  ctx: CanvasRenderingContext2D,
  { x, y, w }: Rect,
  [cx, cy, rx, ry]: number[],
  turn = 0,
) => {
  ctx.beginPath();
  ctx.ellipse(x + cx * w, y + cy * w, rx * w, ry * w, turn, 0, Math.PI * 2);
};

/** One painter per form, in a box one unit wide. */
const FORM_ICONS: Record<keyof typeof FORMS, IconPainter> = {
  knot: (ctx, box, on) => {
    ctx.strokeStyle = iconColors(on).fg;
    ctx.lineWidth = LINE;
    ctx.beginPath();
    for (let i = 0; i <= 90; i++) {
      const t = (i / 90) * Math.PI * 2;
      const x = (Math.sin(t) + 2 * Math.sin(2 * t)) / 6.4;
      const y = (Math.cos(t) - 2 * Math.cos(2 * t)) / 6.4;
      ctx.lineTo(box.x + box.w * (0.5 + x), box.y + box.w * (0.46 - y));
    }
    ctx.closePath();
    ctx.stroke();
  },
  gyroid: (ctx, box, on) => {
    ctx.strokeStyle = iconColors(on).fg;
    ctx.lineWidth = LINE;
    ctx.save();
    ring(ctx, box, [0.5, 0.5, 0.42, 0.42]);
    ctx.stroke();
    ctx.clip();
    for (const y0 of [0.26, 0.5, 0.74]) {
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const y = y0 + 0.08 * Math.sin((i / 40) * Math.PI * 4);
        ctx.lineTo(box.x + (i / 40) * box.w, box.y + y * box.w);
      }
      ctx.stroke();
    }
    ctx.restore();
  },
  pebble: (ctx, box, on) => {
    const { fg, bg } = iconColors(on);
    ctx.fillStyle = fg;
    ring(ctx, box, [0.38, 0.42, 0.28, 0.34]);
    ctx.fill();
    ring(ctx, box, [0.66, 0.62, 0.28, 0.24]);
    ctx.fill();
    ctx.fillStyle = bg;
    ring(ctx, box, [0.36, 0.38, 0.1, 0.13]);
    ctx.fill();
    ring(ctx, box, [0.7, 0.63, 0.11, 0.08]);
    ctx.fill();
  },
  rings: (ctx, box, on) => {
    ctx.strokeStyle = iconColors(on).fg;
    ctx.lineWidth = LINE;
    for (let k = 0; k < 3; k++) {
      ring(ctx, box, [0.5, 0.5, 0.45, 0.2], (k * Math.PI) / 3 + Math.PI / 2);
      ctx.stroke();
    }
  },
  'twisted ring': (ctx, box, on) => {
    ctx.strokeStyle = iconColors(on).fg;
    ctx.lineWidth = LINE;
    ring(ctx, box, [0.5, 0.5, 0.44, 0.44]);
    ctx.stroke();
    ring(ctx, box, [0.5, 0.5, 0.2, 0.2]);
    ctx.stroke();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const at = (r: number, b: number): [number, number] => [
        box.x + box.w * (0.5 + r * Math.cos(b)),
        box.y + box.w * (0.5 + r * Math.sin(b)),
      ];
      ctx.beginPath();
      ctx.moveTo(...at(0.2, a));
      ctx.lineTo(...at(0.44, a + 0.8));
      ctx.stroke();
    }
  },
};

export const sketch = ({
  wrap,
  context,
  canvas,
  width,
  height,
  pixelRatio,
  render,
  ...props
}: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      shell.dispose();
      fieldRenderer.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const tools = createToggleGroup({
    items: [
      { id: 'reveal', drawIcon: icons.eye },
      { id: 'drift', drawIcon: icons.loop },
    ],
    exclusive: false,
  });
  const recolour = createButton('colours', icons.shuffle, () => {
    config.paletteSeed = 1 + Math.floor(Math.random() * 999);
  });

  const names = Object.keys(FORMS) as (keyof typeof FORMS)[];
  const first = names.find((name) => FORMS[name] === config.form)!;
  const shell = createShell({
    ctx: context,
    canvas,
    width,
    height,
    pixelRatio,
    modes: names.map((name) => ({ id: name, icon: FORM_ICONS[name] })),
    active: first,
    tools: [tools, recolour],
    loupe: {
      radiusFactor: config.loupeSize,
      magnification: config.magnification,
      steps: [1, 2, 4],
      visible: true,
    },
    params: [
      { id: 'spin', label: 'Spin', min: -3.14, max: 3.14, step: 0.01, value: config.spin, knobColor: '#8a5cf5' },
      { id: 'tilt', label: 'Tilt', min: -3.14, max: 3.14, step: 0.01, value: config.tilt, knobColor: '#8a5cf5' },
      { id: 'ripple', label: 'Ripple', min: 0, max: 3, step: 0.01, value: config.ripple, knobColor: '#e8541e' },
      { id: 'pitch', label: 'Line spacing', min: 5, max: 24, step: 0.5, value: config.pitch },
      { id: 'hint', label: 'Hint', min: 0, max: 1, step: 0.01, value: config.hint },
    ],
    panel: { x: width - 288, y: height - 500, width: 190 },
    onChange: () => render(),
  });

  const { w, h } = shell.inner;
  const fieldRenderer = createFieldRenderer(w, h);

  let marks: Stretch[] = [];
  let laid = '';
  let painted = '';
  let bg = '';
  let ink = '';
  let pale = '';
  let parts: string[] = [];

  // The pattern never moves, so at the fit view it is drawn once and only the loupe is redrawn
  const page = document.createElement('canvas');
  page.width = w * pixelRatio;
  page.height = h * pixelRatio;
  const pageContext = page.getContext('2d', { colorSpace: 'display-p3' })!;

  const whole: Rect = { x: 0, y: 0, w, h };
  const within = (m: Stretch, area: Rect) => {
    const slack = config.pitch * 2;
    return (
      m.x > area.x - slack &&
      m.y > area.y - slack &&
      m.x < area.x + area.w + slack &&
      m.y < area.y + area.h + slack
    );
  };

  /** What the loupe sees: the same lines, with their light and parts. */
  function drawSecret(c: CanvasRenderingContext2D, area: Rect) {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.lineCap = 'round';
    const seen = marks.filter((m) => within(m, area));
    for (const m of seen) if (m.part === 1) drawStretch(c, m, pale, 0);
    for (const m of seen) {
      if (m.part > 1) drawStretch(c, m, parts[(m.part - 2) % parts.length], 1);
    }
  }

  /** What the page shows. The backdrop has no light of its own, so a hint shows only on the form. */
  function drawPattern(c: CanvasRenderingContext2D, area: Rect) {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.lineCap = 'round';
    for (const m of marks) {
      if (within(m, area)) drawStretch(c, m, ink, m.part > 1 ? config.hint : 0);
    }
  }

  /** Bring the lines and the page up to the config, doing only what has changed. */
  function build() {
    // raymarching and walking is the slow part, so skip it when only the look has changed
    const { paletteSeed, hint, weight, ...rest } = config;
    const now = JSON.stringify(rest);
    const look = JSON.stringify([now, paletteSeed, hint, weight, revealed()]);
    if (look === painted) return;
    painted = look;

    ({ bg, ink, pale, parts } = pickColors());
    logColors([bg, ink, pale, ...parts]);
    if (now !== laid) {
      laid = now;
      Random.setSeed(config.seed);
      const field = fieldRenderer.render();
      const nodes = config.lattice === 'flow' ? flowLattice(field) : gridLattice(field);
      marks = stretches(runWalkers(nodes));
    }

    pageContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    if (revealed()) drawSecret(pageContext, whole);
    else drawPattern(pageContext, whole);
  }
  const revealed = () => tools.isActive('reveal');

  /** Take what the toolbar and the window say. A new form comes with its own turn. */
  function readControls() {
    const form = FORMS[shell.mode as keyof typeof FORMS];
    if (form !== config.form) {
      config.form = form;
      Object.assign(config, VIEWS[form]);
      shell.params.get('spin')!.value = config.spin;
      shell.params.get('tilt')!.value = config.tilt;
    }
    Object.assign(config, shell.params.values());
  }

  const drawScene = (ctx: CanvasRenderingContext2D, cam: Camera, view: SceneView) => {
    ctx.save();
    const area = shell.applyPixels(ctx, cam);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.lineJoin = 'round';
    if (!view.magnified && cam.zoom <= 1) ctx.drawImage(page, 0, 0, w, h);
    else if (view.magnified || revealed()) drawSecret(ctx, area);
    else drawPattern(ctx, area);
    ctx.restore();
  };

  const drift = createDrift(shell, tools);

  wrap.render = ({ playhead }: SketchProps) => {
    // a rebuild is too slow to follow a slider, so it waits for the release
    if (!shell.ui.dragging) {
      readControls();
      build();
    }
    drift(playhead);
    shell.render(drawScene);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
