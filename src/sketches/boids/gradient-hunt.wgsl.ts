/** Numbers in the uniform block, and the sizes both sides have to agree on. */
export const UNIFORM_FLOATS = 35 * 4;
/**
 * Two grids of up to 40 cells a side. The scan below sums them in 512 blocks of 256 cells. The second
 * grid is for birds of the last loop that are still about: see `clockOf`.
 */
export const CELLS = 131072;
export const MAX_HUNTERS = 16;
/** Points in each hunter's tail. */
export const HUNTER_TAIL = 128;
/** vec4s each hunter takes: where it is, how it moves, then its tail. */
export const HUNTER_STRIDE = 2 + HUNTER_TAIL;

const uniforms = /* wgsl */ `
struct U {
  res: vec2f, time: f32, step: u32,
  eye: vec4f, right: vec4f, up: vec4f, fwd: vec4f,
  prey: u32, hunters: u32, grid: u32, tail: u32,
  cell: f32, stride: u32, hunterStride: u32, wall: f32,
  separation: f32, alignment: f32, cohesion: f32, turning: f32,
  cruise: f32, sprint: f32, hunt: f32, flow: f32,
  fear: f32, swirl: f32, sight: f32, bite: f32,
  size: f32, thick: f32, hunterSize: f32, fog: f32,
  shade: f32, shadow: f32, dots: f32, far: f32,
  light: vec4f,
  bg: vec4f, head: vec4f, hunterHead: vec4f, dot: vec4f, dark: vec4f,
  ramp: array<vec4f, 16>,
  /** Steps in a loop, and how many of them the birds of one loop take to give way to the next. */
  period: u32, seam: u32, seed: u32, closed: u32,
};
struct Boid {
  pos: vec3f,
  /** Its share of the longest tail. */
  reach: f32,
  vel: vec3f, panic: f32,
  /** Steps since it was born, -1 before that, and steps it has left. */
  age: f32, rest: f32,
  caught: f32, id: f32,
};
const SWALLOW = 14.0;
const CELLS = ${CELLS}u;
const HT = ${HUNTER_TAIL}u;
const HS = ${HUNTER_STRIDE}u;
`;

/**
 * One step of the flock. The birds are counted into a grid and sorted by cell, so each only has to
 * look at the 27 cells round it, however many there are.
 */
export const stepWgsl = /* wgsl */ `
${uniforms}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> boids: array<Boid>;
@group(0) @binding(2) var<storage, read_write> sorted: array<Boid>;
// The last few slots count what each hunter has caught since it last looked.
@group(0) @binding(3) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> starts: array<u32>;
@group(0) @binding(5) var<storage, read_write> sums: array<u32>;
@group(0) @binding(6) var<storage, read_write> tails: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> hunters: array<vec4f>;

fn cellAt(p: vec3f) -> vec3i {
  let g = i32(u.grid);
  return clamp(vec3i(floor(p / u.cell)) + g / 2, vec3i(0), vec3i(g - 1));
}
fn indexOf(c: vec3i) -> u32 {
  let g = i32(u.grid);
  return u32((c.z * g + c.y) * g + c.x);
}
fn crowd(c: vec3i) -> f32 {
  if (any(c < vec3i(0)) || any(c >= vec3i(i32(u.grid)))) { return 0.0; }
  let i = indexOf(c);
  let j = i + CELLS / 2u;
  return f32(starts[i + 1u] - starts[i] + starts[j + 1u] - starts[j]);
}
fn crowdAt(p: vec3f) -> f32 {
  let q = p / u.cell + f32(u.grid / 2u) - 0.5;
  let c = vec3i(floor(q));
  let f = fract(q);
  var sum = 0.0;
  for (var k = 0; k < 8; k++) {
    let o = vec3i(k & 1, (k >> 1) & 1, k >> 2);
    let w = mix(1.0 - f, f, vec3f(o));
    sum += crowd(c + o) * w.x * w.y * w.z;
  }
  return sum;
}
/** When in the loop a bird of the last loop makes way for one of this loop. */
fn turnOf(id: u32) -> u32 { return u32(hash(id * 17u + 3u) * f32(u.seam)); }
/**
 * The step a bird is living in. A loop closes because each one starts from nothing: over the seam the
 * last loop's birds die one by one, on a clock that runs on past the end, and new ones are born in
 * their place. The two do not see each other, so every loop's birds live exactly the same lives.
 */
fn clockOf(id: u32) -> u32 {
  let l = u.step % u.period;
  return select(l, l + u.period, l < turnOf(id));
}
/** Not born yet, or a body of the last loop whose place is taken in this very step. */
fn absent(id: u32) -> bool { return boids[id].age < 0.0 || clockOf(id) == turnOf(id); }
fn gridOf(id: u32) -> u32 { return select(0u, CELLS / 2u, clockOf(id) >= u.period); }
fn hash(n: u32) -> f32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return f32((x >> 22u) ^ x) / 4294967296.0;
}
fn capped(v: vec3f, most: f32) -> vec3f {
  let l = length(v);
  return select(v, v * most / l, l > most);
}
fn unit(v: vec3f) -> vec3f {
  let l = length(v);
  return select(vec3f(0), v / l, l > 1e-9);
}

@compute @workgroup_size(256)
fn count(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.prey || absent(id.x)) { return; }
  atomicAdd(&counts[gridOf(id.x) + indexOf(cellAt(boids[id.x].pos))], 1u);
}

// Runs over a block at a time, in one thread each: 256 additions are nothing.
@compute @workgroup_size(1)
fn sumBlocks(@builtin(workgroup_id) id: vec3u) {
  var sum = 0u;
  for (var i = 0u; i < 256u; i++) {
    let c = id.x * 256u + i;
    starts[c] = sum;
    sum += atomicLoad(&counts[c]);
  }
  sums[id.x] = sum;
}
@compute @workgroup_size(1)
fn sumSums() {
  var sum = 0u;
  for (var i = 0u; i < CELLS / 256u; i++) {
    let n = sums[i];
    sums[i] = sum;
    sum += n;
  }
}
@compute @workgroup_size(256)
fn addSums(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) w: vec3u) {
  starts[id.x] += sums[w.x];
}
@compute @workgroup_size(256)
fn sortBoids(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.prey) { return; }
  if (absent(id.x)) { return; }
  let b = boids[id.x];
  let c = gridOf(id.x) + indexOf(cellAt(b.pos));
  sorted[starts[c] + atomicSub(&counts[c], 1u) - 1u] = b;
}

/**
 * Birds land in a cell in whatever order the GPU gets to them, and sums in another order round off
 * another way. That is enough for two loops to drift apart, so a loop puts each cell in order.
 */
@compute @workgroup_size(256)
fn tidy(@builtin(global_invocation_id) id: vec3u) {
  if (id.x + 1u >= CELLS) { return; }
  let start = starts[id.x];
  let end = starts[id.x + 1u];
  for (var i = start + 1u; i < end; i++) {
    let b = sorted[i];
    var j = i;
    while (j > start && sorted[j - 1u].id > b.id) {
      sorted[j] = sorted[j - 1u];
      j--;
    }
    sorted[j] = b;
  }
}

/** Reynolds' rule: steer from where you are going to where you want to go, but only so hard. */
fn steer(want: vec3f, vel: vec3f, speed: f32, force: f32) -> vec3f {
  let w = unit(want);
  if (dot(w, w) < 0.5) { return vec3f(0); }
  return capped(w * speed - vel, force);
}

/**
 * A slow wind: round an axis that itself turns, with eddies on it. It has to blow every way at once,
 * or the whole flock ends up on one side.
 */
fn wind(p: vec3f, t: f32) -> vec3f {
  let w = f32(u.seed) * 2.4 + t * 0.8;
  let axis = vec3f(cos(w) * 0.8, 0.7, sin(w) * 0.8);
  let q = p * 5.0;
  return cross(axis, p) * 2.6 + vec3f(
    sin(q.y + t) + cos(q.z * 1.3 - t * 0.7),
    sin(q.z + t * 0.9) + cos(q.x * 1.3 + t * 0.6),
    sin(q.x - t * 0.8) + cos(q.y * 1.3 + t),
  ) * 0.6;
}

/**
 * Most birds are born beside one that is already flying, so the flocks keep their shape however often
 * they are replaced. The rest are born anywhere. Neither
 * is born in front of a hunter if it can be helped.
 */
fn born(id: u32, clock: u32) -> Boid {
  var b: Boid;
  var best = -1.0;
  let s = u.seed * 7919u + id * 97u + clock * 131071u;
  let half = gridOf(id);
  let first = starts[half];
  let flying = starts[half + CELLS / 2u - 1u] - first;
  let alone = flying < 24u || hash(s + 40u) < 0.3;
  for (var k = 0u; k < 6u; k++) {
    let z = hash(s + k * 5u) * 2.0 - 1.0;
    let a = hash(s + k * 5u + 1u) * 6.28318;
    let r = pow(hash(s + k * 5u + 2u), 1.0 / 3.0);
    var p = vec3f(sqrt(1.0 - z * z) * vec2f(cos(a), sin(a)), z) * r;
    var v = p.yzx * u.cruise;
    if (alone) { p *= u.wall * 0.8; } else {
      let beside = sorted[first + min(u32(hash(s + k * 5u + 3u) * f32(flying)), flying - 1u)];
      p = beside.pos + p * u.cell;
      v = beside.vel;
    }
    var clear = u.sight * 0.5;
    for (var h = 0u; h < u.hunters; h++) { clear = min(clear, distance(p, hunters[h * HS].xyz)); }
    if (clear > best) { best = clear; b.pos = p; b.vel = v; }
  }
  b.reach = mix(0.4, 1.0, hash(s + 44u));
  b.rest = floor(mix(210.0, 540.0, hash(s + 45u)));
  b.id = f32(id);
  if (u.closed == 1u) {
    // It must be gone by its turn, and none is born just to die.
    let left = f32(u.period + turnOf(id) - clock) - 1.0;
    if (left - b.rest < 120.0) { b.rest = left; }
  }
  return b;
}

@compute @workgroup_size(64)
fn fly(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.prey) { return; }
  var b = boids[id.x];
  // Nothing has flown yet in the first loop: the birds arrive one by one.
  if (u.step < u.period && u.step < turnOf(id.x)) { return; }
  let clock = clockOf(id.x);
  if (b.rest <= 0.0 || clock == turnOf(id.x)) {
    b = born(id.x, clock);
    boids[id.x] = b;
    for (var k = 0u; k < u.tail; k++) { tails[id.x * u.tail + k] = vec4f(b.pos, 1.0); }
    return;
  }
  b.age += 1.0;
  b.rest -= 1.0;
  let grid = gridOf(id.x);
  let home = cellAt(b.pos);
  let personal = u.cell * 0.66;

  var apart = vec3f(0);
  var along = vec3f(0);
  var middle = vec3f(0);
  var seen = 0.0;
  var alarm = 0.0;
  for (var k = 0; k < 27; k++) {
    let c = home + vec3i(k % 3, (k / 3) % 3, k / 9) - 1;
    if (any(c < vec3i(0)) || any(c >= vec3i(i32(u.grid)))) { continue; }
    let start = starts[grid + indexOf(c)];
    let n = starts[grid + indexOf(c) + 1u] - start;
    // In a crowd a bird looks at a few of each cell, others every step.
    let look = min(n, 12u);
    let first = u32(hash(id.x * 31u + clock * 7u + u32(k)) * f32(n));
    for (var m = 0u; m < look; m++) {
      let o = sorted[start + (first + m) % n];
      let to = b.pos - o.pos;
      let d = length(to);
      if (d < 1e-7 || d > u.cell) { continue; }
      seen += 1.0;
      along += o.vel;
      middle += o.pos;
      alarm = max(alarm, o.panic);
      if (d < personal) { apart += to / (d * d); }
    }
  }

  // Some birds are bolder than others and let a hunter come close. They are the ones it catches.
  let sight = u.sight * mix(0.05, 1.0, sqrt(hash(id.x)));
  var fright = 0.0;
  var flee = vec3f(0);
  var mouth = vec4f(0);
  for (var h = 0u; h < u.hunters; h++) {
    let at = hunters[h * HS];
    let going = unit(hunters[h * HS + 1u].xyz);
    // Measured from the middle of the arrow head.
    let to = b.pos - at.xyz - going * u.hunterSize * 0.9;
    let d = length(to);
    if (d < u.hunterSize * u.bite) {
      mouth = vec4f(at.xyz + going * u.hunterSize * 0.6 + hunters[h * HS + 1u].xyz, 1.0);
      if (b.caught == 0.0) {
        b.caught = 1.0;
        b.rest = min(b.rest, SWALLOW);
        atomicAdd(&counts[CELLS + h], 1u);
      }
    }
    if (d < sight) {
      let near = 1.0 - d / sight;
      let out = to / d;
      // Away, and round: this wraps the flock about a hunter like a field about a magnet.
      flee += (out + cross(going, out) * u.swirl) * near;
      fright = max(fright, smoothstep(0.0, 0.7, near));
    }
  }
  // Fear passes from bird to bird, and wears off slowly.
  b.panic = max(max(fright, b.panic * 0.975), alarm * 0.94);

  let speed = mix(u.cruise, u.sprint, b.panic);
  var push = vec3f(0);
  if (seen > 0.0) {
    push += steer(apart, b.vel, speed, u.turning) * u.separation;
    push += steer(along, b.vel, speed, u.turning) * u.alignment;
    push += steer(middle / seen - b.pos, b.vel, speed, u.turning) * u.cohesion;
  }
  push += steer(wind(b.pos, f32(clock) * 0.002), b.vel, speed, u.turning) * u.flow;
  push += steer(flee, b.vel, speed, u.turning * 2.0) * u.fear * fright;
  let out = length(b.pos) / u.wall;
  push += steer(-b.pos, b.vel, speed, u.turning) * smoothstep(0.75, 1.1, out) * 3.0;

  b.vel = capped(b.vel + push, speed);
  let l = length(b.vel);
  b.vel *= max(l, speed * 0.5) / max(l, 1e-9);
  b.pos += b.vel;

  // A caught bird goes down with the hunter instead.
  if (b.caught == 1.0 && mouth.w == 1.0) { b.pos = mix(b.pos - b.vel, mouth.xyz, 0.2); }

  // How much of the flock stands between this bird and the light.
  var above = 0.0;
  for (var k = 1; k <= 5; k++) { above += crowdAt(b.pos + u.light.xyz * u.cell * f32(k) * 1.4); }
  let lit = exp(-above * u.shadow * 4000.0 / f32(u.prey));

  boids[id.x] = b;
  if (u.step % u.stride == 0u) {
    tails[id.x * u.tail + (u.step / u.stride) % u.tail] = vec4f(b.pos, lit);
  }
}

/** In a loop a hunter keeps to a bent, tilted circle that ends where it began. */
fn patrol(h: u32, l: u32) -> vec3f {
  let s = u.seed * 613u + h * 31u;
  let a = unit(vec3f(hash(s), hash(s + 1u), hash(s + 2u)) - 0.5);
  let b = unit(cross(a, vec3f(hash(s + 3u), hash(s + 4u), hash(s + 5u)) - 0.5));
  let c = cross(a, b);
  let t = (f32(l % u.period) / f32(u.period) + hash(s + 6u)) * 6.283185;
  let off = (vec3f(hash(s + 7u), hash(s + 8u), hash(s + 9u)) - 0.5) * 0.7;
  return off + (a * cos(t) + b * sin(t)) * mix(0.35, 0.55, hash(s + 10u))
    + c * 0.2 * sin(2.0 * t) + a * 0.1 * cos(3.0 * t);
}

@compute @workgroup_size(1)
fn stalk(@builtin(global_invocation_id) id: vec3u) {
  let o = id.x * HS;
  if (u.closed == 1u) {
    let l = u.step % u.period;
    let fed = hunters[o].w * 0.994 + f32(atomicExchange(&counts[CELLS + id.x], 0u));
    let p = patrol(id.x, l);
    hunters[o] = vec4f(p, fed);
    hunters[o + 1u] = vec4f(patrol(id.x, l + 1u) - p, 1.0 - exp(-fed * 0.02));
    if (u.step == 0u) {
      for (var k = 0u; k < HT; k++) {
        hunters[o + 2u + (HT - k) % HT] = vec4f(patrol(id.x, u.period - k * u.hunterStride), 1.0);
      }
    }
    if (u.step % u.hunterStride == 0u) {
      hunters[o + 2u + (u.step / u.hunterStride) % HT] = vec4f(p, 1.0);
    }
    return;
  }
  var at = hunters[o];
  var vel = hunters[o + 1u].xyz;
  let fed = at.w * 0.994 + f32(atomicExchange(&counts[CELLS + id.x], 0u));
  let full = 1.0 - exp(-fed * 0.02);
  let going = unit(vel);

  // Towards the thickest part of the flock that is ahead.
  var want = vec3f(0);
  let home = cellAt(at.xyz);
  for (var z = -9; z <= 9; z++) { for (var y = -9; y <= 9; y++) { for (var x = -9; x <= 9; x++) {
    let n = crowd(home + vec3i(x, y, z));
    let to = vec3f(f32(x), f32(y), f32(z));
    let d = length(to);
    if (n == 0.0 || d < 1.0) { continue; }
    want += to / d * n / (d + 3.0) * (1.2 + dot(to / d, going));
  } } }

  // A hungry hunter is quicker and turns harder than a full one.
  let speed = u.hunt * mix(1.25, 0.6, full);
  let force = u.hunt * 0.02;
  var push = steer(want, vel, speed, force) * mix(1.0, 0.3, full);
  push += steer(wind(at.xyz * 0.8 + 9.0, u.time * 0.1), vel, speed, force) * 0.6;
  for (var h = 0u; h < u.hunters; h++) {
    if (h == id.x) { continue; }
    let to = at.xyz - hunters[h * HS].xyz;
    let d = length(to);
    push += steer(to, vel, speed, force) * 2.0 * smoothstep(0.7, 0.2, d);
  }
  push += steer(-at.xyz, vel, speed, force) * 4.0 * smoothstep(0.65, 1.05, length(at.xyz) / u.wall);
  vel = capped(vel + push, speed);
  vel *= max(length(vel), speed * 0.7) / max(length(vel), 1e-9);

  hunters[o] = vec4f(at.xyz + vel, fed);
  hunters[o + 1u] = vec4f(vel, full);
  if (u.step % u.hunterStride == 0u) {
    hunters[o + 2u + (u.step / u.hunterStride) % HT] = vec4f(at.xyz + vel, 1.0);
  }
}
`;

/**
 * Everything on screen is a distance field: rounded cones for heads, capsules for tails, spheres for
 * the dots. Each gets a quad just big enough to hold it, and the pixels in the quad follow their own
 * ray to the surface. So edges are sharp at any size, and shapes cut into each other truly.
 */
export const drawWgsl = /* wgsl */ `
${uniforms}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> boids: array<Boid>;
@group(0) @binding(2) var<storage, read> tails: array<vec4f>;
@group(0) @binding(3) var<storage, read> hunters: array<vec4f>;

const QUAD = array<vec2f, 4>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(1, 1));

fn project(p: vec3f) -> vec4f {
  let q = p - u.eye.xyz;
  let z = dot(q, u.fwd.xyz);
  let xy = vec2f(dot(q, u.right.xyz), dot(q, u.up.xyz)) * u.fwd.w;
  return vec4f(xy * vec2f(u.res.y / u.res.x, 1.0), 0.5 * z, z);
}
/** The size of a pixel at a depth. */
fn pixel(z: f32) -> f32 { return 2.0 * z / (u.fwd.w * u.res.y); }
fn ramp(t: f32) -> vec3f {
  let x = clamp(t, 0.0, 1.0) * 15.0;
  let i = u32(min(x, 14.0));
  return mix(u.ramp[i].rgb, u.ramp[i + 1u].rgb, x - f32(i));
}
/** The lit side keeps the palette's own colour, as flat as in the 2D sketch. */
fn shaded(base: vec3f, n: vec3f, lit: f32, z: f32) -> vec3f {
  let side = 1.0 - smoothstep(-0.5, 0.45, dot(n, u.light.xyz));
  let gloom = 1.0 - (1.0 - side * u.shade) * lit;
  let col = mix(base, base * u.dark.rgb, gloom);
  let far = smoothstep(length(u.eye.xyz) - 0.5 * u.wall, length(u.eye.xyz) + 1.1 * u.wall, z);
  return mix(col, u.bg.rgb, far * u.fog);
}

struct Tail {
  @builtin(position) pos: vec4f,
  @location(0) at: vec3f,
  @location(1) @interpolate(flat) a: vec4f,
  @location(2) @interpolate(flat) b: vec4f,
  /** Where along the gradient both ends are, the light, and what it is. */
  @location(3) @interpolate(flat) t: vec4f,
};
const NOTHING = Tail(vec4f(2, 2, 2, 1), vec3f(0), vec4f(0), vec4f(0), vec4f(0));

fn capsule(vi: u32, a: vec4f, b: vec4f, t: vec4f) -> Tail {
  let see = normalize(u.eye.xyz - a.xyz);
  var side = cross(see, b.xyz - a.xyz);
  side = select(u.right.xyz, side / max(length(side), 1e-12), length(side) > 1e-9);
  let on = cross(side, see);
  let q = QUAD[vi];
  let end = select(a, b, q.y > 0.0);
  let r = max(a.w, b.w) * 1.1 + 1.5 * pixel(distance(u.eye.xyz, end.xyz));
  let p = end.xyz + (side * q.x + on * q.y) * r;
  return Tail(project(p), p, a, b, t);
}

fn behind(i: u32, j: u32) -> vec4f {
  if (j == 0u) { return vec4f(boids[i].pos, tails[i * u.tail + (u.step / u.stride) % u.tail].w); }
  return tails[i * u.tail + (u.step / u.stride + u.tail - (j - 1u)) % u.tail];
}

@vertex fn preyTail(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> Tail {
  let i = n / u.tail;
  let j = n % u.tail;
  let since = f32(u.step % u.stride);
  // Every tail covers a stretch of time, so a long tail is a fast bird.
  let span = f32((u.tail - 1u) * u.stride) * boids[i].reach * tailOf(boids[i]);
  if (boids[i].age < 0.0 || span <= 0.0) { return NOTHING; }
  let ta = select(since + f32(j - 1u) * f32(u.stride), 0.0, j == 0u) / span;
  var tb = (since + f32(j) * f32(u.stride)) / span;
  if (ta >= 1.0) { return NOTHING; }
  let a = behind(i, j);
  var b = behind(i, j + 1u);
  if (tb > 1.0) { b = mix(a, b, (1.0 - ta) / (tb - ta)); tb = 1.0; }
  let r = u.size * u.thick * headOf(boids[i]);
  return capsule(vi, vec4f(a.xyz, r * thin(ta)), vec4f(b.xyz, r * thin(tb)), vec4f(ta, tb, a.w, 0));
}
/** The head swells as it is born and is the last to go; a caught bird goes all at once. */
fn headOf(b: Boid) -> f32 {
  let last = select(smoothstep(0.0, 24.0, b.rest), b.rest / SWALLOW, b.caught == 1.0);
  return max(smoothstep(-1.0, 45.0, b.age) * last, 0.0);
}
/** As in the first sketch, an old bird draws in its tail before its head fades. */
fn tailOf(b: Boid) -> f32 {
  return select(smoothstep(10.0, 90.0, b.rest), b.rest / SWALLOW, b.caught == 1.0);
}
fn thin(t: f32) -> f32 { return sqrt(max(1.0 - t * t, 0.0)); }

@vertex fn hunterTail(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> Tail {
  let o = (n / HT) * HS;
  let j = n % HT;
  let last = u.step / u.hunterStride;
  let since = f32(u.step % u.hunterStride);
  let span = f32((HT - 1u) * u.hunterStride);
  let ta = select(since + f32(j - 1u) * f32(u.hunterStride), 0.0, j == 0u) / span;
  let tb = (since + f32(j) * f32(u.hunterStride)) / span;
  if (ta >= 1.0) { return NOTHING; }
  var a = hunters[o + 2u + (last + HT - (j - 1u)) % HT].xyz;
  if (j == 0u) { a = hunters[o].xyz; }
  let b = hunters[o + 2u + (last + HT - j) % HT].xyz;
  let r = u.hunterSize * grown(hunters[o + 1u].w) * u.thick;
  return capsule(vi, vec4f(a, r * thin(ta)), vec4f(b, r * thin(tb)), vec4f(ta, tb, 1, 1));
}
fn grown(full: f32) -> f32 { return 1.0 + 0.35 * full; }

/** The dot grid the first sketch flies over, hung behind the flock and square to the eye. */
@vertex fn dots(@builtin(vertex_index) vi: u32, @builtin(instance_index) n: u32) -> Tail {
  let grid = 64u;
  let q = (vec2f(f32(n % grid), f32(n / grid)) / f32(grid - 1u) * 2.0 - 1.0) * 0.9;
  let z = u.far * 0.98;
  let s = vec2f(q.x * u.res.x / u.res.y, q.y) * z / u.fwd.w;
  let p = u.eye.xyz + u.fwd.xyz * z + u.right.xyz * s.x + u.up.xyz * s.y;
  let r = 0.0019 * z / u.fwd.w * 2.0 * u.dots;
  return capsule(vi, vec4f(p, r), vec4f(p, r), vec4f(0, 0, 1, 2));
}

struct Out { @location(0) color: vec4f, @builtin(frag_depth) depth: f32 };

/** The nearest a ray comes to a capsule has a closed form, so tails need no marching. */
@fragment fn tail(in: Tail) -> Out {
  let rd = normalize(in.at - u.eye.xyz);
  let ba = in.b.xyz - in.a.xyz;
  let oa = in.at - in.a.xyz;
  let along = dot(ba, rd);
  let room = dot(ba, ba) - along * along;
  var s = 0.0;
  if (room > 1e-14) { s = clamp((dot(ba, oa) - along * dot(rd, oa)) / room, 0.0, 1.0); }
  let axis = in.a.xyz + ba * s;
  let p = in.at + rd * dot(axis - in.at, rd);
  let d = distance(p, axis);
  let z = dot(p - u.eye.xyz, u.fwd.xyz);
  let px = pixel(z);
  let real = mix(in.a.w, in.b.w, s);
  // Too thin to hold a pixel: keep it a pixel wide and let less of it through.
  let r = max(real, px * 0.5);
  let cover = clamp((r - d) / px + 0.5, 0.0, 1.0) * min(real / r + 0.15, 1.0);
  if (cover < 0.03) { discard; }
  // From the nearest point, back along the ray to the skin: the side of the capsule, or else its end.
  let long = dot(ba, ba);
  let half = sqrt(max(r * r - d * d, 0.0));
  let back = half * sqrt(long / max(room, 1e-14));
  let h = dot(p - rd * back - in.a.xyz, ba) / max(long, 1e-14);
  var skin = p - rd * back;
  var core = in.a.xyz + ba * h;
  if (room < 1e-14 || h < 0.0 || h > 1.0) {
    core = select(in.a.xyz, in.b.xyz, h > 1.0 || (room < 1e-14 && along < 0.0));
    let mid = in.at + rd * dot(core - in.at, rd);
    let off = distance(mid, core);
    skin = mid - rd * sqrt(max(r * r - off * off, 0.0));
  }
  let n = normalize(skin - core);
  let deep = dot(skin - u.eye.xyz, u.fwd.xyz);
  let t = mix(in.t.x, in.t.y, clamp(h, 0.0, 1.0));
  var col = shaded(ramp(t), n, in.t.z, z);
  if (in.t.w == 1.0) { col = shaded(mix(u.hunterHead.rgb, ramp(t), smoothstep(0.0, 0.5, t)), n, 1.0, z); }
  if (in.t.w == 2.0) { col = u.dot.rgb; }
  return Out(vec4f(col, cover), clamp(deep / u.far, 0.0, 1.0));
}

struct Head {
  @builtin(position) pos: vec4f,
  @location(0) at: vec3f,
  /** The middle of its base and its size, then which way it points and its light. */
  @location(1) @interpolate(flat) base: vec4f,
  @location(2) @interpolate(flat) dir: vec4f,
  @location(3) @interpolate(flat) color: vec3f,
};
fn headQuad(vi: u32, base: vec4f, dir: vec4f, color: vec3f) -> Head {
  let middle = base.xyz + dir.xyz * base.w * 0.8;
  let see = normalize(u.eye.xyz - middle);
  let x = normalize(cross(u.up.xyz, see));
  let q = QUAD[vi] * (base.w * 1.45 + 1.5 * pixel(distance(u.eye.xyz, middle)));
  let p = middle + x * q.x + cross(see, x) * q.y;
  return Head(project(p), p, base, dir, color);
}
@vertex fn preyHead(@builtin(vertex_index) vi: u32, @builtin(instance_index) i: u32) -> Head {
  let b = boids[i];
  let size = u.size * headOf(b);
  if (b.age < 0.0 || size <= 0.0) { return Head(vec4f(2, 2, 2, 1), vec3f(0), vec4f(0), vec4f(0), vec3f(0)); }
  return headQuad(vi, vec4f(b.pos, size), vec4f(normalize(b.vel), behind(i, 0u).w), u.head.rgb);
}
@vertex fn hunterHead(@builtin(vertex_index) vi: u32, @builtin(instance_index) i: u32) -> Head {
  let v = hunters[i * HS + 1u];
  let at = hunters[i * HS].xyz;
  let size = u.hunterSize * grown(v.w);
  return headQuad(vi, vec4f(at, size), vec4f(normalize(v.xyz), 1.0), u.hunterHead.rgb);
}

/** The first sketch's triangle, turned about its axis: 0.87 across at the base and 1.87 tall. */
fn arrow(p: vec3f, dir: vec3f) -> f32 {
  let y = dot(p, dir);
  let q = vec2f(length(p - dir * y), 1.866 - y);
  let w = vec2f(0.8, 1.8);
  let e = q - vec2f(0, 0.066);
  let a = e - w * clamp(dot(e, w) / dot(w, w), 0.0, 1.0);
  let b = e - w * vec2f(clamp(e.x / w.x, 0.0, 1.0), 1.0);
  let d = min(dot(a, a), dot(b, b));
  let s = max(e.x * w.y - e.y * w.x, e.y - w.y);
  let cone = sqrt(d) * sign(s) - 0.066;
  let neck = max(length(p - dir * y) - u.thick, max(y - 0.3, -y - 0.5));
  let k = 0.16;
  let h = max(k - abs(cone - neck), 0.0) / k;
  return min(cone, neck) - h * h * k * 0.25;
}
@fragment fn head(in: Head) -> Out {
  let rd = normalize(in.at - u.eye.xyz);
  let size = in.base.w;
  let ro = (in.at - in.base.xyz) / size - rd * 2.0;
  let z0 = dot(in.at - u.eye.xyz, u.fwd.xyz);
  let px = pixel(z0) / size;
  var t = 0.0;
  var near = 9.0;
  var best = 0.0;
  for (var i = 0; i < 28; i++) {
    let d = arrow(ro + rd * t, in.dir.xyz);
    if (d < near) { near = d; best = t; }
    if (d < 0.004 || t > 4.0) { break; }
    t += d;
  }
  let cover = clamp(1.0 - (near - 0.004) / px, 0.0, 1.0);
  if (cover < 0.03) { discard; }
  let p = ro + rd * best;
  let e = vec2f(0.01, -0.01);
  let n = normalize(
    e.xyy * arrow(p + e.xyy, in.dir.xyz) + e.yyx * arrow(p + e.yyx, in.dir.xyz) +
    e.yxy * arrow(p + e.yxy, in.dir.xyz) + e.xxx * arrow(p + e.xxx, in.dir.xyz));
  let z = dot(in.base.xyz + p * size - u.eye.xyz, u.fwd.xyz);
  return Out(vec4f(shaded(in.color, n, in.dir.w, z), cover), clamp(z / u.far, 0.0, 1.0));
}
`;
