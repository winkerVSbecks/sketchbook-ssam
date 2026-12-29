/**
 * The geometry of a stepwell after Chand Baori at Abhaneri, shared by `volumetric.ts` and `pixel.ts`.
 * No DOM, so it also runs in Node (see `scripts/stepwell-smoke.ts`).
 *
 * The well is a square pit that widens by one terrace per tier. Against the wall of every tier stand
 * double flights: steps climb from both sides, along the wall, to a landing that is level with the
 * terrace above. Seen from across the well each pair is a triangle, and the triangles stack into the
 * zigzag. Everything is axis-aligned boxes.
 *
 * Space is `[x, y, z]` with z up, the pool centred on the origin and the lowest terrace at z = 0. One
 * unit is about a metre.
 */
export interface WellShape {
  /** Flights of stairs from the pool to the rim. */
  tiers: number;
  /** Height of a tier. */
  rise: number;
  /** Risers in a flight. */
  steps: number;
  /** Depth of a step, along the wall. */
  tread: number;
  /** Length of the landing where two flights meet. */
  landing: number;
  /** Length of terrace between one pair of flights and the next. */
  gap: number;
  /** Width of a flight, out from the wall. */
  stair: number;
  /** Width of the terrace in front of the flights. */
  ledge: number;
  /** Half the width of the pool. */
  pool: number;
}

export const chandBaori: WellShape = {
  tiers: 13,
  rise: 1.5,
  steps: 7,
  tread: 0.33,
  landing: 0.45,
  gap: 0.25,
  stair: 0.7,
  ledge: 0.38,
  pool: 4,
};

export type Vec3 = [number, number, number];

export interface Box {
  min: Vec3;
  max: Vec3;
}

/** The four walls, by the direction from the pool to the wall. */
export type Side = '-x' | '+x' | '-y' | '+y';
export const SIDES: readonly Side[] = ['-x', '+x', '-y', '+y'];

/** How much wider the well gets, on each side, with every tier. */
export const setback = (shape: WellShape): number => shape.stair + shape.ledge;

/** Distance from the centre to the inner edge of terrace `tier`; `tiers` gives the rim. */
export const edgeOf = (shape: WellShape, tier: number): number =>
  shape.pool + tier * setback(shape);

/** Length along the wall from one landing to the next. */
export const unitOf = (shape: WellShape): number =>
  shape.landing + 2 * (shape.steps - 1) * shape.tread + shape.gap;

/** Distance from the middle of the wall to where the flights of a tier end, near the corner. */
export function reachOf(shape: WellShape, tier: number): number {
  const half = unitOf(shape) / 2;
  const room = edgeOf(shape, tier) + shape.ledge * 0.5;
  // whole flights only, so none is cut off half way up
  return Math.max(1, Math.floor((room + shape.gap / 2) / half)) * half;
}

/** Height of the stairs above their terrace, `u` along the wall from its middle. */
export function climb(shape: WellShape, u: number): number {
  const unit = unitOf(shape);
  const off = Math.abs(u - Math.round(u / unit) * unit) - shape.landing / 2;
  const down = off <= 0 ? 0 : Math.floor(off / shape.tread) + 1;
  return (Math.max(0, shape.steps - down) / shape.steps) * shape.rise;
}

/** A box given along the wall (`u`), out from the centre (`r`) and up, turned to face a side. */
export function onSide(side: Side, u: [number, number], r: [number, number], z: [number, number]): Box {
  const out = side[0] === '-' ? ([-r[1], -r[0]] as const) : r;
  const [x, y] = side[1] === 'x' ? [out, u] : [u, out];
  return { min: [x[0], y[0], z[0]], max: [x[1], y[1], z[1]] };
}

/** The same turn for a single point. */
export function pointOn(side: Side, u: number, r: number, z: number): Vec3 {
  const out = side[0] === '-' ? -r : r;
  return side[1] === 'x' ? [out, u, z] : [u, out, z];
}

/** Every flight against one side. */
export function flights(shape: WellShape, side: Side): Box[] {
  const { tiers, rise, steps, tread, landing, ledge } = shape;
  const unit = unitOf(shape);
  const boxes: Box[] = [];
  for (let tier = 0; tier < tiers; tier++) {
    const r: [number, number] = [edgeOf(shape, tier) + ledge, edgeOf(shape, tier + 1)];
    const reach = reachOf(shape, tier);
    const z = tier * rise;
    const add = (from: number, to: number, height: number) => {
      const u: [number, number] = [Math.max(from, -reach), Math.min(to, reach)];
      if (u[1] - u[0] > 1e-6) boxes.push(onSide(side, u, r, [z, z + height]));
    };
    const last = Math.ceil(reach / unit);
    for (let i = -last; i <= last; i++) {
      const at = i * unit;
      add(at - landing / 2, at + landing / 2, rise);
      for (let step = 1; step < steps; step++) {
        const near = landing / 2 + (step - 1) * tread;
        const height = (rise * (steps - step)) / steps;
        add(at + near, at + near + tread, height);
        add(at - near - tread, at - near, height);
      }
    }
  }
  return boxes;
}

/**
 * The terraces, each a slab with a square hole, from the floor of the pool up to the rim. The rim runs
 * out to `outer`, and the pool is `deep` below the lowest terrace.
 */
export function terraces(shape: WellShape, outer: number, deep: number): Box[] {
  const boxes: Box[] = [];
  for (let tier = 0; tier <= shape.tiers; tier++) {
    const z: [number, number] = [tier === 0 ? -deep : (tier - 1) * shape.rise, tier * shape.rise];
    const r: [number, number] = [edgeOf(shape, tier), outer];
    boxes.push(onSide('-x', [-outer, outer], r, z), onSide('+x', [-outer, outer], r, z));
    boxes.push(onSide('-y', [-r[0], r[0]], r, z), onSide('+y', [-r[0], r[0]], r, z));
  }
  boxes.push({ min: [-outer, -outer, -deep - 1], max: [outer, outer, -deep] });
  return boxes;
}

/** What is left of the boxes inside `keep`. */
export function clip(boxes: Box[], keep: Box): Box[] {
  return boxes.flatMap(({ min, max }) => {
    const a = min.map((v, i) => Math.max(v, keep.min[i])) as Vec3;
    const b = max.map((v, i) => Math.min(v, keep.max[i])) as Vec3;
    return a.every((v, i) => b[i] - v > 1e-6) ? [{ min: a, max: b }] : [];
  });
}

/** A pointed arch through a wall: everything between two pillars from the springing to the top. */
export interface Arch {
  side: Side;
  u: [number, number];
  r: [number, number];
  /** Where the arch springs, and the flat top of the wall over it. */
  z: [number, number];
}

export interface Arcade {
  boxes: Box[];
  arches: Arch[];
}

/**
 * The colonnade round the rim: two rows of pillars and arches under a flat roof, open on both sides,
 * so a low sun comes through it in shafts.
 */
export function arcade(
  shape: WellShape,
  side: Side,
  options: ArcadeOptions,
  storey = 0,
): Arcade {
  const { bay, pillar, height, spring, depth, back, roof } = options;
  const floor = shape.tiers * shape.rise + storey * (height + roof);
  const front = edgeOf(shape, shape.tiers) + back;
  const bays = Math.round((front * 2) / bay);
  const wide = (front * 2) / bays;
  const top = floor + height;
  const boxes: Box[] = [];
  const arches: Arch[] = [];
  for (const r of [front, front + depth]) {
    for (let i = 0; i <= bays; i++) {
      const u = -front + i * wide;
      const post = (half: number, z: [number, number]) =>
        boxes.push(onSide(side, [u - half, u + half], [r - half, r + half], z));
      post(pillar * 0.8, [floor, floor + 0.35]);
      post(pillar / 2, [floor + 0.35, floor + spring - 0.2]);
      post(pillar * 0.75, [floor + spring - 0.2, floor + spring]);
      if (i === bays) continue;
      arches.push({
        side,
        u: [u + pillar / 2, u + wide - pillar / 2],
        r: [r - pillar / 2, r + pillar / 2],
        z: [floor + spring, top],
      });
    }
    // what is left of the wall over each pillar
    for (let i = 0; i <= bays; i++) {
      const u = -front + i * wide;
      boxes.push(
        onSide(
          side,
          [u - pillar / 2, u + pillar / 2],
          [r - pillar / 2, r + pillar / 2],
          [floor + spring, top],
        ),
      );
    }
  }
  const over = front + depth + 0.5;
  boxes.push(onSide(side, [-over, over], [front - 0.55, over], [top, top + roof]));
  return { boxes, arches };
}

export interface ArcadeOptions {
  /** Distance between pillars. */
  bay: number;
  pillar: number;
  height: number;
  spring: number;
  /** From the front row to the back row. */
  depth: number;
  /** How far back from the rim. */
  back: number;
  /** Thickness of the roof. */
  roof: number;
}

/** Height of the arch above its springing, for `k` from 0 to 1 across the opening. */
export function archAt(k: number, wide: number): number {
  const x = Math.abs(k * 2 - 1);
  // two arcs that meet in a point, struck from beyond the middle
  const radius = 1.45;
  return (Math.sqrt(radius * radius - (x + radius - 1) ** 2) * wide) / 2;
}
