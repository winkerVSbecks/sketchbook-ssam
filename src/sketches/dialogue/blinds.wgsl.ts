import { THICK } from './block';

export const BLOCKS = 7;
/** Samples of the lamp's view of the blinds. */
export const VIEW = [1280, 896] as const;

// The scene, in block widths: seven blocks hang in a window, a lamp stands behind them, and the
// viewer is in the room in front, where the air is hazy enough to show the light.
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
};
@group(0) @binding(0) var<uniform> u: Uniforms;

const PI = 3.14159265;
const TALL = 7.3;
const PITCH = 1.5;
const HALF_ROW = 5.55;
const FLOOR = -0.35;
const HEAD = 7.5;
const WALL = 0.5;
/** The part of the blinds' own plane that the lamp's view covers. */
const VIEW_MIN = vec2f(-6.4, -1.4);
const VIEW_MAX = vec2f(6.4, 8.6);
const VIEW_SIZE = vec2f(${VIEW[0]}.0, ${VIEW[1]}.0);

fn box2(p: vec2f, b: vec2f) -> f32 {
  let d = abs(p) - b;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}

/** A point in a block's own turned section: x across its face, y through its thickness. */
fn untwist(p: vec3f, i: i32) -> vec2f {
  let twist = u.twist[i / 4][i % 4];
  let down = clamp(1.0 - p.y / TALL, 0.0, 1.0);
  let turn = PI * max(0.0, down - (1.0 - twist));
  let x = p.x - (f32(i) - 3.0) * PITCH;
  let c = cos(turn);
  let s = sin(turn);
  return vec2f(x * c - p.z * s, x * s + p.z * c);
}

fn block(p: vec3f, i: i32) -> f32 {
  let d = box2(untwist(p, i), vec2f(0.5, ${THICK / 2}) - 0.012) - 0.012;
  let h = abs(p.y - TALL * 0.5) - TALL * 0.5;
  return min(max(d, h), 0.0) + length(max(vec2f(d, h), vec2f(0.0)));
}

fn nearest(x: f32) -> i32 { return clamp(i32(round(x / PITCH)) + 3, 0, ${BLOCKS - 1}); }

fn blocks(p: vec3f) -> f32 {
  let i = nearest(p.x);
  let side = select(-1, 1, p.x > (f32(i) - 3.0) * PITCH);
  return min(block(p, i), block(p, clamp(i + side, 0, ${BLOCKS - 1}))) * 0.92;
}

/** The wall round the window, and the floor. */
fn room(p: vec3f) -> f32 {
  let opening = box2(p.xy - vec2f(0.0, (HEAD + FLOOR) * 0.5 - 1.0), vec2f(HALF_ROW, (HEAD - FLOOR) * 0.5 + 1.0));
  return min(max(abs(p.z) - WALL, -opening), p.y - FLOOR);
}

fn map(p: vec3f) -> f32 { return min(blocks(p), room(p)); }

fn normal(p: vec3f) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0015;
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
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
    let opening = box2(p.xy - vec2f(0.0, (HEAD + FLOOR) * 0.5 - 1.0), vec2f(HALF_ROW, (HEAD - FLOOR) * 0.5 + 1.0));
    let d = min(b, max(abs(p.z) - WALL, -opening));
    if (d < 0.002) { reach = t; open = 0.0; break; }
    open = min(open, d * 45.0);
    let through = untwist(p, nearest(p.x)).y;
    let near = exp(-b * 9.0) * 0.12;
    graze += select(vec2f(near, 0.0), vec2f(0.0, near), through < 0.0);
    t += clamp(d, 0.008, 0.2);
    if (t > end) { break; }
  }
  look[id.y * u32(VIEW_SIZE.x) + id.x] = vec4f(reach, smoothstep(0.0, 1.0, open), min(graze, vec2f(1.0)));
}
`;

export const drawWgsl = /* wgsl */ `
${scene}
@group(0) @binding(1) var<storage, read> look: array<vec4f>;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** How much of the lamp a point sees, and what its light has grazed on the way there. */
fn lit(p: vec3f) -> vec3f {
  let away = p - u.lamp.xyz;
  if (away.z <= 0.0) { return vec3f(1.0, 0.0, 0.0); }
  let on = u.lamp.xyz + away * (-u.lamp.z / away.z);
  let at = (on.xy - VIEW_MIN) / (VIEW_MAX - VIEW_MIN);
  if (any(at <= vec2f(0.002)) || any(at >= vec2f(0.998))) { return vec3f(select(0.0, 1.0, p.z < -WALL), 0.0, 0.0); }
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

/** Air, thicker in some places than others; it repeats once a loop. */
fn air(p: vec3f) -> f32 {
  let a = u.time * 2.0 * PI;
  let q = p * vec3f(0.45, 0.6, 0.45) + vec3f(cos(a), sin(a), sin(a)) * 0.35;
  return mix(1.0, 0.35 + 1.3 * (0.65 * noise(q) + 0.35 * noise(q * 2.3)), 0.7);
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
  if (hit && p.z > -WALL - 0.3) {
    let n = normal(p);
    let to = normalize(u.lamp.xyz - p);
    var paint = u.room.rgb;
    var through = 0.0;
    if (blocks(p) < room(p)) {
      let i = nearest(p.x);
      let q = untwist(p, i);
      let side = abs(q) - vec2f(0.5, ${THICK / 2});
      paint = select(select(u.back.rgb, u.front.rgb, q.y > 0.0), u.edge.rgb, side.x > side.y);
      through = 1.0;
    }
    // The room side of the wall faces away from the lamp; its rim would catch a stray line.
    let rim = through < 0.5 && p.y > FLOOR + 0.05 && p.z > WALL - 0.04;
    let sun = select(arriving(p + n * 0.02) * max(dot(n, to), 0.0), vec3f(0.0), rim);
    // The haze itself lights the room a little, most of all near the window.
    let glow = u.light.rgb * 0.05 + u.front.rgb * 0.05;
    let fill = glow * (0.55 + 0.45 * n.y) * exp(-max(p.z, 0.0) * 0.06) + u.back.rgb * 0.05 * max(-n.z, 0.0);
    let shine = pow(max(dot(reflect(rd, n), to), 0.0), 40.0) * 0.25 * through;
    colour = paint * (sun * 0.75 + fill * mix(1.2, 4.0, through)) + arriving(p + n * 0.02) * shine;
  } else {
    t = min(t, 40.0);
  }

  // The light in the air between here and there.
  let steps = 110;
  let last = min(t, select(t, (-WALL - eye.z) / rd.z, rd.z < 0.0));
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
  colour += (hash(at.xy + u.time * 977.0) - 0.5) * 0.022;
  return vec4f(colour, 1.0);
}
`;
