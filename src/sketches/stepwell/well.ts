/**
 * The geometry of a stepwell after Chand Baori at Abhaneri and Panna Meena ka Kund at Amer, shared by
 * `volumetric.ts` and `pixel.ts`. No DOM, so it also runs in Node (see `scripts/stepwell-smoke.ts`).
 *
 * The well is a square pit that widens with every tier. Along the wall of each tier stand bastions
 * with flat tops, level with the terrace above. Flights run sideways down from both ends of every top,
 * and two neighbours meet in a V at a small landing one step above the terrace below. Each tier is
 * shifted half a period from the next, so a V always stands over the top of a bastion: you come down
 * a flight, step out, and are at the head of the next two. That is what weaves the diamonds.
 *
 * Space is `[x, y, z]` with z up, the pool centred on the origin and the lowest terrace at z = 0. One
 * unit is about a metre. Everything is axis-aligned boxes.
 */
export interface WellShape {
  /** Tiers from the pool to the rim. */
  tiers: number;
  /** Height of a tier. */
  rise: number;
  /** Risers in a tier: all but the lowest are in the flights, and that one is the step off the V. */
  steps: number;
  /** Depth of a step, along the wall. */
  tread: number;
  /** Length of the top of a bastion, and of the landing in a V. */
  landing: number;
  /** Width of a flight, out from the wall. */
  stair: number;
  /** Width of the terrace in front of the flights. */
  ledge: number;
  /** Half the width of the pool. */
  pool: number;
  /** Whether some bastions have an arched niche in the face. */
  niches: boolean;
  /** Which places along a tier are tops. Left out, tops and Vs alternate as they do at Chand Baori. */
  tops?: (side: Side, tier: number, j: number) => boolean;
}

export const chandBaori: WellShape = {
  tiers: 13,
  rise: 1.5,
  steps: 6,
  tread: 0.42,
  landing: 1.1,
  stair: 0.7,
  ledge: 0.32,
  pool: 4.2,
  niches: true,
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

/** Length along the wall from the middle of a top to the middle of the V beside it. */
export const halfOf = (shape: WellShape): number =>
  shape.landing + (shape.steps - 2) * shape.tread;

/**
 * Tops and Vs alternate along a wall, at whole numbers of halves from its middle. This is the number
 * of the last one that fits on a tier; it runs on level into the corner, where it meets its twin.
 */
export const lastOf = (shape: WellShape, tier: number): number =>
  Math.floor((edgeOf(shape, tier) + shape.ledge) / halfOf(shape));

/** Whether place `j` along a tier is the top of a bastion rather than a V. */
export const isTop = (tier: number, j: number): boolean => (tier + j) % 2 === 0;

/** Whether place `j` along a tier of a side is a top, in whatever pattern the well has. */
export const topAt = (shape: WellShape, side: Side, tier: number, j: number): boolean =>
  shape.tops ? shape.tops(side, tier, j) : isTop(tier, j);

/** Height of the stairs above their terrace, `u` along the wall from its middle. */
export function climb(shape: WellShape, side: Side, tier: number, u: number): number {
  const half = halfOf(shape);
  const last = lastOf(shape, tier);
  const at = Math.max(-last, Math.min(last, u / half));
  const j = Math.min(last - 1, Math.floor(at));
  const [from, to] = [topAt(shape, side, tier, j), topAt(shape, side, tier, j + 1)];
  if (from && to) return shape.rise;
  if (!from && !to) {
    // bare terrace, but for the landing at the foot of a flight
    const k = Math.round(at);
    const foot = Math.abs(at - k) * half < shape.landing / 2 + 1e-9;
    const met = topAt(shape, side, tier, k - 1) || topAt(shape, side, tier, k + 1);
    return foot && met ? shape.rise / shape.steps : 0;
  }
  // distance from the end of the flat top, down the flight
  const off = (from ? at - j : j + 1 - at) * half - shape.landing / 2;
  const down = off <= 1e-9 ? 0 : Math.floor(off / shape.tread + 1e-9) + 1;
  return (Math.max(1, shape.steps - down) / shape.steps) * shape.rise;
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

/** Every flight and bastion against one side. */
export function flights(shape: WellShape, side: Side): Box[] {
  const { tiers, rise, steps, tread, landing, ledge } = shape;
  const half = halfOf(shape);
  const boxes: Box[] = [];
  for (let tier = 0; tier < tiers; tier++) {
    const r: [number, number] = [edgeOf(shape, tier) + ledge, edgeOf(shape, tier + 1)];
    const z = tier * rise;
    const last = lastOf(shape, tier);
    // every place where the height changes, out to the corners
    const cuts = [-r[1], r[1]];
    for (let j = -last; j <= last; j++) {
      if (j === last) break;
      for (let step = 0; step <= steps - 2; step++) {
        cuts.push(j * half + landing / 2 + step * tread);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const u: [number, number] = [cuts[i - 1], cuts[i]];
      if (u[1] - u[0] < 1e-6) continue;
      const middle = (u[0] + u[1]) / 2;
      const height = climb(shape, side, tier, middle);
      if (height === 0) continue;
      const j = Math.round(middle / half);
      const free = Math.abs(j) < last && u[1] - u[0] > landing - 1e-6 && height === rise;
      if (shape.niches && free && tier % 3 === 1 && (tier + j) % 4 === 0) {
        boxes.push(...niche(side, u, r, [z, z + height]));
      } else {
        boxes.push(onSide(side, u, r, [z, z + height]));
      }
    }
  }
  return boxes;
}

/** A bastion with an arched niche in its face, the arch cut in narrow strips. */
function niche(
  side: Side,
  u: [number, number],
  r: [number, number],
  z: [number, number],
): Box[] {
  const wide = (u[1] - u[0]) * 0.62;
  const from = (u[0] + u[1] - wide) / 2;
  const back = r[0] + (r[1] - r[0]) * 0.6;
  const front: [number, number] = [r[0], back];
  const tall = z[1] - z[0];
  const spring = z[0] + tall * 0.5;
  const STRIPS = 10;
  return [
    onSide(side, u, [back, r[1]], z),
    onSide(side, [u[0], from], front, z),
    onSide(side, [from + wide, u[1]], front, z),
    onSide(side, [from, from + wide], front, [z[0], z[0] + tall * 0.12]),
    ...Array.from({ length: STRIPS }, (_, i) => {
      const high = spring + archAt((i + 0.5) / STRIPS, wide) * 0.62;
      const at = from + (i * wide) / STRIPS;
      return onSide(side, [at, at + wide / STRIPS], front, [high, z[1]]);
    }),
  ];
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
