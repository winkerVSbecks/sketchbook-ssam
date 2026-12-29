// The GPU half of flock-nalee: two compute passes that move the flock over the lattice, and a
// draw that turns the finished lattice into lines.
//
// A step is `steer`, then `commit`. In `steer` every bird reads the same frozen lattice, works out
// where the flock wants it to go and which free cell that leaves it, and bids for that cell. Two
// birds can want the same cell in the same step, so a bid is an atomicMax of a ticket no other bird
// holds. In `commit` a bird looks at the cell it bid on: if its own ticket is there it moves in,
// and if not it stays put and asks again next step. Diagonals cross in the corner between four
// cells, so a diagonal move has to win that corner as well, once and for good.

/** Bytes in the shared uniform block, a bird, and a bid. */
export const UNIFORM_BYTES = 192;
export const BIRD_BYTES = 48;
export const BID_BYTES = 32;

const uniforms = /* wgsl */ `
struct U {
  grid: vec2u,
  birds: u32,
  step: u32,

  seed: u32,
  reach: i32,
  directions: u32,
  stub: u32,

  separation: f32,
  alignment: f32,
  cohesion: f32,
  turning: f32,

  wake: f32,
  wakeLength: f32,
  walls: f32,
  hug: f32,

  wander: f32,
  recruit: f32,
  settle: f32,
  personal: f32,

  canvas: vec2f,
  time: f32,
  wipe: f32,

  pitch: f32,
  weight: f32,
  glow: f32,
  inkCount: f32,

  bg: vec4f,
  head: vec4f,
  origin: vec2f,
  early: f32,
  late: f32,
  quiet: f32,
  catching: f32,
  chase: f32,
  hunters: u32,
  size: u32,
};

/** ink: flock + 1, or 0 while the cell is free. back: which way the line came from, 8 for a line's
 * first cell. born: the step it was claimed. line: the step its line began. */
struct Cell { ink: u32, back: u32, born: u32, line: u32 };

const DIRS = array<vec2i, 8>(
  vec2i(1, 0), vec2i(1, 1), vec2i(0, 1), vec2i(-1, 1),
  vec2i(-1, 0), vec2i(-1, -1), vec2i(0, -1), vec2i(1, -1),
);
const NONE = 0xffffffffu;

/** Every so many flocks, one hunts. */
fn hunts(flock: u32) -> bool { return u.chase > 0.0 && flock % u.hunters == 0u; }
`;

const simulation = /* wgsl */ `
${uniforms}

struct Bird {
  vel: vec2f,
  tailVel: vec2f,
  cell: u32,
  tail: u32,
  flock: u32,
  length: u32,
  line: u32,
  alive: u32,
  flipped: u32,
  /** The flock this bird hunts, plus one, or 0. */
  prey: u32,
};

struct Bid { vel: vec2f, cell: u32, corner: u32, back: u32, flock: u32, kind: u32, ticket: u32 };

const WAIT = 0u;
const MOVE = 1u;
const SPAWN = 2u;
const FLIP = 3u;
const STOP = 4u;

fn at(p: vec2i) -> u32 { return u32(p.y) * u.grid.x + u32(p.x); }
fn place(i: u32) -> vec2i { return vec2i(i32(i % u.grid.x), i32(i / u.grid.x)); }
fn inside(p: vec2i) -> bool { return all(p >= vec2i(0)) && all(p < vec2i(u.grid)); }
/** The corner a diagonal move from p passes through. */
fn cornerOf(p: vec2i, d: vec2i) -> u32 {
  let c = p + max(d, vec2i(0));
  return u32(c.y) * (u.grid.x + 1u) + u32(c.x);
}

fn mixBits(n: u32) -> u32 {
  var x = n;
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
fn random(a: u32, b: u32) -> u32 { return mixBits(mixBits(mixBits(a + u.seed * 7919u) + b) + u.step); }
fn unit(n: u32) -> f32 { return f32(n >> 8u) / 16777216.0; }

fn safe(v: vec2f, other: vec2f) -> vec2f {
  let l = length(v);
  if (l < 1e-5) { return other; }
  return v / l;
}
`;

export const steerWgsl = /* wgsl */ `
${simulation}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> birds: array<Bird>;
@group(0) @binding(2) var<storage, read> cells: array<Cell>;
@group(0) @binding(3) var<storage, read> heads: array<vec4f>;
@group(0) @binding(4) var<storage, read> corners: array<u32>;
@group(0) @binding(5) var<storage, read_write> bids: array<Bid>;
@group(0) @binding(6) var<storage, read_write> claims: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> cornerClaims: array<atomic<u32>>;

fn isFree(p: vec2i) -> bool { return inside(p) && cells[at(p)].ink == 0u; }

/** Reynolds' steering: how far to bend towards a wish, never more than \`turning\`. */
fn bend(wish: vec2f, vel: vec2f) -> vec2f {
  if (dot(wish, wish) < 1e-8) { return vec2f(0.0); }
  let s = normalize(wish) - vel;
  return s * min(1.0, u.turning / max(length(s), 1e-5));
}

/** A slow turn the whole flock shares, so it swoops instead of flying straight. */
fn swoop(flock: u32) -> f32 {
  let t = f32(u.step) / 24.0;
  let k = u32(t);
  let salt = mixBits(flock * 977u + u.seed * 7919u);
  let a = unit(mixBits(salt + k)) - 0.5;
  let b = unit(mixBits(salt + k + 1u)) - 0.5;
  return mix(a, b, smoothstep(0.0, 1.0, fract(t))) * 2.0 * u.wander;
}

/** Where to fly to cut off the nearest bird of the hunted flock. Its own cells are taken, so there
 * is no catching it from behind: a hunter aims for where it is going. */
fn ambush(bird: Bird) -> vec2f {
  if (bird.prey == 0u || !hunts(bird.flock)) { return vec2f(0.0); }
  let here = vec2f(place(bird.cell));
  var near = 1e9;
  var wish = vec2f(0.0);
  for (var k = 0u; k < u.size; k++) {
    let other = birds[(bird.prey - 1u) * u.size + k];
    if (other.alive == 0u || other.flock != bird.prey - 1u) { continue; }
    let to = vec2f(place(other.cell)) - here;
    let d = length(to);
    if (d < near) {
      near = d;
      wish = to + other.vel * d * 0.6;
    }
  }
  return wish;
}

fn flocking(bird: Bird) -> vec2f {
  let here = place(bird.cell);
  var apart = vec2f(0.0);
  var along = vec2f(0.0);
  var middle = vec2f(0.0);
  var crowd = vec2f(0.0);
  var flee = vec2f(0.0);
  let r2 = u.reach * u.reach;
  for (var y = -u.reach; y <= u.reach; y++) {
    for (var x = -u.reach; x <= u.reach; x++) {
      let o = vec2i(x, y);
      let q = x * x + y * y;
      if (q == 0 || q > r2) { continue; }
      let d = sqrt(f32(q));
      let v = vec2f(o);
      let p = here + o;
      // what is behind a bird cannot block it
      let ahead = max(0.0, dot(v / d, bird.vel));
      if (!inside(p)) { crowd -= v / (d * d) * ahead; continue; }
      let i = at(p);
      let cell = cells[i];
      if (cell.ink == 0u) { continue; }
      crowd -= v / (d * d) * ahead;
      let head = heads[i];
      if (head.z > 0.0) {
        if (d < u.personal) { apart -= v / (d * d); }
        if (u32(head.z) == bird.flock + 1u) {
          along += head.xy;
          middle += v;
        } else {
          // a passing flock's heading rubs off
          along += head.xy * u.catching;
          if (hunts(u32(head.z) - 1u) && !hunts(bird.flock)) { flee -= v / (d * d); }
        }
      } else if (cell.back < 8u) {
        // the line a flockmate left is still a flockmate, fading as it ages; another flock's line
        // counts only as far as headings are catching
        let kin = select(u.catching, 1.0, cell.ink == bird.flock + 1u);
        var way = -normalize(vec2f(DIRS[cell.back]));
        way *= sign(dot(way, bird.vel) + 1e-4);
        along += way * kin * u.wake / d * exp(-f32(u.step - cell.born) / u.wakeLength);
      }
    }
  }
  var vel = bird.vel
    + bend(apart, bird.vel) * u.separation
    + bend(along, bird.vel) * u.alignment
    + bend(middle, bird.vel) * u.cohesion
    + bend(crowd, bird.vel) * u.walls
    + bend(ambush(bird), bird.vel) * u.chase
    + bend(flee, bird.vel) * u.chase;
  let a = swoop(bird.flock);
  vel = vec2f(vel.x * cos(a) - vel.y * sin(a), vel.x * sin(a) + vel.y * cos(a));
  return safe(vel, bird.vel);
}

fn neighbours(p: vec2i) -> f32 {
  var n = 0.0;
  for (var k = 0u; k < 8u; k++) { n += select(1.0, 0.0, isFree(p + DIRS[k])); }
  return n / 8.0;
}

fn bidFor(i: u32, bid: Bid) {
  var b = bid;
  // the low bits are the bird's own number, so no two tickets are ever equal
  b.ticket = (random(i, 11u) & 0xffff0000u) | (i + 1u);
  atomicMax(&claims[b.cell], b.ticket);
  if (b.corner != NONE) { atomicMax(&cornerClaims[b.corner], b.ticket); }
  bids[i] = b;
}

fn fly(i: u32, bird: Bird) {
  let vel = flocking(bird);
  let here = place(bird.cell);
  let hop = 8u / u.directions;
  var best = -1e9;
  var bid = Bid(vel, 0u, NONE, 8u, bird.flock, STOP, 0u);
  for (var k = 0u; k < 8u; k += hop) {
    let d = DIRS[k];
    let p = here + d;
    let way = normalize(vec2f(d));
    let along = dot(way, vel);
    if (along < -0.01 || !isFree(p)) { continue; }
    var corner = NONE;
    if (k % 2u == 1u) {
      corner = cornerOf(here, d);
      if (corners[corner] != 0u) { continue; }
    }
    let score = along + u.hug * neighbours(p);
    if (score > best) {
      best = score;
      bid = Bid(safe(mix(vel, way, 0.35), way), at(p), corner, (k + 4u) % 8u, bird.flock, MOVE, 0u);
    }
  }
  if (bid.kind == MOVE) { bidFor(i, bid); return; }
  // Boxed in. A line that barely started gets to grow from its other end.
  if (bird.flipped == 0u && bird.length < u.stub) { bid.kind = FLIP; }
  bids[i] = bid;
}

/** A grounded bird goes back up beside a flockmate, or failing that into any hole left. */
fn rejoin(i: u32, bird: Bird) {
  bids[i] = Bid(vec2f(1.0, 0.0), 0u, NONE, 8u, bird.flock, WAIT, 0u);
  if (unit(random(i, 1u)) < u.recruit) {
    for (var k = 0u; k < 48u; k++) {
      let mate = birds[random(i, 100u + k) % u.birds];
      if (mate.alive == 0u || mate.flock != bird.flock) { continue; }
      let r = random(i, 200u + k);
      let p = place(mate.cell) + vec2i(i32(r % 7u) - 3, i32((r >> 8u) % 7u) - 3);
      if (isFree(p)) {
        bidFor(i, Bid(mate.vel, at(p), NONE, 8u, bird.flock, SPAWN, 0u));
        return;
      }
    }
  }
  if (unit(random(i, 2u)) >= u.settle) { return; }
  let total = u.grid.x * u.grid.y;
  let start = random(i, 3u) % total;
  for (var k = 0u; k < 96u; k++) {
    let c = (start + k) % total;
    if (cells[c].ink != 0u) { continue; }
    // take the colour and the heading of the line next to the hole
    var flock = bird.flock;
    let a = unit(random(i, 4u)) * 6.2831853;
    var vel = vec2f(cos(a), sin(a));
    var near = 1e9;
    for (var y = -2; y <= 2; y++) {
      for (var x = -2; x <= 2; x++) {
        let p = place(c) + vec2i(x, y);
        let d = f32(x * x + y * y) + unit(random(i, 300u + u32((y + 2) * 5 + x + 2))) * 0.9;
        if (d >= near || !inside(p)) { continue; }
        let cell = cells[at(p)];
        if (cell.ink == 0u || cell.back > 7u) { continue; }
        near = d;
        flock = cell.ink - 1u;
        vel = -normalize(vec2f(DIRS[cell.back]));
      }
    }
    bidFor(i, Bid(vel, c, NONE, 8u, flock, SPAWN, 0u));
    return;
  }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u.birds) { return; }
  let bird = birds[id.x];
  if (bird.alive == 1u) { fly(id.x, bird); } else { rejoin(id.x, bird); }
}
`;

export const commitWgsl = /* wgsl */ `
${simulation}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read_write> birds: array<Bird>;
@group(0) @binding(2) var<storage, read_write> cells: array<Cell>;
@group(0) @binding(3) var<storage, read_write> heads: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> corners: array<u32>;
@group(0) @binding(5) var<storage, read> bids: array<Bid>;
@group(0) @binding(6) var<storage, read_write> claims: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read_write> cornerClaims: array<atomic<u32>>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= u.birds) { return; }
  let bid = bids[i];
  var bird = birds[i];

  if (bid.kind == MOVE || bid.kind == SPAWN) {
    if (atomicLoad(&claims[bid.cell]) != bid.ticket) { return; }
    if (bid.corner != NONE) {
      if (atomicLoad(&cornerClaims[bid.corner]) != bid.ticket) { return; }
      corners[bid.corner] = 1u;
    }
    if (bid.kind == MOVE) {
      heads[bird.cell] = vec4f(0.0);
      bird.length += 1u;
    } else {
      // a bird that settles with another flock gives up the hunt
      if (bird.flock != bid.flock) { bird.prey = 0u; }
      bird.flock = bid.flock;
      bird.tail = bid.cell;
      bird.tailVel = -bid.vel;
      bird.length = 1u;
      bird.line = u.step;
      bird.alive = 1u;
      bird.flipped = 0u;
    }
    bird.vel = bid.vel;
    bird.cell = bid.cell;
    cells[bid.cell] = Cell(bird.flock + 1u, bid.back, u.step, bird.line);
    heads[bid.cell] = vec4f(bird.vel, f32(bird.flock + 1u), 0.0);
  } else if (bid.kind == FLIP) {
    heads[bird.cell] = vec4f(0.0);
    bird.cell = bird.tail;
    bird.vel = bird.tailVel;
    bird.flipped = 1u;
    heads[bird.cell] = vec4f(bird.vel, f32(bird.flock + 1u), 0.0);
  } else if (bid.kind == STOP) {
    heads[bird.cell] = vec4f(0.0);
    bird.alive = 0u;
  }
  birds[i] = bird;
}
`;

export const drawWgsl = /* wgsl */ `
${uniforms}
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> cells: array<Cell>;
@group(0) @binding(2) var<storage, read> inks: array<vec4f>;

@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

/** Hunting flocks share the first ink, so a chase can be told from two flocks passing. */
fn inkOf(flock: u32) -> u32 {
  let n = u32(u.inkCount);
  if (u.chase <= 0.0 || n < 2u) { return flock % n; }
  if (hunts(flock)) { return 0u; }
  return 1u + flock % (n - 1u);
}

@fragment
fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  // one cell is one unit, with its centre on the half
  let p = (pos.xy - u.origin) / u.pitch;
  let here = vec2i(floor(p));
  let soft = 0.5 / u.pitch;
  let radius = u.weight * 0.5;
  var color = u.bg.rgb;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let c = here + vec2i(x, y);
      if (any(c < vec2i(0)) || any(c >= vec2i(u.grid))) { continue; }
      let cell = cells[u32(c.y) * u.grid.x + u32(c.x)];
      if (cell.ink == 0u) { continue; }
      // a cell is drawn over the step it was claimed in, and wiped the same way
      let grown = u.time - f32(cell.born) + 1.0;
      let gone = u.wipe - f32(cell.born) + 1.0;
      if (grown <= 0.0 || gone >= 1.0) { continue; }
      let to = vec2f(c) + 0.5;
      var a = to;
      var b = to;
      if (cell.back < 8u) {
        let start = to + vec2f(DIRS[cell.back]);
        a = mix(start, to, clamp(gone, 0.0, 1.0));
        b = mix(start, to, clamp(grown, 0.0, 1.0));
      }
      let ab = b - a;
      let h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
      let d = length(p - a - ab * h);
      let cover = 1.0 - smoothstep(-soft, soft, d - radius);
      if (cover <= 0.0) { continue; }
      // the bird itself is the bright end of its line
      let fresh = exp(-max(grown - 1.0, 0.0) / max(u.glow, 1e-3)) * step(1e-3, u.glow);
      let late = smoothstep(u.early, max(u.late, u.early + 1.0), f32(cell.line));
      let ink = mix(inks[inkOf(cell.ink - 1u)].rgb, u.bg.rgb, late * u.quiet);
      color = mix(color, mix(ink, u.head.rgb, fresh), cover);
    }
  }
  return vec4f(color, 1.0);
}
`;
