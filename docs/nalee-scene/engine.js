/*
 * The nalee flow field sketch (src/sketches/sdf-hatch/flow-field-nalee.ts in
 * sketchbook-ssam, pull request 18) with its types stripped. Changes for this
 * page: walkers keep a log of each step, weight() can be held constant, and
 * the settings are those of the four-ink square grid render.
 */
const config = {
  seed: 5,
  lattice: 'grid',
  pitch: 10,
  minWeight: 0.12,
  maxWeight: 0.82,
  gamma: 1.4,
  highlight: 0.95,
  turnChance: 0.02,
  maxSteps: 400,
  minNodes: 3,
  inks: 4,
  hatchDir: { x: 0.35, y: 1, z: 0.25 },
  lightAngle: 0.7,
  lightHeight: 0.9,
  camAngle: 0.35,
};
const PAPER = '#efedf6';
const INKS = ['#a75154', '#d1517a', '#4982cf', '#d2515e'];
const ONE_INK = '#435060';
let weightOverride = 0;

// canvas-sketch-util/random, reduced to what the sketch calls. The generator is
// ARC4 from seed-random (MIT, David Bau), so a seed gives the sketch's numbers.
const Random = (() => {
  let next;
  function arc4(seed) {
    const str = seed + '\0';
    const key = [];
    let smear = 0;
    for (let j = 0; j < str.length; j++)
      key[j & 255] = 255 & ((smear ^= key[j & 255] * 19) + str.charCodeAt(j));
    const s = Array.from({ length: 256 }, (_, i) => i);
    let i = 0;
    let j = 0;
    for (let k = 0; k < 256; k++) {
      const t = s[k];
      j = 255 & (j + key[k % key.length] + t);
      s[k] = s[j];
      s[j] = t;
    }
    j = 0;
    const g = (count) => {
      let r = 0;
      while (count--) {
        i = 255 & (i + 1);
        const t = s[i];
        j = 255 & (j + t);
        s[i] = s[j];
        s[j] = t;
        r = r * 256 + s[255 & (s[i] + t)];
      }
      return r;
    };
    g(256);
    return () => {
      let n = g(6);
      let d = 256 ** 6;
      let x = 0;
      while (n < 2 ** 52) {
        n = (n + x) * 256;
        d *= 256;
        x = g(1);
      }
      while (n >= 2 ** 53) {
        n /= 2;
        d /= 2;
        x >>>= 1;
      }
      return (n + x) / d;
    };
  }
  return {
    // 255 draws go to the library's noise table, the rest to the sketch's paper and inks
    setSeed(seed, paletteDraws) {
      next = arc4(seed);
      for (let k = 0; k < 255 + paletteDraws; k++) next();
    },
    value: () => next(),
    chance: (n) => next() < n,
    pick: (a) => a[Math.floor(next() * a.length)],
    shuffle(a) {
      const r = a.slice();
      let len = r.length;
      while (len) {
        const k = Math.floor(next() * len--);
        [r[len], r[k]] = [r[k], r[len]];
      }
      return r;
    },
  };
})();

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
function compileShader(gl, type, source) {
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
function createFieldRenderer(w, h) {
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
  const gl = ctx;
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
  const uniform = (name) => gl.getUniformLocation(program, name);
  function render() {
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
    const field = {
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
function sample(field, x, y) {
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
  const lerp2 = (a) =>
    (a[i00] * (1 - tx) + a[i10] * tx) * (1 - ty) + (a[i01] * (1 - tx) + a[i11] * tx) * ty;
  const fx = lerp2(field.fx);
  const fy = lerp2(field.fy);
  const len = Math.hypot(fx, fy);
  if (len < 0.5) return null;
  return { x, y, fx: fx / len, fy: fy / len, light: lerp2(field.light), id };
}
function createBucket(cell) {
  const cells = new Map();
  return {
    add(x, y, i) {
      const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
    },
    near(x, y, r) {
      const found = [];
      for (let row = Math.floor((y - r) / cell); row <= Math.floor((y + r) / cell); row++) {
        for (let col = Math.floor((x - r) / cell); col <= Math.floor((x + r) / cell); col++) {
          found.push(...(cells.get(`${col},${row}`) ?? []));
        }
      }
      return found;
    },
  };
}
function lit(field, x, y) {
  const s = sample(field, x, y);
  return s && s.light <= config.highlight ? s : null;
}
/**
 * Jobard & Lefer's evenly-spaced streamlines at one constant separation, each
 * resampled to one point per pitch. See flow-field for the tone-driven version.
 */
function traceRows(field) {
  const { pitch } = config;
  const h = 1.5;
  const near = createBucket(pitch);
  const points = [];
  function occupied(x, y, r, row = -1, arc = 0) {
    return near.near(x, y, r).some((i) => {
      const p = points[i];
      if (p.row === row && Math.abs(p.arc - arc) < 3 * pitch) return false;
      return Math.hypot(p.x - x, p.y - y) < r;
    });
  }
  function step(s, dir, id) {
    const mid = lit(field, s.x + s.fx * dir * h * 0.5, s.y + s.fy * dir * h * 0.5);
    if (!mid || mid.id !== id) return null;
    const next = lit(field, s.x + mid.fx * dir * h, s.y + mid.fy * dir * h);
    return next && next.id === id ? next : null;
  }
  const rows = [];
  function trace(x, y) {
    const seed = lit(field, x, y);
    if (!seed || occupied(x, y, pitch * 0.98)) return false;
    const row = rows.length;
    const own = [{ s: seed, arc: 0 }];
    for (const dir of [1, -1]) {
      let s = seed;
      for (let n = 1; n < 4000; n++) {
        const next = step(s, dir, seed.id);
        const arc = dir * n * h;
        if (!next || occupied(next.x, next.y, pitch * 0.8, row, arc)) break;
        // a row that comes back round to its own start closes there
        if (
          own.some(
            (o) =>
              Math.abs(o.arc - arc) >= 3 * pitch &&
              Math.hypot(o.s.x - next.x, o.s.y - next.y) < pitch * 0.8,
          )
        )
          break;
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
  const seeds = [];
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
function crosses(a, b, c, d) {
  const side = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
function flowLattice(field) {
  const { pitch } = config;
  const nodes = [];
  const edges = [];
  const nodesNear = createBucket(pitch);
  const edgesNear = createBucket(pitch);
  function connect(a, b) {
    nodes[a].ways.push(b);
    nodes[b].ways.push(a);
    edgesNear.add((nodes[a].x + nodes[b].x) / 2, (nodes[a].y + nodes[b].y) / 2, edges.length);
    edges.push([a, b]);
  }
  const rowOf = [];
  traceRows(field).forEach((row, r) => {
    row.forEach((s, i) => {
      const n = nodes.length;
      nodes.push({ ...s, ways: [], taken: false });
      rowOf.push(r);
      nodesNear.add(s.x, s.y, n);
      if (i > 0) connect(n - 1, n);
    });
  });
  // Rungs, shortest first, each kept only if it crosses nothing kept before it
  const rungs = [];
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
function litBeside(field, x, y) {
  for (const [dx, dy] of [
    [0, 0],
    [2, 0],
    [-2, 0],
    [0, 2],
    [0, -2],
  ]) {
    const s = sample(field, x + dx, y + dy);
    if (s) return s.light <= config.highlight ? { ...s, x, y } : null;
  }
  return null;
}
function gridLattice(field, pitch = config.pitch, read = lit) {
  const cols = Math.floor(field.w / pitch);
  const nodes = [];
  const at = new Map();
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
function walk(nodes, start, heading, log) {
  const path = [];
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
    const seen = {
      from: node,
      want: [wantX, wantY],
      drift: [driftX, driftY],
      free: free.map((f) => f.next),
      arrow: heading,
    };
    if (free.length === 0) {
      log?.push({ ...seen, kind: 'end' });
      break;
    }
    let onward = free.filter((f) => f.ahead > (config.lattice === 'flow' ? 0.65 : 0.05));
    const sideways = free.filter((f) => !onward.includes(f));
    let kind = onward.length > 0 ? 'on' : 'turn';
    if (sideways.length > 0 && Random.chance(config.turnChance)) {
      if (kind === 'on') kind = 'whim';
      onward = [];
    }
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
    log?.push({ ...seen, kind, to: node });
  }
  return path;
}
function runWalkers(nodes, colors) {
  const lines = [];
  for (const start of Random.shuffle(nodes.slice())) {
    if (start.taken) continue;
    start.taken = true;
    const logA = [];
    const logB = [];
    const ahead = walk(nodes, start, 1, logA);
    const behind = walk(nodes, start, -1, logB);
    const path = [...behind.reverse(), start, ...ahead];
    if (path.length < config.minNodes) continue;
    lines.push({ nodes: path, color: Random.pick(colors), start: behind.length, logA, logB });
  }
  return lines;
}
/** Join the walkers' paths into one tree: Kruskal, with their steps already in. */
function joinPaths(blocks, pitch) {
  const parent = blocks.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const tree = [];
  const link = (a, b) => {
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
      const a = index.get(path[i - 1]);
      const b = index.get(path[i]);
      degree[a]++;
      degree[b]++;
      link(a, b);
    }
  }
  // Joins cheapest first: the end of one path to another, then side to side,
  // and from one object to the next only where there is no other way.
  const near = createBucket(pitch);
  blocks.forEach((b, i) => near.add(b.x, b.y, i));
  const joins = [];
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
  const sizes = new Map();
  blocks.forEach((_, i) => sizes.set(find(i), (sizes.get(find(i)) ?? 0) + 1));
  const [main] = [...sizes].reduce((a, b) => (b[1] > a[1] ? b : a));
  return tree.filter(([a]) => find(a) === main);
}
/** The closed line round the outside of the tree, through four nodes a block. */
function oneLine(field, color) {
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
  const next = new Map();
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
  const nodes = [];
  let at = start;
  do {
    const block = blocks[Math.floor(at / 4)];
    const [cx, cy] = corners[at % 4];
    const x = block.x + cx * pitch;
    const y = block.y + cy * pitch;
    nodes.push({ ...block, x, y, light: sample(field, x, y)?.light ?? block.light });
    at = next.get(at);
  } while (at !== start);
  if (nodes.length !== next.size) throw new Error('one line: the loop missed some nodes');
  nodes.push(nodes[0]);
  return { nodes, color };
}
function weight(light) {
  if (weightOverride) return weightOverride;
  const shade = 1 - Math.pow(light, config.gamma);
  return config.pitch * (config.minWeight + (config.maxWeight - config.minWeight) * shade);
}
/** A stroke through the nodes with rounded turns and the weight of each node. */
function drawLine(context, { nodes, color }) {
  context.strokeStyle = color;
  context.fillStyle = color;
  if (nodes.length === 1) {
    const [n] = nodes;
    context.beginPath();
    context.arc(n.x, n.y, weight(n.light) / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  let { x, y } = nodes[0];
  const to = (nx, ny, width) => {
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
    const from = [(a.x + b.x) / 2, (a.y + b.y) / 2, (weight(a.light) + weight(b.light)) / 2];
    const until = [(b.x + c.x) / 2, (b.y + c.y) / 2, (weight(b.light) + weight(c.light)) / 2];
    const mid = [b.x, b.y, weight(b.light)];
    if (i === 1) to(from[0], from[1], from[2]);
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces;
      const [px, py, pw] = mid.map(
        (m, j) => (1 - t) * (1 - t) * from[j] + 2 * t * (1 - t) * m + t * t * until[j],
      );
      to(px, py, pw);
    }
  }
  const end = nodes[nodes.length - 1];
  to(end.x, end.y, weight(end.light));
}

function buildLines(field) {
  if (config.lattice === 'one line') {
    Random.setSeed(config.seed, 1 + 1);
    return { nodes: [], lines: [oneLine(field, ONE_INK)] };
  }
  Random.setSeed(config.seed, 41);
  const nodes = config.lattice === 'flow' ? flowLattice(field) : gridLattice(field);
  return { nodes, lines: runWalkers(nodes, INKS) };
}
