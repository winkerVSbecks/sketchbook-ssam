import { THICK } from './block';

export const BLOCKS = 7;
/** Samples of the lamp's view of the blinds. */
export const VIEW = [1280, 896] as const;

/** Places on the floor that pass their light on to the rest of the room. */
export const SPOTS = [10, 8] as const;

// The scene, in block widths: a closed, dark room whose far wall is the seven blocks, edge to edge.
// The lamp is outside. Nothing in the room is lit except by what comes through the gaps, straight
// or off the floor, and the air is hazy enough to show it.
const scene = /* wgsl */ `
struct Uniforms {
  size: vec2f,
  time: f32,
  haze: f32,
  lamp: vec4f,
  eye: vec4f,
  target_: vec4f,
  front: vec4f,
  back: vec4f,
  edge: vec4f,
  light: vec4f,
  room: vec4f,
  twist: array<vec4f, 2>,
  /** x: how rough everything is, from 0 to 1. */
  rough: vec4f,
  /** Each block's own faults: shift, lean, width, and where its wobble starts. */
  odd: array<vec4f, 7>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

const PI = 3.14159265;
const TALL = 7.3;
const PITCH = 1.5;
const HALF = 5.08;
const DEEP = 15.0;
/** The part of the blinds' own plane that the lamp's view covers. */
const VIEW_MIN = vec2f(-5.3, -0.2);
const VIEW_MAX = vec2f(5.3, 7.5);
const VIEW_SIZE = vec2f(${VIEW[0]}.0, ${VIEW[1]}.0);

fn box2(p: vec2f, b: vec2f) -> f32 {
  let d = abs(p) - b;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}

/** A point in a block's own turned section: x across its face, y through its thickness. */
fn untwist(p: vec3f, i: i32) -> vec2f {
  let twist = u.twist[i / 4][i % 4];
  let down = clamp(1.0 - p.y / TALL, 0.0, 1.0);
  let odd = u.odd[i];
  let turn = PI * max(0.0, down - (1.0 - twist)) + sin(p.y * 1.7 + odd.w) * sin(p.y * 0.6 + odd.w * 2.0) * 0.09 * u.rough.x;
  let x = p.x - (f32(i) - 3.0) * PITCH - odd.x - odd.y * (p.y / TALL - 0.5);
  let c = cos(turn);
  let s = sin(turn);
  return vec2f(x * c - p.z * s, x * s + p.z * c);
}

fn block(p: vec3f, i: i32) -> f32 {
  let d = box2(untwist(p, i), vec2f(0.5 + u.odd[i].z, ${THICK / 2}) - 0.012) - 0.012;
  let h = abs(p.y - TALL * 0.5) - TALL * 0.5;
  return min(max(d, h), 0.0) + length(max(vec2f(d, h), vec2f(0.0)));
}

fn nearest(x: f32) -> i32 { return clamp(i32(round(x / PITCH)) + 3, 0, ${BLOCKS - 1}); }

fn blocks(p: vec3f) -> f32 {
  let i = nearest(p.x);
  let side = select(-1, 1, p.x > (f32(i) - 3.0) * PITCH);
  return min(block(p, i), block(p, clamp(i + side, 0, ${BLOCKS - 1}))) * 0.88;
}

/** The room from inside. It runs on past the blinds, where it is never drawn. */
fn room(p: vec3f) -> f32 {
  return min(min(HALF - abs(p.x), p.y), min(TALL - p.y, DEEP - p.z));
}

fn map(p: vec3f) -> f32 { return min(blocks(p), room(p)); }

fn normal(p: vec3f) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0015;
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}
`;

const light = /* wgsl */ `
@group(0) @binding(1) var<storage, read> look: array<vec4f>;

/** How much of the lamp a point sees, and what its light has grazed on the way there. */
fn lit(p: vec3f) -> vec3f {
  let away = p - u.lamp.xyz;
  if (away.z <= 0.0) { return vec3f(1.0, 0.0, 0.0); }
  let on = u.lamp.xyz + away * (-u.lamp.z / away.z);
  let at = (on.xy - VIEW_MIN) / (VIEW_MAX - VIEW_MIN);
  if (any(at <= vec2f(0.002)) || any(at >= vec2f(0.998))) { return vec3f(0.0); }
  let g = at * VIEW_SIZE - 0.5;
  let c = vec2i(floor(g));
  let f = fract(g);
  let far = length(away) - 0.03;
  var sum = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let o = vec2i(k & 1, k >> 1);
    let w = mix(1.0 - f, f, vec2f(o));
    let q = clamp(c + o, vec2i(0), vec2i(VIEW_SIZE) - 1);
    let s = look[u32(q.y) * u32(VIEW_SIZE.x) + u32(q.x)];
    let seen = select(0.0, 1.0, far < s.x) * select(s.y, 1.0, p.z < -0.6);
    sum += w.x * w.y * vec3f(seen, s.zw * seen);
  }
  return sum;
}

/** The lamp's colour where it arrives, carrying some of what it grazed. */
fn arriving(p: vec3f) -> vec3f {
  let s = lit(p);
  let d = distance(p, u.lamp.xyz);
  let graze = s.yz / max(s.x, 1e-4);
  let much = clamp(graze.x + graze.y, 0.0, 1.0);
  let tint = (u.front.rgb * u.front.rgb * graze.x + u.back.rgb * u.back.rgb * graze.y) / max(graze.x + graze.y, 1e-4);
  let colour = mix(u.light.rgb, tint * 1.6, much * 0.85);
  return colour * s.x * 150.0 / (d * d);
}

fn hash(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn hash3(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

fn noise(x: vec3f) -> f32 {
  let i = floor(x);
  let f0 = fract(x);
  let f = f0 * f0 * (3.0 - 2.0 * f0);
  let o = vec2f(0.0, 1.0);
  return mix(
    mix(mix(hash3(i), hash3(i + o.yxx), f.x), mix(hash3(i + o.xyx), hash3(i + o.yyx), f.x), f.y),
    mix(mix(hash3(i + o.xxy), hash3(i + o.yxy), f.x), mix(hash3(i + o.xyy), hash3(i + o.yyy), f.x), f.y),
    f.z);
}

/** Air, thicker in some places than others; it drifts, and repeats once a loop. */
fn air(p: vec3f) -> f32 {
  let a = u.time * 2.0 * PI;
  let q = p * vec3f(0.5, 0.7, 0.5) + vec3f(cos(a), sin(a), sin(a)) * 0.5;
  let bent = q + (noise(q * 0.8 + 7.0) - 0.5) * 1.6;
  let n = 0.5 * noise(bent) + 0.3 * noise(bent * 2.3) + 0.2 * noise(bent * 5.1);
  return mix(1.0, 0.12 + 5.5 * n * n * n + 0.35 * n, u.rough.x);
}
`;

// The lamp looks first. One ray for every place it can look, through the window: how far it gets,
// how narrowly it passes a block, and which side of the block it grazes on the way.
export const lookWgsl = /* wgsl */ `
${scene}
@group(0) @binding(1) var<storage, read_write> look: array<vec4f>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (f32(id.x) >= VIEW_SIZE.x || f32(id.y) >= VIEW_SIZE.y) { return; }
  let at = mix(VIEW_MIN, VIEW_MAX, (vec2f(id.xy) + 0.5) / VIEW_SIZE);
  let away = vec3f(at, 0.0) - u.lamp.xyz;
  let far = length(away);
  let rd = away / far;
  // Only the slab of air the window stands in can hold anything back.
  var t = (-0.62 - u.lamp.z) / rd.z;
  let end = (0.62 - u.lamp.z) / rd.z;
  var open = 1.0;
  var reach = 1e5;
  var graze = vec2f(0.0);
  for (var i = 0; i < 80; i++) {
    let p = u.lamp.xyz + rd * t;
    let b = blocks(p);
    let d = max(b, 0.0);
    if (d < 0.002) { reach = t; open = 0.0; break; }
    open = min(open, d * 24.0);
    let through = untwist(p, nearest(p.x)).y;
    let near = exp(-b * 9.0) * 0.12;
    graze += select(vec2f(near, 0.0), vec2f(0.0, near), through < 0.0);
    t += clamp(d, 0.008, 0.2);
    if (t > end) { break; }
  }
  // Floor, ceiling and side walls close the room: no light comes round the blinds.
  if (abs(at.x) > HALF || at.y < 0.0 || at.y > TALL) { reach = 0.0; open = 0.0; }
  look[id.y * u32(VIEW_SIZE.x) + id.x] = vec4f(reach, smoothstep(0.0, 1.0, open), min(graze, vec2f(1.0)));
}
`;

// Then the floor: what lands on each patch of it goes on to light the walls and the blocks.
export const spotsWgsl = /* wgsl */ `
${scene}
${light}
@group(0) @binding(2) var<storage, read_write> spots: array<vec4f>;

@compute @workgroup_size(1)
fn main(@builtin(global_invocation_id) id: vec3u) {
  var sum = vec3f(0.0);
  for (var i = 0; i < 64; i++) {
    let in_ = (vec2f(id.xy) + (vec2f(f32(i % 8), f32(i / 8)) + 0.5) / 8.0) / vec2f(${SPOTS[0]}.0, ${SPOTS[1]}.0);
    let p = vec3f((in_.x * 2.0 - 1.0) * HALF, 0.02, in_.y * DEEP);
    sum += arriving(p) * max(normalize(u.lamp.xyz - p).y, 0.0);
  }
  spots[id.y * ${SPOTS[0]}u + id.x] = vec4f(sum / 64.0, 1.0);
}
`;

export const drawWgsl = /* wgsl */ `
${scene}
${light}
@group(0) @binding(2) var<storage, read> spots: array<vec4f>;

/** Light that reaches a point off the floor. */
fn bounced(p: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  let area = 2.0 * HALF * DEEP / ${SPOTS[0] * SPOTS[1]}.0;
  for (var i = 0; i < ${SPOTS[0] * SPOTS[1]}; i++) {
    let at = (vec2f(f32(i % ${SPOTS[0]}), f32(i / ${SPOTS[0]})) + 0.5) / vec2f(${SPOTS[0]}.0, ${SPOTS[1]}.0);
    let to = vec3f((at.x * 2.0 - 1.0) * HALF, 0.0, at.y * DEEP) - p;
    let d2 = dot(to, to);
    let w = to / sqrt(d2);
    // What has bounced more than once comes weakly from everywhere, most of all from the room behind.
    sum += spots[i].rgb * (max(dot(n, w), 0.0) * max(-w.y, 0.0) / (d2 + 1.0) + 0.0012 + 0.007 * max(n.z, 0.0));
  }
  return sum * u.room.rgb * area / PI;
}

/** Uneven plaster: how a surface differs from flat paint. */
fn worn(p: vec3f) -> f32 {
  return 0.45 * noise(p * 0.9) + 0.3 * noise(p * vec3f(3.1, 1.3, 3.1)) + 0.25 * noise(p * 11.0);
}

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** What is out there behind the window. */
fn outside(rd: vec3f) -> vec3f {
  let to = normalize(u.lamp.xyz - u.eye.xyz);
  let c = max(dot(rd, to), 0.0);
  return u.light.rgb * (0.012 + 0.5 * pow(c, 30.0) + 14.0 * pow(c, 1400.0)) + u.front.rgb * 0.10 * pow(c, 4.0);
}

@fragment
fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let uv = vec2f(at.x * 2.0 - u.size.x, u.size.y - at.y * 2.0) / u.size.y;
  let eye = u.eye.xyz;
  let w = normalize(u.target_.xyz - eye);
  let r = normalize(cross(w, vec3f(0.0, 1.0, 0.0)));
  let rd = normalize(uv.x * r + uv.y * cross(r, w) + u.target_.w * w);

  var t = 0.0;
  var hit = false;
  for (var i = 0; i < 140; i++) {
    let d = map(eye + rd * t);
    if (d < 0.0008 * t) { hit = true; break; }
    t += d;
    if (t > 40.0) { break; }
  }

  var colour = outside(rd);
  let p = eye + rd * t;
  if (hit && p.z > -0.6) {
    var n = normal(p);
    let to = normalize(u.lamp.xyz - p);
    let rough = u.rough.x;
    var paint = u.room.rgb;
    var shiny = 0.0;
    var grain = p;
    if (blocks(p) < room(p)) {
      let i = nearest(p.x);
      let q = untwist(p, i);
      let side = abs(q) - vec2f(0.5 + u.odd[i].z, ${THICK / 2});
      paint = select(select(u.back.rgb, u.front.rgb, q.y > 0.0), u.edge.rgb, side.x > side.y);
      shiny = 1.0;
      // The marks belong to the block and turn with it.
      grain = vec3f(q.x * 2.0 + f32(i) * 9.0, p.y * 0.6, q.y * 2.0);
    }
    let e = vec2f(0.03, 0.0);
    let bump = vec3f(worn(grain + e.xyy), worn(grain + e.yxy), worn(grain + e.yyx)) - worn(grain);
    n = normalize(n - bump * 1.6 * rough);
    paint *= mix(1.0, 0.45 + 1.1 * worn(grain + 31.0), rough);
    let got = arriving(p + n * 0.02);
    let sun = got * max(dot(n, to), 0.0);
    let shine = pow(max(dot(reflect(rd, n), to), 0.0), 40.0) * 0.25 * shiny;
    colour = paint * (sun * 0.75 + bounced(p, n) * u.lamp.w) + got * shine;
  } else {
    t = min(t, 40.0);
  }

  // The light in the air between here and there.
  let steps = 110;
  let last = min(t, select(t, (-0.6 - eye.z) / rd.z, rd.z < 0.0));
  let dt = last / f32(steps);
  let jitter = fract(52.9829189 * fract(dot(at.xy, vec2f(0.06711056, 0.00583715))));
  var seen = 1.0;
  var haze = vec3f(0.0);
  for (var i = 0; i < steps; i++) {
    let q = eye + rd * (dt * (f32(i) + jitter));
    // Thickest by the window, so each shaft can be told from the next.
    let thick = air(q) * u.haze * exp(-max(q.z, 0.0) * u.eye.w);
    let l = arriving(q);
    if (l.x + l.y > 0.0) {
      let c = dot(rd, normalize(u.lamp.xyz - q));
      let forward = 0.12 + 0.5 * 0.51 / pow(1.49 - 1.4 * c, 1.5);
      haze += seen * l * thick * forward * dt;
    }
    seen *= exp(-thick * dt * 0.35);
  }
  // Thin light sinks into the dark and thick light burns, as film would have it.
  let much = max(haze.r, max(haze.g, haze.b));
  haze *= much / (much + 0.3);
  colour = colour * seen + haze;

  colour = 1.0 - exp(-colour * u.light.w);
  colour = pow(colour, vec3f(1.0 / 2.2));
  // Film grain: two sizes, strongest in the middle tones.
  let shift = floor(u.time * 288.0) * vec2f(17.3, 31.7);
  let fine = hash(at.xy + shift) + hash(at.xy + shift + 57.0) - 1.0;
  let coarse = noise(vec3f(at.xy * 0.55 + shift, 3.0)) - 0.5;
  let tone = dot(colour, vec3f(0.3, 0.6, 0.1));
  colour += (fine * 0.09 + coarse * 0.12) * (0.25 + 2.2 * tone * (1.0 - tone)) * u.rough.x + (hash(at.xy) - 0.5) / 255.0;
  return vec4f(colour, 1.0);
}
`;
