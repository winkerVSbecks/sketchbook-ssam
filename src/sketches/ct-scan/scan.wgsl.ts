import { anatomyWgsl } from './anatomy.wgsl';
import type { Fruit } from './anatomy.wgsl';

/** Half the width of the scanned box. Every fruit fits inside. */
const REACH = 1.25;

const uniforms = /* wgsl */ `
struct Uniforms {
  size: vec2f,
  specimen: f32,
  /** 1 shows the fruit under the cut, 0 the slice on its own. */
  body: f32,
  /** Where the eye is, and how long the lens. */
  eye: vec3f,
  lens: f32,
  /** How far the fruit leans over before it is sliced. */
  lean: vec2f,
  view: u32,
  steps: f32,
  /** Height of the cut, and for a stack: how many slices, the gap between, and where they start. */
  cut: f32,
  count: f32,
  gap: f32,
  shift: f32,
  flesh: f32,
  surface: f32,
  seeds: f32,
  ghost: f32,
  low: f32,
  high: f32,
  grain: f32,
  rings: f32,
  exposure: f32,
  voxels: f32,
  /** Which way is right for the eye, level with the floor. */
  aside: vec2f,
  /** Black to white, or whatever stands in for them. */
  ramp: array<vec4f, 8>,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
const REACH = ${REACH};
`;

/** The scan itself: ask the distance fields what is in every voxel. */
export const scanWgsl = (fruit: Fruit) => /* wgsl */ `
${uniforms}
${anatomyWgsl(fruit)}
struct Slab { from_: u32 };
@group(0) @binding(1) var<uniform> slab: Slab;
@group(0) @binding(2) var raw: texture_storage_3d<r32float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let at = id + vec3u(0u, 0u, slab.from_);
  if (f32(at.z) >= u.voxels) { return; }
  specimen = u.specimen;
  soft = 1.6 * REACH / u.voxels;
  let p = ((vec3f(at) + 0.5) / u.voxels * 2.0 - 1.0) * REACH;
  textureStore(raw, at, vec4f(anatomy(p), 0.0, 0.0, 0.0));
}
`;

/** Which way the density rises at every voxel, and how fast. That is what light falls on. */
export const slopeWgsl = /* wgsl */ `
@group(0) @binding(0) var raw: texture_3d<f32>;
@group(0) @binding(1) var volume: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3i(textureDimensions(raw));
  let at = vec3i(id);
  var slope = vec3f(0.0);
  for (var n = 0; n < 27; n++) {
    let o = vec3i(n % 3, (n / 3) % 3, n / 9) - 1;
    let v = textureLoad(raw, clamp(at + o, vec3i(0), size - 1), 0).x;
    let w = vec3f(2.0) - abs(vec3f(o));
    slope += v * vec3f(o) * vec3f(w.y * w.z, w.x * w.z, w.x * w.y);
  }
  textureStore(volume, at, vec4f(slope / 32.0, textureLoad(raw, at, 0).x));
}
`;

export const drawWgsl = (fruit: Fruit) => /* wgsl */ `
${uniforms}
${anatomyWgsl(fruit)}
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var linear_: sampler;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

/** From the scanner's upright frame to the fruit's own, where the stem is up. */
fn toFruit(p: vec3f) -> vec3f {
  return vec3f(p.x * u.lean.x + p.y * u.lean.y, -p.x * u.lean.y + p.y * u.lean.x, p.z);
}
fn fromFruit(p: vec3f) -> vec3f {
  return vec3f(p.x * u.lean.x - p.y * u.lean.y, p.x * u.lean.y + p.y * u.lean.x, p.z);
}
fn ramp(v: f32) -> vec3f {
  let x = clamp(v, 0.0, 1.0) * 7.0;
  let i = u32(min(x, 6.0));
  return mix(u.ramp[i].rgb, u.ramp[i + 1u].rgb, x - f32(i));
}
/** Radiologists call this the window: the range of densities that gets the whole range of tones. */
fn window(v: f32) -> f32 { return (v - u.low) / (u.high - u.low); }

/** What the detector adds: speckle, and rings about the axis the fruit was turned on. */
fn faults(p: vec3f) -> f32 {
  let speck = noise(p * 190.0) + noise(p * 97.0 + 31.0) - 1.0;
  let ring = noise(vec3f(length(p.xz) * 75.0, 3.0, floor(p.y * 9.0)));
  return speck * 0.2 * u.grain + (ring * ring - 0.33) * 0.09 * u.rings;
}
/** One point on a slice, read from the distance fields and not from the voxels, so it stays sharp. */
fn section(p: vec3f) -> vec4f {
  let v = anatomy(toFruit(p));
  let there = smoothstep(0.04, 0.16, v);
  return vec4f(ramp(window(v + faults(p) * there)), there);
}

fn look(p: vec3f) -> vec4f {
  return textureSampleLevel(volume, linear_, toFruit(p) / REACH * 0.5 + 0.5, 0.0);
}

struct Light { colour: vec3f, through: f32 };

/** Follow a ray between two depths, adding up what it meets. */
fn march(ro: vec3f, rd: vec3f, t0: f32, t1: f32, dither: f32, ghostly: bool, in_: Light) -> Light {
  var light = in_;
  let dt = 2.0 * REACH / u.steps;
  let right = vec3f(u.aside.x, 0.0, u.aside.y);
  let from_ = normalize(right * -0.75 + vec3f(0.0, 0.85, 0.0) - rd * 0.55);
  for (var t = t0 + dither * dt; t < t1; t += dt) {
    let s = look(ro + rd * t);
    let step_ = min(dt, t1 - t + dt * dither);
    let rise = length(s.xyz);
    if (s.a < 0.03 && rise < 0.004) { continue; }
    let n = -s.xyz / max(rise, 1e-4);
    let normal = fromFruit(n);
    let facing_ = abs(dot(normal, rd));
    if (ghostly) {
      let edge = rise * pow(1.0 - facing_, 2.0) * 9.0 + smoothstep(0.72, 0.9, s.a) * 0.5;
      light.colour += light.through * ramp(0.75) * edge * u.ghost * step_;
      continue;
    }
    let body = smoothstep(0.08, 0.3, s.a) * u.flesh;
    let edge = rise * u.surface * 60.0;
    let hard = smoothstep(0.66, 0.86, s.a) * u.seeds * 60.0;
    let alpha = 1.0 - exp(-(body + edge + hard) * step_);
    let lit = 0.14 + 1.7 * max(dot(normal, from_), 0.0) + 0.35 * pow(1.0 - facing_, 3.0);
    let shine = pow(max(dot(normal, normalize(from_ - rd)), 0.0), 28.0) * 0.3;
    let lift = mix(1.0, lit, smoothstep(0.01, 0.06, rise));
    light.colour += light.through * alpha * (ramp(window(s.a)) * lift + shine * ramp(1.0));
    light.through *= 1.0 - alpha;
    if (light.through < 0.01) { break; }
  }
  return light;
}

/** Where a ray is inside a ball and between two heights. */
fn span(ro: vec3f, rd: vec3f, low: f32, high: f32) -> vec2f {
  let b = dot(ro, rd);
  let h = b * b - dot(ro, ro) + REACH * REACH;
  if (h < 0.0) { return vec2f(1.0, -1.0); }
  let a = (low - ro.y) / rd.y;
  let c = (high - ro.y) / rd.y;
  return vec2f(max(-b - sqrt(h), min(a, c)), min(-b + sqrt(h), max(a, c)));
}

/** A slab of fruit, with its cut face laid over whatever is beneath. */
fn slab(ro: vec3f, rd: vec3f, low: f32, high: f32, dither: f32, in_: Light) -> Light {
  let s = span(ro, rd, low, high);
  if (s.x >= s.y || s.y < 0.0) { return in_; }
  var light = in_;
  let p = ro + rd * s.x;
  let face = select(low, high, rd.y < 0.0);
  if (abs(p.y - face) < 1e-3 && abs(face) < REACH) {
    let c = section(p);
    light.colour += light.through * c.rgb * c.a;
    light.through *= 1.0 - c.a;
  }
  if (light.through < 0.01 || (u.view == 0u && u.body == 0.0)) { return light; }
  return march(ro, rd, s.x, s.y, dither, false, light);
}

fn encode(c: vec3f) -> vec3f {
  let x = clamp(c, vec3f(0.0), vec3f(1.0));
  return select(1.055 * pow(x, vec3f(1.0 / 2.4)) - 0.055, x * 12.92, x < vec3f(0.0031308));
}

@fragment
fn fs(@builtin(position) at: vec4f) -> @location(0) vec4f {
  specimen = u.specimen;
  let least = min(u.size.x, u.size.y);
  let uv = (at.xy * 2.0 - u.size) / least * vec2f(1.0, -1.0);
  let own = hash33(vec3f(at.xy, 9.0));
  let ink = ramp(0.0);
  var light = Light(vec3f(0.0), 1.0);

  if (u.view == 2u) {
    // The film: one slice after another, laid out in rows.
    let side = u.count;
    let g = (uv * 0.485 + 0.5) * side;
    let tile = floor(g);
    if (all(tile >= vec2f(0.0)) && all(tile < vec2f(side))) {
      let i = (side - 1.0 - tile.y) * side + tile.x;
      let q = (g - tile - 0.5) * 2.0 * REACH;
      let y = 1.02 - 2.04 * (i + 0.5 + u.shift) / (side * side);
      soft = 2.0 * REACH * side / least;
      let c = section(vec3f(q.x, y, -q.y));
      light = Light(c.rgb * c.a, 1.0 - c.a);
    }
  } else {
    let ahead = normalize(-u.eye);
    let right = vec3f(u.aside.x, 0.0, u.aside.y);
    let up = cross(right, ahead);
    var rd = normalize(ahead * u.lens + right * uv.x + up * uv.y);
    if (abs(rd.y) < 1e-4) { rd.y = 1e-4; }
    let ro = u.eye;
    soft = 1.6 * length(ro) / (u.lens * least);
    if (u.view < 2u) {
      // One slab under the cut with a ghost of the rest above it, or a stack of slabs.
      let stack = u.view == 1u;
      let count = select(1.0, u.count, stack);
      let thick = 2.1 / count;
      if (!stack && u.ghost > 0.0) {
        let over = span(ro, rd, u.cut, REACH);
        if (over.x < over.y) { light = march(ro, rd, over.x, over.y, own.x, true, light); }
      }
      for (var n = 0.0; n < count; n += 1.0) {
        let k = select(n, count - 1.0 - n, rd.y < 0.0);
        let off = vec3f(0.0, (k - (count - 1.0) * 0.5) * u.gap, 0.0) * select(0.0, 1.0, stack);
        let low = select(-1.05 + k * thick, -REACH, k == 0.0);
        let high = select(-1.05 + (k + 1.0) * thick, select(u.cut, REACH, stack), k == count - 1.0);
        light = slab(ro - off, rd, low, high, own.y, light);
        if (light.through < 0.01) { break; }
      }
    } else {
      // A plain radiograph: nothing but how much is in the way.
      let s = span(ro, rd, -REACH, REACH);
      var sum = 0.0;
      let dt = 2.0 * REACH / u.steps;
      for (var t = s.x + own.x * dt; t < s.y; t += dt) {
        let v = look(ro + rd * t).a;
        sum += (v + 2.2 * smoothstep(0.62, 0.9, v)) * dt;
      }
      let v = window(1.0 - exp(-sum * u.flesh * 0.22)) * 1.1;
      light = Light(ramp(v + (own.z - 0.5) * 0.06 * u.grain), 0.0);
    }
  }
  let c = encode((light.colour + light.through * ink) * u.exposure);
  return vec4f(c + (own - 0.5) / 255.0, 1.0);
}
`;
