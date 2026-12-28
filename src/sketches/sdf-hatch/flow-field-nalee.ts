import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import type { Ground, Tier } from '../../colors/cusphanger';

/**
 * sdf-hatch/flow-field drawn with nalee: the same raymarched scene and the
 * same hatch direction, but the lines are walkers that fill a lattice, turn
 * when they are blocked, and never cross.
 *
 * 1. The fragment shader from flow-field gives every pixel a flow direction, a
 *    light value and an object id.
 * 2. That field becomes a lattice. `flow` bends it: evenly spaced streamlines
 *    are its rows, cut into nodes one pitch apart, with rungs to the rows on
 *    either side. `grid` keeps nalee's square lattice.
 * 3. Walkers carry on along the flow, U-turn into a neighbouring row when the
 *    way ahead is taken, and stop when nothing is free. The lattice is planar
 *    and each node is used once, so no two lines can cross.
 * 4. flow-field shades by spacing the lines. Here the spacing is even and the
 *    line's weight carries the tone; the brightest areas have no nodes.
 *
 * `one line` draws all of it with a single closed line. Walkers run on a grid
 * twice as coarse, their paths are joined into one tree, and the line runs
 * round the outside of that tree. Each coarse cell holds four nodes, and the
 * loop round a spanning tree passes through every one exactly once.
 * `one curved line` does the same on the bent lattice, where there are no cells:
 * the line is the tree's outline, about half a pitch away on every side.
 */

interface Config {
  seed: number;
  lattice: 'flow' | 'grid' | 'one line' | 'one curved line';
  pitch: number;
  minWeight: number;
  maxWeight: number;
  gamma: number;
  highlight: number;
  turnChance: number;
  maxSteps: number;
  minNodes: number;
  inks: number;
  tier: Tier;
  ground: Ground;
  hue: number;
  hueAngle: number;
  saturation: number;
  coolWarm: number;
  paletteSeed: number;
  hatchDir: { x: number; y: number; z: number };
  lightAngle: number;
  lightHeight: number;
  camAngle: number;
}

const config: Config = {
  seed: 5,
  lattice: 'grid',
  // distance between neighbouring rows, and between nodes along a row
  pitch: 10,
  // line width in full light and full shade, as fractions of the pitch
  minWeight: 0.12,
  maxWeight: 0.82,
  gamma: 1.4,
  // light above this is left blank
  highlight: 0.95,
  // chance per step that a walker U-turns although the way ahead is free
  turnChance: 0.02,
  // nodes a walker may cover in each direction from where it starts
  maxSteps: 400,
  // shorter lines are left out; 1 keeps nalee's dots
  minNodes: 3,
  // the one-line lattices always use one, from the palette's high-contrast tier
  inks: 4,
  tier: 'mid',
  ground: 'light',
  // tints the ground and starts the ring that the inks' hues are taken from
  hue: 250,
  // degrees between neighbouring hues on that ring
  hueAngle: 45,
  saturation: 0.8,
  // pulls the light end of the inks toward yellow
  coolWarm: 0,
  // which hues come off the ring; `seed` draws the lines and leaves these alone
  paletteSeed: 3,
  hatchDir: { x: 0.35, y: 1, z: 0.25 },
  lightAngle: 0.7,
  lightHeight: 0.9,
  camAngle: 0.35,
};

/** The settings the sketch opens with, for the reset button. */
const START = structuredClone(config);

/** Pitch and gamma that suit each lattice, set when the panel switches to it. */
const PRESETS: Record<Config['lattice'], Pick<Config, 'pitch' | 'gamma'>> = {
  flow: { pitch: 7, gamma: 1.4 },
  grid: { pitch: 10, gamma: 1.4 },
  'one line': { pitch: 4.5, gamma: 1 },
  'one curved line': { pitch: 4.5, gamma: 1 },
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
uniform float uCamAngle;

out vec4 outColor;

const float FOCAL = 2.2;
const float TMAX = 40.0;

// camera
vec3 ro, cu, cv, cw;

void setupCamera() {
  vec3 ta = vec3(0.0, 0.55, 0.0);
  ro = ta + vec3(sin(uCamAngle) * 5.2, 2.6, cos(uCamAngle) * 5.2);
  cw = normalize(ta - ro);
  cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  cv = cross(cu, cw);
}

// world point → pixel coords (GL convention, y up)
vec2 world2scr2D(vec3 p) {
  vec3 q = p - ro;
  vec2 uv = FOCAL * vec2(dot(q, cu), dot(q, cv)) / dot(q, cw);
  return 0.5 * (uv * uResolution.y + uResolution);
}

mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdSphere(vec3 p, float r) { return length(p) - r; }

float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

vec2 opU(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

// .x = distance, .y = object id (0 is reserved for "no hit")
vec2 map(vec3 p) {
  vec2 res = vec2(p.y, 1.0);
  res = opU(res, vec2(sdSphere(p - vec3(-0.95, 0.8, 0.15), 0.8), 2.0));

  vec3 q = p - vec3(1.05, 0.3, 0.55);
  q.xy *= rot(0.3);
  res = opU(res, vec2(sdTorus(q, vec2(0.58, 0.22)), 3.0));

  vec3 b = p - vec3(0.35, 0.6, -1.35);
  b.xz *= rot(0.65);
  res = opU(res, vec2(sdRoundBox(b, vec3(0.5, 0.6, 0.5), 0.06), 4.0));
  return res;
}

vec2 raymarch(vec3 rd) {
  float t = 0.0;
  for (int i = 0; i < 256; i++) {
    vec2 h = map(ro + rd * t);
    if (abs(h.x) < 0.0004 * t) return vec2(t, h.y);
    t += h.x;
    if (t > TMAX) break;
  }
  return vec2(TMAX, 0.0);
}

vec3 calcNormal(vec3 p) {
  const vec2 e = vec2(1.0, -1.0) * 0.0005;
  return normalize(
    e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x +
    e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x
  );
}

float softShadow(vec3 p, vec3 l) {
  float res = 1.0;
  float t = 0.02;
  for (int i = 0; i < 64; i++) {
    float h = map(p + l * t).x;
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.01, 0.25);
    if (res < 0.001 || t > 8.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float calcAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = 0.01 + 0.12 * float(i) / 4.0;
    occ += (h - map(p + n * h).x) * sca;
    sca *= 0.95;
  }
  return clamp(1.0 - 3.0 * occ, 0.0, 1.0);
}

struct Pix {
  float light;
  vec3 normal;
  vec3 pos;
  float id;
};

// pix(x, y): camera → SDF raymarch → [light, normal]
Pix pix(vec2 frag) {
  vec2 uv = (2.0 * frag - uResolution) / uResolution.y;
  vec3 rd = normalize(uv.x * cu + uv.y * cv + FOCAL * cw);
  vec2 hit = raymarch(rd);
  Pix px = Pix(1.0, vec3(0.0), vec3(0.0), hit.y);
  if (hit.y == 0.0) return px;

  px.pos = ro + rd * hit.x;
  px.normal = calcNormal(px.pos);
  float dif = clamp(dot(px.normal, uLightDir), 0.0, 1.0);
  dif *= softShadow(px.pos + px.normal * 0.002, uLightDir);
  float occ = calcAO(px.pos, px.normal);
  float light = 0.12 * occ + 0.88 * dif * mix(0.6, 1.0, occ);
  // fade the ground into the paper towards the horizon
  px.light = mix(light, 1.0, smoothstep(9.0, 16.0, hit.x));
  return px;
}

void main() {
  setupCamera();
  Pix px = pix(gl_FragCoord.xy);

  // flow_dir = normalize(world2scr2D(cross(normal, hatch_dir)))
  // A direction projects differently at every depth, so it is pushed through
  // the camera as a short world-space segment anchored at the hit point.
  vec2 dir = vec2(0.0);
  vec3 t = cross(px.normal, uHatchDir);
  float tl = length(t);
  if (px.id > 0.0 && tl > 0.02) {
    vec2 d = world2scr2D(px.pos + t / tl * 0.01) - world2scr2D(px.pos);
    if (length(d) > 1e-6) dir = normalize(d);
  }
  dir.y = -dir.y; // canvas is y-down

  outColor = vec4(dir * 0.5 + 0.5, px.light, px.id / 255.0);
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
  /** Distance to the nearest other stretch of the line, where that is a limit. */
  room?: number;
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
    const lx = Math.cos(config.lightAngle);
    const lz = Math.sin(config.lightAngle);
    const ll = Math.hypot(lx, config.lightHeight, lz);

    gl.viewport(0, 0, w, h);
    gl.useProgram(program);
    gl.uniform2f(uniform('uResolution'), w, h);
    gl.uniform3f(uniform('uHatchDir'), x / hl, y / hl, z / hl);
    gl.uniform3f(uniform('uLightDir'), lx / ll, config.lightHeight / ll, lz / ll);
    gl.uniform1f(uniform('uCamAngle'), config.camAngle);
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

// Bilinear flow + light, nearest id. Returns null off-canvas, on the
// background, or where the flow is degenerate (normal ∥ hatch_dir).
function sample(field: Field, x: number, y: number): Sample | null {
  const { w, h } = field;
  if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return null;
  const id = field.id[Math.round(y) * w + Math.round(x)];
  if (id === 0) return null;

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

interface Line {
  nodes: Sample[];
  color: string;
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

function lit(field: Field, x: number, y: number): Sample | null {
  const s = sample(field, x, y);
  return s && s.light <= config.highlight ? s : null;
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

  function step(s: Sample, dir: number, id: number): Sample | null {
    const mid = lit(field, s.x + s.fx * dir * h * 0.5, s.y + s.fy * dir * h * 0.5);
    if (!mid || mid.id !== id) return null;
    const next = lit(field, s.x + mid.fx * dir * h, s.y + mid.fy * dir * h);
    return next && next.id === id ? next : null;
  }

  const rows: Sample[][] = [];

  function trace(x: number, y: number): boolean {
    const seed = lit(field, x, y);
    if (!seed || occupied(x, y, pitch * 0.98)) return false;
    const row = rows.length;
    const own: { s: Sample; arc: number }[] = [{ s: seed, arc: 0 }];
    for (const dir of [1, -1]) {
      let s = seed;
      for (let n = 1; n < 4000; n++) {
        const next = step(s, dir, seed.id);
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
      if (b <= a || q.id !== p.id || rowOf[a] === rowOf[b]) continue;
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

/**
 * `lit`, but a point where two objects meet and their flows cancel out reads
 * the field just beside it, so the one line leaves no nicks along the edges.
 */
function litBeside(field: Field, x: number, y: number): Sample | null {
  for (const [dx, dy] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
    const s = sample(field, x + dx, y + dy);
    if (s) return s.light <= config.highlight ? { ...s, x, y } : null;
  }
  return null;
}

function gridLattice(field: Field, pitch = config.pitch, read = lit): LatticeNode[] {
  const cols = Math.floor(field.w / pitch);
  const nodes: LatticeNode[] = [];
  const at = new Map<number, number>();
  for (let row = 0; row * pitch < field.h; row++) {
    for (let col = 0; col < cols; col++) {
      const s = read(field, (col + 0.5) * pitch, (row + 0.5) * pitch);
      if (!s) continue;
      const n = nodes.length;
      nodes.push({ ...s, ways: [], taken: false });
      at.set(row * cols + col, n);
      for (const back of [col > 0 ? row * cols + col - 1 : -1, (row - 1) * cols + col]) {
        const m = at.get(back);
        if (m === undefined || nodes[m].id !== s.id) continue;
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
  const curved = config.lattice === 'flow' || config.lattice === 'one curved line';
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

function runWalkers(nodes: LatticeNode[], colors: string[]): Line[] {
  const lines: Line[] = [];
  for (const start of Random.shuffle(nodes.slice())) {
    if (start.taken) continue;
    start.taken = true;
    const ahead = walk(nodes, start, 1);
    const behind = walk(nodes, start, -1);
    const path = [...behind.reverse(), start, ...ahead];
    if (path.length < config.minNodes) continue;
    lines.push({ nodes: path, color: Random.pick(colors) });
  }
  return lines;
}

/** Join the walkers' paths into one tree: Kruskal, with their steps already in. */
function joinPaths(blocks: LatticeNode[], pitch: number): [number, number][] {
  const parent = blocks.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const tree: [number, number][] = [];
  const link = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    parent[ra] = rb;
    tree.push([a, b]);
  };

  const index = new Map(blocks.map((b, i) => [b, i]));
  const degree = blocks.map(() => 0);
  for (const start of Random.shuffle(blocks.slice())) {
    if (start.taken) continue;
    start.taken = true;
    const ahead = walk(blocks, start, 1);
    const path = [...walk(blocks, start, -1).reverse(), start, ...ahead];
    for (let i = 1; i < path.length; i++) {
      const a = index.get(path[i - 1])!;
      const b = index.get(path[i])!;
      degree[a]++;
      degree[b]++;
      link(a, b);
    }
  }

  // Joins cheapest first: the end of one path to another, then side to side,
  // and from one object to the next only where there is no other way.
  const near = createBucket(pitch);
  blocks.forEach((b, i) => near.add(b.x, b.y, i));
  const joins: { a: number; b: number; cost: number }[] = [];
  blocks.forEach((p, a) => {
    for (const b of near.near(p.x, p.y, pitch * 1.1)) {
      const q = blocks[b];
      if (b <= a || Math.hypot(q.x - p.x, q.y - p.y) > pitch * 1.1) continue;
      const ends = (degree[a] < 2 ? 1 : 0) + (degree[b] < 2 ? 1 : 0);
      joins.push({ a, b, cost: (p.id === q.id ? 0 : 10) - ends + Random.value() * 0.5 });
    }
  });
  joins.sort((a, b) => a.cost - b.cost);
  joins.forEach(({ a, b }) => link(a, b));

  // Shade cut off by a highlight or the horizon can't be reached; keep the rest
  const sizes = new Map<number, number>();
  blocks.forEach((_, i) => sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1));
  const [main] = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a));
  return tree.filter(([a]) => find(a) === main);
}

/** The closed line round the outside of the tree, through four nodes a block. */
function oneLine(field: Field, color: string): Line {
  const { pitch } = config;
  const blocks = gridLattice(field, pitch * 2, litBeside);
  const tree = joinPaths(blocks, pitch * 2);

  // Corners of a block clockwise from top left; side k joins corners k and k+1
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ];
  const next = new Map<number, number>();
  for (const block of new Set(tree.flat())) {
    for (let k = 0; k < 4; k++) next.set(block * 4 + k, block * 4 + ((k + 1) % 4));
  }
  // Every block starts as its own clockwise loop. A tree edge opens the two
  // sides that face each other and splices the loops into one.
  for (const [a, b] of tree) {
    const dx = blocks[b].x - blocks[a].x;
    const dy = blocks[b].y - blocks[a].y;
    const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0;
    const facing = (side + 2) % 4;
    next.set(a * 4 + side, b * 4 + ((facing + 1) % 4));
    next.set(b * 4 + facing, a * 4 + ((side + 1) % 4));
  }

  const start = tree[0][0] * 4;
  const nodes: Sample[] = [];
  let at = start;
  do {
    const block = blocks[Math.floor(at / 4)];
    const [cx, cy] = corners[at % 4];
    const x = block.x + cx * pitch;
    const y = block.y + cy * pitch;
    nodes.push({ ...block, x, y, light: sample(field, x, y)?.light ?? block.light });
    at = next.get(at)!;
  } while (at !== start);
  if (nodes.length !== next.size) throw new Error('one line: the loop missed some nodes');
  nodes.push(nodes[0]);
  return { nodes, color };
}

/** Shortest distance between two segments that don't cross. */
function gapBetween(a: Sample, b: Sample, c: Sample, d: Sample): number {
  const toSegment = (p: Sample, q: Sample, r: Sample) => {
    const dx = r.x - q.x;
    const dy = r.y - q.y;
    const t = ((p.x - q.x) * dx + (p.y - q.y) * dy) / (dx * dx + dy * dy);
    const k = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - q.x - dx * k, p.y - q.y - dy * k);
  };
  return Math.min(toSegment(a, c, d), toSegment(b, c, d), toSegment(c, a, b), toSegment(d, a, b));
}

/**
 * The walkers' paths on the bent lattice, joined into one tree with room round
 * every branch for the line to pass on both sides. Returns each node's
 * neighbours, empty for the few nodes the tree can't reach.
 */
function curvedTree(nodes: LatticeNode[], pitch: number): number[][] {
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const ways: number[][] = nodes.map(() => []);
  const edges: [number, number][] = [];
  const edgesNear = createBucket(pitch);
  const angle = (a: number, b: number) =>
    Math.atan2(nodes[b].y - nodes[a].y, nodes[b].x - nodes[a].x);

  const wideEnough = (a: number, b: number, fork: number) =>
    ways[a].every((c) => Math.cos(angle(a, b) - angle(a, c)) < fork);

  // `room` is the least distance to another branch, in pitches; `fork` the
  // cosine of the tightest angle at which two branches may leave a node.
  function link(a: number, b: number, room = 0.62, fork = 0.45) {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb || !wideEnough(a, b, fork) || !wideEnough(b, a, fork)) return;
    const p = nodes[a];
    const q = nodes[b];
    const x = (p.x + q.x) / 2;
    const y = (p.y + q.y) / 2;
    const blocked = edgesNear.near(x, y, pitch * 4).some((e) => {
      const [c, d] = edges[e];
      if (c === a || c === b || d === a || d === b) return false;
      return (
        crosses(p, q, nodes[c], nodes[d]) || gapBetween(p, q, nodes[c], nodes[d]) < pitch * room
      );
    });
    if (blocked) return;
    parent[ra] = rb;
    ways[a].push(b);
    ways[b].push(a);
    edgesNear.add(x, y, edges.length);
    edges.push([a, b]);
  }

  // Steps along the flow go in before steps across it, which must fit round them
  const index = new Map(nodes.map((n, i) => [n, i]));
  const across: [number, number][] = [];
  for (const start of Random.shuffle(nodes.slice())) {
    if (start.taken) continue;
    start.taken = true;
    const ahead = walk(nodes, start, 1);
    const path = [...walk(nodes, start, -1).reverse(), start, ...ahead];
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1];
      const q = path[i];
      const step: [number, number] = [index.get(p)!, index.get(q)!];
      const along = Math.abs((q.x - p.x) * p.fx + (q.y - p.y) * p.fy);
      if (along > Math.hypot(q.x - p.x, q.y - p.y) * 0.65) link(...step);
      else across.push(step);
    }
  }
  across.forEach((step) => link(...step));

  const near = createBucket(pitch);
  nodes.forEach((n, i) => near.add(n.x, n.y, i));
  // Later passes reach further and squeeze tighter, for the last few islands
  for (const [reach, room, fork] of [
    [2.2, 0.62, 0.45],
    [3.5, 0.62, 0.45],
    [3.5, 0.45, 0.65],
  ]) {
    const joins: { a: number; b: number; cost: number }[] = [];
    nodes.forEach((p, a) => {
      for (const b of near.near(p.x, p.y, pitch * reach)) {
        const q = nodes[b];
        const length = Math.hypot(q.x - p.x, q.y - p.y);
        if (b <= a || length > pitch * reach || find(a) === find(b)) continue;
        const ends = (ways[a].length < 2 ? 1 : 0) + (ways[b].length < 2 ? 1 : 0);
        joins.push({ a, b, cost: (p.id === q.id ? 0 : 10) + (3 * length) / pitch - ends });
      }
    });
    joins.sort((a, b) => a.cost - b.cost);
    joins.forEach(({ a, b }) => link(a, b, room, fork));
  }

  const sizes = new Map<number, number>();
  nodes.forEach((_, i) => sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1));
  const [main] = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a));
  return ways.map((w, i) =>
    find(i) === main ? w.sort((b, c) => angle(i, b) - angle(i, c)) : []
  );
}

/** Every segment of a closed line that crosses another, by its first point. */
function crossings(points: Sample[], pitch: number): number[] {
  const size = points.length;
  const near = createBucket(pitch * 2);
  const end = (i: number) => points[(i + 1) % size];
  points.forEach((p, i) => near.add((p.x + end(i).x) / 2, (p.y + end(i).y) / 2, i));
  return points.flatMap((p, i) => {
    const q = end(i);
    const reach = pitch * 2 + Math.hypot(q.x - p.x, q.y - p.y) / 2;
    const hit = near
      .near((p.x + q.x) / 2, (p.y + q.y) / 2, reach)
      .some((j) => {
        const apart = Math.min(Math.abs(i - j), size - Math.abs(i - j));
        return apart > 1 && crosses(p, q, points[j], end(j));
      });
    return hit ? [i] : [];
  });
}

/** The closed outline of the curved tree. */
function oneCurvedLine(field: Field, color: string): Line {
  const { pitch } = config;
  const tree = flowLattice(field, pitch * 2);
  const ways = curvedTree(tree, pitch * 2);
  const off = pitch / 2;

  const edges = ways.flatMap((w, a) => w.filter((b) => b > a).map((b) => [tree[a], tree[b]]));
  const edgesNear = createBucket(pitch * 2);
  edges.forEach(([p, q], i) => edgesNear.add((p.x + q.x) / 2, (p.y + q.y) / 2, i));

  // Rows are not evenly spaced where the flow fans out. A quarter of the way to
  // the next branch, seen from both, leaves the same gap inside and between.
  function offsetToward(node: LatticeNode, t: number): number {
    const far = pitch * 4;
    let gap = far;
    for (const turn of [-0.6, 0, 0.6]) {
      const dx = Math.cos(t + turn);
      const dy = Math.sin(t + turn);
      const from = { ...node, x: node.x + dx * 0.01, y: node.y + dy * 0.01 };
      const to = { ...node, x: node.x + dx * far, y: node.y + dy * far };
      for (const e of edgesNear.near(node.x + dx * far * 0.5, node.y + dy * far * 0.5, far)) {
        const [p, q] = edges[e];
        if (p === node || q === node || !crosses(from, to, p, q)) continue;
        const ex = q.x - p.x;
        const ey = q.y - p.y;
        const hit = ((p.x - node.x) * ey - (p.y - node.y) * ex) / (dx * ey - dy * ex);
        gap = Math.min(gap, hit);
      }
    }
    return gap === far ? off : Math.max(off * 0.8, Math.min(off * 1.7, gap / 4));
  }

  // How far the line keeps from each node, against the distance it would like
  const slack = tree.map(() => 1);

  // Keep the tree on one hand: arriving at a node, leave by the next branch
  // round. Each corner is passed on its bisector, each tip by two points.
  function outline(): { points: Sample[]; around: number[] } {
    const points: Sample[] = [];
    const around: number[] = [];
    const put = (n: number, t: number, distance: number) => {
      const x = tree[n].x + Math.cos(t) * distance * slack[n];
      const y = tree[n].y + Math.sin(t) * distance * slack[n];
      points.push({ ...tree[n], x, y, light: sample(field, x, y)?.light ?? tree[n].light });
      around.push(n);
    };
    const from = ways.findIndex((w) => w.length === 1);
    let a = from;
    let b = ways[from][0];
    do {
      const node = tree[b];
      const back = Math.atan2(tree[a].y - node.y, tree[a].x - node.x);
      const c = ways[b][(ways[b].indexOf(a) + 1) % ways[b].length];
      if (c === a) {
        put(b, back + Math.PI * 0.75, off * Math.SQRT2);
        put(b, back + Math.PI * 1.25, off * Math.SQRT2);
      } else {
        const on = Math.atan2(tree[c].y - node.y, tree[c].x - node.x);
        const sweep = (on - back + Math.PI * 2) % (Math.PI * 2);
        const t = back + sweep / 2;
        const straight = Math.abs(sweep - Math.PI) < 0.6;
        const corner = Math.min(off / Math.sin(sweep / 2), off * (sweep > Math.PI ? 1.42 : 3));
        put(b, t, straight ? offsetToward(node, t) : corner);
      }
      a = b;
      b = c;
    } while (a !== from || b !== ways[from][0]);
    return { points, around };
  }

  // Where the line would cross itself, draw it in closer to the tree. The tree
  // never crosses itself, so close enough to it neither does the line.
  let { points, around } = outline();
  for (let round = 0; round < 20; round++) {
    const tight = crossings(points, pitch);
    if (tight.length === 0) break;
    const tightened = new Set(
      tight.flatMap((i) => [around[i], around[(i + 1) % around.length]])
    );
    tightened.forEach((n) => (slack[n] *= 0.75));
    ({ points, around } = outline());
  }
  points.push(points[0]);

  // Two stretches can squeeze past each other where objects meet: thin the line
  // there so they never touch.
  const stretches = createBucket(pitch * 2);
  for (let i = 1; i < points.length; i++) {
    stretches.add((points[i - 1].x + points[i].x) / 2, (points[i - 1].y + points[i].y) / 2, i);
  }
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    for (const j of stretches.near((p.x + q.x) / 2, (p.y + q.y) / 2, pitch * 5)) {
      const apart = Math.min(Math.abs(i - j), points.length - 1 - Math.abs(i - j));
      if (apart < 3) continue;
      const room = gapBetween(p, q, points[j - 1], points[j]);
      if (room >= pitch) continue;
      p.room = Math.min(p.room ?? pitch, room);
      q.room = Math.min(q.room ?? pitch, room);
    }
  }
  return { nodes: points, color };
}

function weight({ light, room }: Sample): number {
  const shade = 1 - Math.pow(light, config.gamma);
  const full = config.pitch * (config.minWeight + (config.maxWeight - config.minWeight) * shade);
  return room === undefined ? full : Math.min(full, room * config.maxWeight);
}

/** A stroke through the nodes with rounded turns and the weight of each node. */
function drawLine(context: CanvasRenderingContext2D, { nodes, color }: Line) {
  context.strokeStyle = color;
  context.fillStyle = color;
  if (nodes.length === 1) {
    const [n] = nodes;
    context.beginPath();
    context.arc(n.x, n.y, weight(n) / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }

  let { x, y } = nodes[0];
  const to = (nx: number, ny: number, width: number) => {
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(nx, ny);
    context.stroke();
    x = nx;
    y = ny;
  };

  const pieces = 6;
  for (let i = 1; i < nodes.length - 1; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    const c = nodes[i + 1];
    const from = [(a.x + b.x) / 2, (a.y + b.y) / 2, (weight(a) + weight(b)) / 2];
    const until = [(b.x + c.x) / 2, (b.y + c.y) / 2, (weight(b) + weight(c)) / 2];
    const mid = [b.x, b.y, weight(b)];
    if (i === 1) to(from[0], from[1], from[2]);
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces;
      const [px, py, pw] = mid.map(
        (m, j) => (1 - t) * (1 - t) * from[j] + 2 * t * (1 - t) * m + t * t * until[j]
      );
      to(px, py, pw);
    }
  }
  const end = nodes[nodes.length - 1];
  to(end.x, end.y, weight(end));
}

export const sketch = ({ wrap, context, width, height, render, ...props }: SketchProps) => {
  const fieldRenderer = createFieldRenderer(width, height);

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      fieldRenderer.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  let lines: Line[] = [];
  let bg = '';

  function build() {
    Random.setSeed(config.paletteSeed);
    const palette = cuspPalette({
      hue: config.hue,
      angle: config.hueAngle,
      count: config.inks,
      saturation: config.saturation,
      coolWarm: config.coolWarm,
      ground: config.ground,
    });
    bg = palette.bg.css;
    const colors = palette.tiers[config.tier].map((swatch) => swatch.css);
    const ink = palette.tiers.high[0].css;

    Random.setSeed(config.seed);
    const field = fieldRenderer.render();
    if (config.lattice === 'one line') lines = [oneLine(field, ink)];
    else if (config.lattice === 'one curved line') lines = [oneCurvedLine(field, ink)];
    else if (config.lattice === 'flow') lines = runWalkers(flowLattice(field), colors);
    else lines = runWalkers(gridLattice(field), colors);
  }

  build();

  const pane = new Pane({ title: 'Nalee Flow Field' }) as any;
  pane.containerElem_.style.zIndex = 1;

  // refresh() fires a change event per control it moves; rebuild once, after
  let refreshing = false;
  function refreshPane() {
    refreshing = true;
    pane.refresh();
    refreshing = false;
  }

  pane
    .addBinding(config, 'lattice', {
      options: {
        'square grid': 'grid',
        curved: 'flow',
        'one line': 'one line',
        'one curved line': 'one curved line',
      },
    })
    .on('change', () => {
      if (refreshing) return;
      Object.assign(config, PRESETS[config.lattice]);
      refreshPane();
    });
  pane.addBinding(config, 'lightAngle', {
    label: 'light around',
    min: -Math.PI,
    max: Math.PI,
    step: 0.01,
  });
  pane.addBinding(config, 'lightHeight', { label: 'light height', min: 0.1, max: 3, step: 0.01 });
  pane.addBinding(config.hatchDir, 'x', { label: 'hatch axis tilt', min: -1, max: 1, step: 0.01 });
  pane.addBinding(config, 'pitch', { label: 'grid spacing', min: 3, max: 40, step: 0.5 });
  pane.addBinding(config, 'seed', { min: 1, max: 9999, step: 1 });
  pane.addButton({ title: 'Reset' }).on('click', () => {
    const { hatchDir, ...rest } = structuredClone(START);
    Object.assign(config, rest);
    Object.assign(config.hatchDir, hatchDir);
    refreshPane();
    build();
    render();
  });

  const colour = pane.addFolder({ title: 'Colour' });
  colour.addBinding(config, 'ground', { options: { light: 'light', dark: 'dark' } });
  colour.addBinding(config, 'hue', { min: 0, max: 360, step: 1 });
  colour.addBinding(config, 'hueAngle', { label: 'hue angle', min: 1, max: 180, step: 1 });
  colour.addBinding(config, 'inks', { min: 1, max: 6, step: 1 });
  colour.addBinding(config, 'tier', {
    label: 'contrast',
    options: { high: 'high', mid: 'mid', low: 'low' },
  });
  colour.addBinding(config, 'saturation', { min: 0, max: 1, step: 0.01 });
  colour.addBinding(config, 'coolWarm', { label: 'cool to warm', min: 0, max: 1, step: 0.01 });
  colour.addBinding(config, 'paletteSeed', { label: 'colour seed', min: 1, max: 999, step: 1 });

  const more = pane.addFolder({ title: 'More', expanded: false });
  more.addBinding(config, 'camAngle', {
    label: 'camera around',
    min: -Math.PI,
    max: Math.PI,
    step: 0.01,
  });
  more.addBinding(config.hatchDir, 'y', { label: 'hatch axis y', min: -1, max: 1, step: 0.01 });
  more.addBinding(config.hatchDir, 'z', { label: 'hatch axis z', min: -1, max: 1, step: 0.01 });
  more.addBinding(config, 'minWeight', { label: 'thinnest', min: 0.02, max: 0.9, step: 0.01 });
  more.addBinding(config, 'maxWeight', { label: 'thickest', min: 0.1, max: 0.95, step: 0.01 });
  more.addBinding(config, 'gamma', { min: 0.3, max: 4, step: 0.05 });
  more.addBinding(config, 'highlight', { min: 0.3, max: 1, step: 0.01 });
  more.addBinding(config, 'turnChance', { label: 'turn chance', min: 0, max: 0.5, step: 0.005 });
  more.addBinding(config, 'maxSteps', { label: 'max steps', min: 2, max: 2000, step: 1 });
  more.addBinding(config, 'minNodes', { label: 'min nodes', min: 1, max: 20, step: 1 });
  pane.on('change', (ev: { last: boolean }) => {
    if (!ev.last || refreshing) return;
    build();
    render();
  });

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = bg;
    context.fillRect(0, 0, width, height);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    lines.forEach((line) => drawLine(context, line));
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
