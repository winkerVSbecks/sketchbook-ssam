// The fruit, as signed distance fields. Every fruit is a function from a point to how much that
// point holds back x-rays: 0 is air, about 0.25 pith, 0.45 flesh, 0.6 skin and 0.9 a seed. The
// stem is up +y and everything fits in a ball of radius 1.25.

export const FRUITS = [
  'orange',
  'clementine',
  'nectarine',
  'pomegranate',
  'kiwi',
  'strawberry',
  'apple',
  'fig',
  'physalis',
] as const;
export type Fruit = (typeof FRUITS)[number];

const tools = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.2831853;

/** Which specimen: another number grows another fruit of the same kind. */
var<private> specimen: f32 = 1.0;
/** Half the width of the blur across an edge. */
var<private> soft: f32 = 0.006;

fn hash33(c: vec3f) -> vec3f {
  var v = bitcast<vec3u>(vec3i(floor(c)) + vec3i(i32(specimen) * 131)) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return vec3f(v) / 4294967296.0;
}
fn hash31(c: vec3f) -> f32 { return hash33(c).x; }
fn hash3(n: f32) -> vec3f { return hash33(vec3f(n, 17.0, 5.0)); }

fn noise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let w = f * f * (3.0 - 2.0 * f);
  let e = vec2f(0.0, 1.0);
  return mix(
    mix(mix(hash31(i), hash31(i + e.yxx), w.x), mix(hash31(i + e.xyx), hash31(i + e.yyx), w.x), w.y),
    mix(mix(hash31(i + e.xxy), hash31(i + e.yxy), w.x), mix(hash31(i + e.xyy), hash31(i + 1.0), w.x), w.y),
    w.z,
  );
}
fn fbm(p: vec3f) -> f32 {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15;
}

fn smax(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
fn smin(a: f32, b: f32, k: f32) -> f32 { return -smax(-a, -b, k); }

fn ellipsoid(p: vec3f, r: vec3f) -> f32 {
  let k0 = length(p / r);
  let k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-4);
}
fn rod(p: vec3f, a: vec3f, b: vec3f, r: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r;
}
/** A point turned about the stem, so that the given angle lies along +x. */
fn facing(p: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return vec3f(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}
/** Fill the inside of a shape with something else. */
fn lay(under: f32, d: f32, tissue: f32) -> f32 {
  return mix(tissue, under, smoothstep(-soft, soft, d));
}

struct Cell {
  /** To the nearest wall between two cells. */
  wall: f32,
  /** From the cell's own middle to here. */
  from_: vec3f,
  middle: vec3f,
  /** Three numbers that belong to this cell. */
  own: vec3f,
};
/** Packed cells of about one unit each. */
fn cells(p: vec3f, jitter: f32) -> Cell {
  let home = floor(p);
  var best = 1e9;
  var out: Cell;
  var at = home;
  for (var n = 0; n < 27; n++) {
    let c = home + vec3f(f32(n % 3), f32((n / 3) % 3), f32(n / 9)) - 1.0;
    let m = c + 0.5 + (hash33(c) - 0.5) * jitter;
    let d = dot(p - m, p - m);
    if (d < best) { best = d; out.middle = m; at = c; }
  }
  out.from_ = p - out.middle;
  out.own = hash33(at + 91.0);
  out.wall = 1e9;
  for (var n = 0; n < 125; n++) {
    let c = at + vec3f(f32(n % 5), f32((n / 5) % 5), f32(n / 25)) - 2.0;
    let m = c + 0.5 + (hash33(c) - 0.5) * jitter;
    let ab = m - out.middle;
    if (dot(ab, ab) > 1e-5) {
      out.wall = min(out.wall, dot(0.5 * (out.middle + m) - p, normalize(ab)));
    }
  }
  return out;
}

struct Sector {
  /** To the nearest wall, through the middle of the fruit. */
  wall: f32,
  id: f32,
  /** The angle half way between this sector's two walls. */
  mid: f32,
};
/** The fruit divided around its stem, a little unevenly. */
fn sectors(p: vec3f, count: f32, uneven: f32, salt: f32) -> Sector {
  let rho = length(p.xz);
  let a = atan2(p.z, p.x);
  var s = Sector(1e9, 0.0, 0.0);
  var below = -1e9;
  var above = 1e9;
  for (var k = 0.0; k < count; k += 1.0) {
    let b = (k + (hash3(k + salt).x - 0.5) * uneven) * TAU / count;
    let turn = a - b;
    let d = select(rho, abs(rho * sin(turn)), cos(turn) > 0.0);
    s.wall = min(s.wall, d);
    let behind = turn - TAU * floor(turn / TAU);
    if (-behind > below) { below = -behind; s.id = k; }
    above = min(above, TAU - behind);
  }
  s.mid = a + 0.5 * (below + above);
  return s;
}
`;

const orange = /* wgsl */ `
fn orange(p: vec3f) -> f32 {
  let rho = length(p.xz);
  let q = vec3f(p.x, p.y * 1.07, p.z);
  let r = length(q);
  let dir = q / max(r, 1e-4);
  let dent = 0.07 * exp(-rho * rho / 0.018);
  let body = r - 1.0 - (noise(p * 2.5) - 0.5) * 0.05 + dent;
  if (body > 0.05) { return 0.0; }

  // Peel, with an oil gland in every pit, over spongy pith.
  let pit = cells(dir * 21.0, 0.8);
  let away = length(pit.from_) / 21.0;
  var x = lay(0.0, body + 0.012 * exp(-away * away * 5000.0), 0.6);
  x = lay(x, length(vec2f(away, (body + 0.036) * 0.8)) - 0.014 - 0.006 * pit.own.x, 0.34);
  let inner = r - 0.845 - (noise(p * 4.0) - 0.5) * 0.03;
  x = lay(x, body + 0.062 + 0.012 * noise(p * 22.0), 0.17 + 0.2 * fbm(p * 17.0));

  // Segments, each in its own skin, around a spongy column.
  let count = 9.0 + floor(hash3(3.0).x * 3.99);
  let s = sectors(facing(p, 0.16 * sin(p.y * 2.3 + 1.0)), count, 0.55, 40.0);
  let column = 0.1 + 0.05 * smoothstep(0.35, 0.8, abs(p.y)) + 0.03 * noise(p * 6.0);
  let segment = smax(smax(inner + 0.012, 0.013 - s.wall, 0.09), column - rho, 0.07);
  x = lay(x, segment - 0.011, 0.57);

  // Juice sacs are long and point at the middle.
  let seg = floor(s.id);
  let long = vec3f(p.x, p.y * 0.8, p.z);
  let away2 = max(length(long), 0.02);
  let sac = cells(long / away2 * pow(away2, 0.42) * 7.4 + seg * 19.0, 0.95);
  let juice = 0.47 + 0.09 * sac.own.x + 0.05 * (noise(p * 30.0) - 0.5);
  x = lay(x, segment, mix(0.22, juice, smoothstep(0.012, 0.055, sac.wall)));

  // Some segments have pips.
  for (var j = 0.0; j < 2.0; j += 1.0) {
    let own = hash3(seg * 2.0 + j + 60.0);
    if (own.x < 0.55) {
      let at = facing(p, s.mid) - vec3f(0.27 + 0.05 * own.y, (own.z - 0.5) * 0.3 + (j - 0.5) * 0.34, 0.0);
      let pip = ellipsoid(at, vec3f(0.052, 0.105, 0.042));
      x = lay(x, pip, 0.92);
      x = lay(x, pip + 0.013, 0.7);
    }
  }
  return x;
}
`;

// Closer to a real scan than the orange: juice sacs barely show in one, so the segments are even,
// swollen against each other around a hollow, and the peel is a dark sponge.
const clementine = /* wgsl */ `
fn clementine(p: vec3f) -> f32 {
  let rho = length(p.xz);
  let q = vec3f(p.x, p.y * 1.22, p.z);
  let r = length(q);
  let dent = 0.09 * exp(-rho * rho / 0.03);
  let s = sectors(facing(p, 0.1 * sin(p.y * 2.0 + 0.6)), 11.0 + floor(hash3(3.0).x * 2.99), 0.42, 40.0);
  // The peel follows the bulge of every segment a little.
  let swell = 0.02 * smoothstep(0.0, 0.2, s.wall) * smoothstep(0.2, 0.7, rho);
  let body = (r - 1.0 - swell - (noise(p * 2.2) - 0.5) * 0.06 + dent) * 0.92;
  if (body > 0.05) { return 0.0; }
  var x = lay(0.0, body, 0.62);
  let pore = cells(p * 21.0, 1.0);
  let hole = length(pore.from_ * (0.7 + 0.6 * pore.own)) / 21.0 - 0.021 * (0.5 + 0.5 * pore.own.x);
  let peel = 0.34 + 0.16 * (noise(p * 40.0) - 0.5);
  x = lay(x, body + 0.011, mix(0.12, peel, smoothstep(-0.006, 0.006, hole)));
  let inner = body + 0.075 + 0.05 * smoothstep(0.1, 0.0, s.wall);
  x = lay(x, inner, 0.03);

  let hollow = 0.2 + 0.07 * (noise(p * 3.0) - 0.5) - 0.13 * smoothstep(0.45, 0.8, abs(p.y));
  let gap = 0.003 + 0.01 * smoothstep(0.6, 0.15, rho) * hash3(s.id + 70.0).y;
  let segment = smax(smax(inner + 0.004, gap - s.wall, 0.13), hollow - rho, 0.13);
  let sac = cells(q / max(r, 0.02) * pow(max(r, 0.02), 0.42) * 7.4 + s.id * 19.0, 0.95);
  let juice = 0.68 + 0.02 * sac.own.x - 0.03 * smoothstep(0.03, 0.0, sac.wall);
  x = lay(x, segment, 0.73);
  x = lay(x, segment + 0.01, juice);
  // A few threads of pith left hanging in the hollow.
  let thread = cells(vec3f(p.x * 26.0, p.y * 5.0, p.z * 26.0) + 0.8 * noise(p * 12.0), 1.0);
  let strand = max(length(thread.from_.xz) / 26.0 - 0.009 * thread.own.x, rho - 0.075);
  x = lay(x, strand + step(0.62, thread.own.y) + step(0.0, -segment), 0.4);
  if (hash3(s.id + 90.0).x < 0.12) {
    let pip = ellipsoid(facing(p, s.mid) - vec3f(0.36, 0.02, 0.0), vec3f(0.06, 0.12, 0.045));
    x = lay(x, pip, 0.92);
    x = lay(x, pip + 0.013, 0.72);
  }
  return x;
}
`;

const nectarine = /* wgsl */ `
fn nectarine(p: vec3f) -> f32 {
  let rho = length(p.xz);
  let a = atan2(p.z, p.x);
  // One seam runs from the stem to the tip.
  let seam = 0.07 * exp(-a * a * 9.0) * smoothstep(0.05, 0.5, rho);
  let r = length(p * vec3f(1.0, 1.03, 1.04));
  let dent = 0.34 * exp(-rho * rho / 0.03) * smoothstep(0.1, 0.7, p.y);
  let tip = 0.05 * exp(-length(p + vec3f(0.0, 1.0, 0.0)) * 6.0);
  let body = (r - 0.99 + seam + dent - tip - (noise(p * 2.0) - 0.5) * 0.04) * 0.9;
  var x = 0.0;
  if (body < 0.04) {
    x = lay(0.0, body, 0.58);
    // Fibres run from the stone to the skin.
    let ray = noise(normalize(p) * 24.0 + length(p) * 1.5);
    x = lay(x, body + 0.012, 0.43 + 0.07 * (ray - 0.5) + 0.05 * (noise(p * 30.0) - 0.5) + 0.012 * sin(r * 26.0 + 5.0 * noise(p * 3.0)));

    // The stone: deep, crooked grooves, with air where the flesh has let go of it.
    let c = p - vec3f(0.0, -0.04, 0.0);
    let warp = vec3f(noise(p * 4.0), noise(p * 4.0 + 9.0), noise(p * 4.0 + 21.0)) - 0.5;
    let egg = ellipsoid(c + warp * 0.05, vec3f(0.45, 0.6, 0.33) * (1.0 - 0.18 * smoothstep(0.0, -0.6, c.y)));
    let folds = cells((c + warp * 0.2) * vec3f(4.0, 8.0, 4.0), 0.8);
    let groove = 0.14 * pow(1.0 - smoothstep(0.0, 0.34, folds.wall), 1.6);
    let loose = egg - 0.035 * smoothstep(0.42, 0.62, noise(p * 3.1 + 5.0));
    x = lay(x, max(loose, body + 0.1), 0.03);
    let stone = egg + groove;
    x = lay(x, stone, 0.72 + 0.08 * (noise(p * 20.0) - 0.5));
    x = lay(x, abs(stone + 0.012) - 0.006, 0.8);
    // The kernel lies loose in its own room.
    let room = ellipsoid(c, vec3f(0.24, 0.36, 0.13));
    x = lay(x, room, 0.03);
    let kernel = ellipsoid(c + vec3f(0.02, 0.03, 0.0), vec3f(0.2 - 0.12 * c.y, 0.3, 0.095));
    x = lay(x, kernel, 0.72);
    x = lay(x, kernel + 0.014, 0.5);
    x = lay(x, max(abs(c.z + 0.02 * sin(c.y * 9.0)) - 0.004, kernel + 0.03), 0.1);
    // Threads tie the stone to the stem.
    let ten = facing(p, floor(a * 9.0 / TAU + 0.5) * TAU / 9.0);
    let climb = 0.05 + 0.5 * max(0.66 - p.y, 0.0);
    let tie = length(vec2f(ten.x - climb, ten.z)) - 0.012;
    if (p.y > 0.3 && p.y < 0.72) { x = lay(x, max(tie, -stone), 0.74); }
  }
  let stem = rod(p, vec3f(0.0, 0.52, 0.0), vec3f(0.05, 0.9, 0.0), 0.045) + 0.025 * (noise(p * 14.0) - 0.5);
  return lay(x, stem, 0.55 + 0.2 * (noise(p * vec3f(40.0, 8.0, 40.0)) - 0.5));
}
`;

const pomegranate = /* wgsl */ `
/** Six chambers above, three below, with a crooked floor between. */
fn chambers(p: vec3f) -> Sector {
  let q = p + (vec3f(noise(p * 2.2), noise(p * 2.2 + 11.0), noise(p * 2.2 + 23.0)) - 0.5) * 0.34;
  let level = q.y + 0.3 + 0.12 * length(q.xz);
  var s: Sector;
  if (level > 0.0) { s = sectors(q, 6.0, 0.5, 12.0); } else { s = sectors(q, 3.0, 0.4, 31.0); s.id += 10.0; }
  s.wall = min(s.wall, abs(level));
  return s;
}
fn pomegranate(p: vec3f) -> f32 {
  let rho = length(p.xz);
  let a = atan2(p.z, p.x);
  let low = p + vec3f(0.0, 0.14, 0.0);
  let r = length(low * vec3f(1.0, 1.06, 1.0));
  let round_ = r - 0.96 - 0.018 * cos(6.0 * a) * smoothstep(0.1, 0.8, rho) - (noise(p * 3.0) - 0.5) * 0.04;

  // The crown is what is left of the flower.
  let up = p.y - 0.72;
  let flare = 0.19 + 0.05 * sin(up * 5.0) + 0.3 * max(up - 0.15, 0.0);
  let teeth = abs(fract(a * 6.0 / TAU + 0.1) - 0.5) * 2.0;
  let crown = smax(smax(abs(rho - flare) - 0.032 + 0.03 * max(up, 0.0), up - 0.27 - 0.2 * teeth * teeth, 0.03), -up - 0.1, 0.03);
  let neck = smax(rho - 0.23, abs(p.y - 0.72) - 0.1, 0.05);
  let body = smin(smin(round_, neck, 0.12), crown, 0.05);
  if (body > 0.04) { return 0.0; }
  var x = lay(0.0, body, 0.62);
  x = lay(x, body + 0.018, 0.42 + 0.16 * (fbm(p * 13.0) - 0.5));
  // Loose stamens, still inside the crown.
  let stamen = cells(vec3f(p.x * 22.0, 0.5, p.z * 22.0) + vec3f(noise(p * 9.0), 0.0, noise(p * 9.0 + 5.0)) * 1.3, 0.7);
  x = lay(x, smax(length(stamen.from_.xz) / 22.0 - 0.006, max(rho - 0.17, abs(up - 0.16) - 0.1), 0.01), 0.4);

  // Arils press against each other and leave their marks in the pith.
  let inner = round_ + 0.105 + 0.05 * (noise(p * 5.0) - 0.5);
  let s = chambers(p);
  let pith = 0.33 + 0.12 * (fbm(p * 15.0) - 0.5);
  x = lay(x, inner, pith);
  let hollow = smax(inner + 0.004, 0.017 - s.wall, 0.05);
  x = lay(x, hollow, 0.03);
  let k = 6.3;
  let cell = cells(p * k, 0.62);
  let middle = cell.middle / k;
  let there = chambers(middle);
  let mid = middle + vec3f(0.0, 0.14, 0.0);
  let room = 0.835 - length(mid * vec3f(1.0, 1.06, 1.0));
  if (room > 0.0 && there.wall > 0.035 && cell.own.y > 0.02) {
    let ball = length(cell.from_) / k - 0.118;
    let aril = smax(smax(0.007 - cell.wall / k, ball, 0.05), hollow + 0.004, 0.03);
    x = lay(x, aril, 0.5 + 0.05 * cell.own.x + 0.04 * (noise(p * 24.0) - 0.5));
    x = lay(x, abs(aril + 0.004) - 0.003, 0.56);
    // The seed points along the aril, whichever way that is.
    let axis = normalize(cell.own - 0.5 + 0.7 * mid);
    let along = dot(cell.from_, axis) / k;
    let across = length(cell.from_ / k - axis * along);
    let seed = length(vec2f(across / (0.031 - 0.12 * along), along / 0.058)) - 1.0;
    let shell = max(seed * 0.028, aril + 0.006);
    x = lay(x, shell, 0.92);
    x = lay(x, shell + 0.01, 0.68);
  }
  return x;
}
`;

const kiwi = /* wgsl */ `
fn kiwi(p: vec3f) -> f32 {
  let size = vec3f(0.84, 1.06, 0.8);
  let body = ellipsoid(p, size) - (noise(p * 3.0) - 0.5) * 0.03;
  let rho = length(p.xz);
  let a = atan2(p.z, p.x) + (noise(p * 2.0) - 0.5) * 0.12;
  let dir = normalize(p / size);
  if (body > 0.08) { return 0.0; }

  // Fuzz.
  let hair = cells(dir * 30.0, 1.0);
  var x = lay(0.0, smax(length(hair.from_) / 30.0 - 0.0035, body - 0.05 * hair.own.x, 0.004), 0.3);
  x = lay(x, body, 0.6);
  let s = length(p / size);

  // Flesh, drawn out from the core in fine rays.
  let ray = noise(vec3f(cos(a), sin(a), 0.0) * 26.0 + vec3f(0.0, 0.0, p.y * 5.0 + s * 3.0));
  x = lay(x, body + 0.016, 0.45 + 0.09 * (ray - 0.5) + 0.05 * (noise(p * 26.0) - 0.5));
  // The veins that run from end to end, just under the outer flesh.
  let vein = abs(fract(a * 44.0 / TAU) - 0.5) * TAU / 44.0 * rho;
  x = lay(x, length(vec2f(vein - 0.02, (s - 0.83 - 0.02 * sin(a * 9.0)) * 0.8)) - 0.008, 0.62);

  // Seed chambers.
  let count = 33.0;
  let turn = a * count / TAU;
  let id = floor(turn);
  let side = (fract(turn) - 0.5) * TAU / count * rho;
  let own = hash3(id + 80.0 + count);
  let from_ = 0.25 + 0.03 * own.x;
  let to = 0.64 + 0.07 * own.y;
  let along = clamp((s - from_) / (to - from_), 0.0, 1.0);
  let chamber = abs(side) - 0.034 * sqrt(sin(along * PI)) * (0.7 + 0.5 * own.z);
  if (s > from_ && s < to) { x = lay(x, chamber, 0.34 + 0.05 * (noise(p * 34.0) - 0.5)); }
  let core = ellipsoid(p, vec3f(0.19, 0.74, 0.14) * (1.0 + 0.12 * sin(a * 11.0) * smoothstep(0.02, 0.12, rho)));
  x = lay(x, core, 0.56 + 0.07 * (noise(p * vec3f(30.0, 6.0, 30.0)) - 0.5));
  let pitch = 0.066;
  let level = floor(p.y / pitch + own.x);
  for (var j = -1.0; j <= 1.0; j += 1.0) {
    let me = hash33(vec3f(id, level + j, 7.0));
    let y = (level + j + 0.5 - own.x + (me.y - 0.5) * 0.4) * pitch;
    let wide = sqrt(max(1.0 - y * y / (size.y * size.y * 0.62), 0.0));
    if (me.x > 0.12 && wide > 0.12) {
      let out = (0.31 + 0.17 * me.z) * wide + 0.03;
      let seed = ellipsoid(vec3f(rho - out, p.y - y, side - (me.x - 0.5) * 0.012), vec3f(0.04, 0.024, 0.017));
      x = lay(x, seed, 0.94);
    }
  }
  // The hard cone where the stem was.
  x = lay(x, smax(rho - 0.07 + 0.25 * (1.06 - p.y), 0.8 - p.y, 0.02), 0.7);
  return x;
}
`;

const strawberry = /* wgsl */ `
fn berryRadius(y: f32) -> f32 {
  let t = clamp((y + 1.08) / 1.76, 0.0, 1.0);
  return 0.86 * pow(t, 0.56) * sqrt(max(1.0 - pow(t, 5.0), 0.0)) * (1.0 - 0.1 * t);
}
fn strawberry(p: vec3f) -> f32 {
  let rho = length(p.xz);
  let a = atan2(p.z, p.x);
  let wide = berryRadius(p.y);
  let slope = (berryRadius(p.y + 0.03) - berryRadius(p.y - 0.03)) / 0.06;
  var body = (rho - wide * (1.0 + 0.05 * (noise(p * 2.0) - 0.5))) / sqrt(1.0 + slope * slope);
  if (p.y < -1.08 || p.y > 0.68) { body = max(body, 0.02 + max(-1.08 - p.y, p.y - 0.68)); }

  // Seeds sit in dimples, one golden angle after another, and each is fed by its own fibre.
  let total = 210.0;
  let inside = clamp(1.0 - rho / max(wide, 0.05), 0.0, 1.0);
  let t = clamp((p.y - 0.3 * inside + 1.04) / 1.62, 0.0, 1.0);
  let near = floor(pow(t, 1.45) * total);
  var dimple = 1e9;
  var seed = 1e9;
  var fibre = 1e9;
  for (var j = -36.0; j <= 36.0; j += 1.0) {
    let i = near + j;
    if (i < 0.0 || i >= total) { continue; }
    let own = hash3(i + 200.0);
    let y = pow((i + 0.5) / total, 1.0 / 1.45) * 1.62 - 1.04 + (own.x - 0.5) * 0.03;
    let turn = i * 2.39996 + (own.y - 0.5) * 0.14;
    let out = berryRadius(y);
    let q = facing(p, turn);
    let at = q - vec3f(out, y, 0.0);
    dimple = min(dimple, length(at - vec3f(0.018, 0.0, 0.0)) - 0.047);
    let tilt = normalize(vec2f(1.0, -(berryRadius(y + 0.02) - berryRadius(y - 0.02)) / 0.04));
    let lie = vec3f(dot(at.xy, tilt), dot(at.xy, vec2f(-tilt.y, tilt.x)), at.z);
    seed = min(seed, ellipsoid(lie + vec3f(0.012, 0.0, 0.0), vec3f(0.019, 0.036, 0.024)));
    let f = clamp(1.0 - q.x / max(out, 0.01), 0.0, 0.6);
    let rise = y + 0.52 * f * f + 0.12 * f;
    if (q.x > 0.0 && q.x < out - 0.01 && f < 0.59) {
      fibre = min(fibre, length(vec2f((q.y - rise) * 0.85, q.z)) - 0.009 - 0.004 * f);
    }
  }
  body = smax(body, -dimple, 0.03);
  var x = lay(0.0, body, 0.54);
  let grain = noise(p * 34.0) - 0.5;
  x = lay(x, body + 0.014, 0.45 + 0.08 * grain + 0.05 * (fbm(p * 5.0) - 0.5));

  // Pith, and the hollow that opens in a ripe one.
  let pith = rho - 0.41 * wide * (1.0 + 0.16 * (noise(p * 4.0) - 0.5)) + 0.02;
  x = lay(x, max(pith, p.y - 0.62), 0.36 + 0.1 * grain);
  x = lay(x, max(abs(pith) - 0.009, p.y - 0.62), 0.55);
  x = lay(x, max(fibre, body + 0.01), 0.68);
  let gap = ellipsoid(p - vec3f(0.02, 0.06, 0.0), vec3f(0.14, 0.46, 0.1)) + (fbm(p * 7.0) - 0.5) * 0.13;
  x = lay(x, gap, 0.02);
  x = lay(x, seed, 0.95);

  // Leaves.
  let leaves = 11.0;
  for (var k = 0.0; k < leaves; k += 1.0) {
    let own = hash3(k + 500.0);
    let q = facing(p, (k + 0.5 * own.x) * TAU / leaves);
    let reach = 0.6 + 0.2 * own.y;
    let v = q.x / reach;
    if (v > 0.0 && v < 1.0) {
      let high = 0.7 + 0.1 * own.z + 0.28 * v * (1.0 - v) + 0.3 * (own.z - 0.35) * v * v * v + 0.9 * q.z * q.z;
      let leaf = max(abs(q.y - high) - 0.011, abs(q.z) - 0.15 * pow(sin(pow(v, 0.8) * PI), 0.8) - 0.004);
      x = max(x, lay(0.0, leaf * 0.8, 0.42 + 0.2 * smoothstep(0.012, 0.004, abs(q.z))));
    }
  }
  let bend = vec3f(p.x - 0.35 * max(p.y - 0.7, 0.0) * max(p.y - 0.7, 0.0) * 2.0, p.y, p.z);
  let stem = rod(bend, vec3f(0.0, 0.55, 0.0), vec3f(0.0, 1.2, 0.0), 0.05);
  x = max(x, lay(0.0, stem, 0.5 + 0.12 * smoothstep(0.02, 0.01, abs(length(bend.xz) - 0.028))));
  return x;
}
`;

const apple = /* wgsl */ `
fn apple(p: vec3f) -> f32 {
  let a = atan2(p.z, p.x);
  let lobe = 1.0 + 0.018 * cos(5.0 * a) * smoothstep(0.4, -0.8, p.y);
  let rho = length(p.xz);
  let wide = rho / (lobe * (1.0 + 0.1 * p.y));
  let round_ = length(vec2f(max(wide - 0.32, (wide - 0.32) * 0.35), p.y * 1.02)) - 0.66;
  let top = 0.3 * exp(-rho * rho / 0.022) * smoothstep(0.0, 0.5, p.y);
  let base = 0.15 * exp(-rho * rho / 0.02) * smoothstep(0.0, -0.5, p.y);
  let body = (round_ + top + base) * 0.85 - (noise(p * 2.0) - 0.5) * 0.03;
  var x = 0.0;
  if (body < 0.05) {
    x = lay(0.0, body, 0.6);
    // A quarter of an apple is air, in pores between the cells.
    x = lay(x, body + 0.014, 0.45 + 0.06 * (fbm(p * 5.0) - 0.5) + 0.05 * (noise(p * 38.0) - 0.5));
    let pore = cells(p * 24.0, 1.0);
    let hole = length(pore.from_ * (0.7 + pore.own)) / 24.0 - 0.012 * pore.own.x * smoothstep(0.03, 0.2, -body);
    x = lay(x, hole, 0.2);

    // Ten veins outline the core, and thinner ones branch from them.
    let bow = 0.43 * sqrt(max(1.0 - p.y * p.y / 0.27, 0.0));
    let ten = facing(p, floor(a * 10.0 / TAU + 0.5) * TAU / 10.0);
    if (abs(p.y) < 0.52) {
      x = lay(x, length(vec2f(ten.x - bow, ten.z)) * 0.7 - 0.011, 0.66);
      x = lay(x, abs(rho - bow) * 0.7 - 0.004, 0.52);
    }
    let twig = cells(vec3f(cos(a), sin(a), p.y / max(rho, 0.2)) * 5.0 + 0.35 * (noise(p * 5.0) - 0.5), 0.9);
    let reach = smoothstep(0.03, 0.08, rho - bow) * smoothstep(0.02, 0.08, -body);
    if (reach > 0.0) { x = lay(x, length(twig.from_) / 5.0 * rho - 0.0075 * reach, 0.6); }

    // Five papery chambers, each holding its seeds in air.
    let k = floor(a * 5.0 / TAU + 0.5);
    let own = hash3(k + 5.0 + 300.0);
    let q = facing(p, k * TAU / 5.0) - vec3f(0.205, 0.0, 0.0);
    let lens = ellipsoid(q + vec3f(0.0, 0.02, 0.0), vec3f(0.15, 0.27, 0.062 + 0.02 * own.x));
    let room = lens + 0.012 * (noise(p * 9.0) - 0.5);
    x = lay(x, room - 0.009, 0.68);
    x = lay(x, room, 0.02);
    for (var j = 0.0; j < 2.0; j += 1.0) {
      let me = hash3(k * 2.0 + j + 330.0);
      if (me.x > 0.22) {
        let c = q - vec3f(-0.045 + 0.05 * j, -0.07 + 0.1 * j + 0.03 * me.y, (j - 0.5) * 0.035);
        let lean = vec3f(c.x + c.y * (0.3 - 0.5 * me.z), c.y, c.z);
        let pip = ellipsoid(lean * vec3f(1.0 + 1.4 * max(-c.y, -0.03), 1.0, 1.0), vec3f(0.046, 0.1, 0.027));
        x = lay(x, pip, 0.92);
        x = lay(x, pip + 0.009, 0.66 + 0.06 * smoothstep(0.004, 0.0, abs(c.z)));
      }
    }
    x = lay(x, rho - 0.012 - 0.01 * noise(p * 12.0) + step(0.42, abs(p.y)), 0.2);
  }
  // Stem, and what is left of the flower underneath.
  let bend = vec3f(p.x - 0.4 * max(p.y - 0.3, 0.0) * max(p.y - 0.3, 0.0), p.y, p.z);
  x = lay(x, rod(bend, vec3f(0.0, 0.2, 0.0), vec3f(0.0, 0.93, 0.0), 0.03 + 0.012 * smoothstep(0.8, 0.95, p.y)), 0.72);
  let five = facing(p, floor(a * 5.0 / TAU + 0.5) * TAU / 5.0);
  let sepal = max(rod(five, vec3f(0.05, -0.47, 0.0), vec3f(0.11, -0.66, 0.0), 0.02), abs(five.z) - 0.035);
  x = lay(x, sepal, 0.55);
  x = lay(x, rod(p, vec3f(0.0, -0.3, 0.0), vec3f(0.0, -0.46, 0.0), 0.022), 0.04);
  return x;
}
`;

const fig = /* wgsl */ `
fn figBody(p: vec3f, grow: f32) -> f32 {
  let belly = ellipsoid(p + vec3f(0.0, 0.22, 0.0), vec3f(0.9, 0.82, 0.88) - grow);
  let neck = rod(p, vec3f(0.0, 0.2, 0.0), vec3f(0.06, 0.92, 0.0), 0.16 - grow * 0.7);
  return smin(belly, neck, 0.5);
}
fn fig(p: vec3f) -> f32 {
  let a = atan2(p.z, p.x);
  let rho = length(p.xz);
  let rib = 0.012 * abs(sin(a * 13.0 + 3.0 * noise(p * 2.0))) * smoothstep(0.12, 0.6, rho);
  let body = figBody(p, 0.0) + rib - (noise(p * 2.4) - 0.5) * 0.05;
  if (body > 0.05) { return 0.0; }
  var x = lay(0.0, body, 0.6);
  x = lay(x, body + 0.02, 0.33 + 0.16 * (fbm(p * 15.0) - 0.5));
  // Milk vessels in the rind.
  let sap = cells(p * 9.0, 1.0);
  x = lay(x, max(sap.wall / 9.0 - 0.004, body + 0.04), 0.42);

  // Inside, hundreds of tiny flowers point at a hollow. Each one that set has a seed.
  let mid = vec3f(0.0, -0.2, 0.0);
  let from_ = p - mid;
  let r = length(from_);
  let dir = from_ / max(r, 1e-3);
  let wall = figBody(p, 0.0) + 0.17 + 0.05 * (noise(p * 4.0) - 0.5);
  let deep = -wall;
  let pulp = 0.42 + 0.1 * (noise(p * 28.0) - 0.5);
  x = lay(x, wall, 0.5);
  let k = 9.5;
  let bent = normalize(dir + (vec3f(noise(p * 3.0), noise(p * 3.0 + 9.0), noise(p * 3.0 + 21.0)) - 0.5) * 0.5);
  let floret = cells(bent * k, 0.9);
  let aside = length(floret.from_ - bent * dot(floret.from_, bent)) * r / k;
  let long = 0.36 + 0.18 * floret.own.x;
  let v = clamp(deep / long, 0.0, 1.0);
  let stalk = 0.017 + 0.028 * smoothstep(0.1, 0.75, v) * smoothstep(1.02, 0.86, v);
  x = lay(x, wall + 0.018, 0.05 + 0.1 * noise(p * 11.0));
  x = lay(x, smax(aside - stalk, max(deep - long, wall), 0.02), pulp);
  x = lay(x, smax(aside - 0.004, deep - long * 0.8, 0.01) + step(0.0, wall), 0.58);
  let where_ = long * (0.6 + 0.24 * floret.own.y);
  if (floret.own.z > 0.14) {
    let seed = length(vec2f(aside, (deep - where_) * 0.8)) - 0.024;
    x = lay(x, seed, 0.93);
    x = lay(x, seed + 0.011, 0.6);
  }
  // The eye: the only way in, for a wasp.
  let eye = smax(rho - 0.055, abs(p.y + 0.95) - 0.17, 0.02);
  x = lay(x, eye, 0.1 + 0.5 * smoothstep(0.35, 0.65, noise(vec3f(p.x * 14.0, p.y * 34.0, p.z * 14.0))));
  return x;
}
`;

const physalis = /* wgsl */ `
fn physalis(at_: vec3f) -> f32 {
  let p = at_ * 1.12 + vec3f(0.0, -0.06, 0.0);
  let rho = length(p.xz);
  let a = atan2(p.z, p.x) + 0.15 * sin(p.y * 2.0);
  // The husk: a paper lantern with ten ribs and a net of veins.
  let t = clamp((0.84 - p.y) / 2.02, 0.0, 1.0);
  let five = abs(sin(a * 2.5));
  let wide = 1.02 * pow(sin(pow(t, 0.72) * PI), 0.72) * (0.9 + 0.12 * pow(1.0 - five, 1.5)) * (1.0 + 0.05 * (noise(p * 3.0) - 0.5));
  let e = 0.03;
  let t2 = clamp((0.84 - p.y + e) / 2.02, 0.0, 1.0);
  let slope = 1.02 * (pow(sin(pow(t2, 0.72) * PI), 0.72) - pow(sin(pow(t, 0.72) * PI), 0.72)) / e;
  var husk = (rho - wide) / sqrt(1.0 + slope * slope);
  husk += 0.008 * (noise(p * 9.0) - 0.5);
  var x = 0.0;
  if (abs(husk) < 0.06 && p.y > -1.18 && p.y < 0.84) {
    let net = cells(vec3f(cos(a) * 3.4, sin(a) * 3.4, p.y * 4.6), 0.95);
    let fine = cells(vec3f(cos(a) * 9.0, sin(a) * 9.0, p.y * 11.0), 0.95);
    let rib = abs(fract(a * 10.0 / TAU) - 0.5) * TAU / 10.0 * rho;
    let vein = max(max(smoothstep(0.05, 0.01, net.wall) * 0.75, smoothstep(0.07, 0.01, fine.wall) * 0.35), smoothstep(0.022, 0.01, rib));
    x = lay(0.0, abs(husk) - 0.007 - 0.011 * vein, 0.3 + 0.42 * vein);
  }
  // The berry, hung from the top.
  let at = p - vec3f(0.0, 0.1, 0.0);
  let berry = length(at * vec3f(1.0, 1.04, 1.0)) - 0.56;
  if (berry < 0.03) {
    x = lay(x, berry, 0.6);
    x = lay(x, berry + 0.014, 0.44 + 0.07 * (fbm(p * 16.0) - 0.5));
    // Two fleshy placentas, and seeds in the jelly around them.
    let half = abs(at.x + 0.03 * sin(p.y * 7.0));
    let core = ellipsoid(vec3f(half - 0.13, at.y, at.z), vec3f(0.13, 0.36, 0.25));
    let jelly = smax(berry + 0.075, 0.012 - half, 0.05);
    x = lay(x, jelly, 0.36);
    x = lay(x, core, 0.5 + 0.08 * (fbm(p * 13.0) - 0.5));
    let k = 9.6;
    let cell = cells(p * k, 0.55);
    let m = cell.middle / k - vec3f(0.0, 0.1, 0.0);
    let clear = ellipsoid(vec3f(abs(m.x) - 0.13, m.y, m.z), vec3f(0.13, 0.36, 0.25));
    if (length(m) < 0.455 && clear > 0.005 && abs(m.x) > 0.035) {
      // Flat, like little coins.
      let axis = normalize(cell.own - 0.5);
      let flat_ = dot(cell.from_, axis) / k;
      let across = length(cell.from_ / k - axis * flat_);
      let seed = (length(vec2f(across / 0.043, flat_ / 0.018)) - 1.0) * 0.018;
      x = lay(x, seed, 0.94);
      x = lay(x, seed + 0.008, 0.7);
    }
  }
  let stem = rod(vec3f(p.x - 0.5 * max(p.y - 0.8, 0.0) * max(p.y - 0.8, 0.0), p.y, p.z), vec3f(0.0, 0.62, 0.0), vec3f(0.0, 1.2, 0.0), 0.035);
  return lay(x, stem, 0.62);
}
`;

const bodies: Record<Fruit, string> = {
  orange,
  clementine,
  nectarine,
  pomegranate,
  kiwi,
  strawberry,
  apple,
  fig,
  physalis,
};

/** Only the fruit on show goes into the shader. All seven at once take far longer to compile. */
export const anatomyWgsl = (fruit: Fruit) => /* wgsl */ `
${tools}
${bodies[fruit]}
fn anatomy(p: vec3f) -> f32 {
  if (dot(p, p) > 1.5625) { return 0.0; }
  return ${fruit}(p);
}
`;
