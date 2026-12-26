import Random from 'canvas-sketch-util/random';

// Packs strokes of one width side by side until no room is left. A raster remembers every place
// the middle of a new stroke may not go: outside the area, or closer than `pitch` to a stroke
// already there. New strokes start beside old ones and take their direction, or cross it, so a
// direction spreads until it runs into another.

export type Vec2 = [number, number];
export type Stroke = { points: Vec2[]; kind: 'street' | 'fill' };

type Seed = { at: Vec2; angle: number };

/** Raster cells per unit. */
const DETAIL = 2;

export type PackingOptions = {
  size: number;
  /** Distance between the middles of neighbouring strokes. */
  pitch: number;
  /** Longest and shortest filling stroke, in pitches. */
  length: [number, number];
  /** Chance that a filling stroke crosses its neighbour's direction. */
  cross: number;
  /** Chance that a filling stroke turns a corner where it ends. */
  bend: number;
};

export function createPacking(outline: Vec2[][], options: PackingOptions) {
  const { size, pitch } = options;
  const side = Math.ceil(size * DETAIL);
  const strokes: Stroke[] = [];
  const seeds: Seed[] = [];

  const blocked = new Uint8Array(side * side).fill(1);
  const mask = new OffscreenCanvas(side, side).getContext('2d')!;
  mask.scale(DETAIL, DETAIL);
  mask.lineWidth = pitch / 2;
  for (const ring of outline) {
    mask.beginPath();
    ring.forEach(([x, y]) => mask.lineTo(x, y));
    mask.closePath();
    mask.fill();
    // The outline runs along streets, so leave room for them.
    mask.stroke();
  }
  const { data } = mask.getImageData(0, 0, side, side);
  for (let i = 0; i < blocked.length; i++) if (data[i * 4 + 3] > 127) blocked[i] = 0;

  /** Raster cells within `pitch` of a point, as runs: [row, half width]. */
  const reach = Math.floor(pitch * DETAIL - 0.5);
  const disc = Array.from({ length: reach * 2 + 1 }, (_, i): [number, number] => {
    const dy = i - reach;
    return [dy, Math.floor(Math.sqrt(reach * reach - dy * dy))];
  });

  const isFree = ([x, y]: Vec2) => {
    const cx = Math.round(x * DETAIL);
    const cy = Math.round(y * DETAIL);
    return cx >= 0 && cy >= 0 && cx < side && cy < side && !blocked[cy * side + cx];
  };

  function block([x, y]: Vec2) {
    const cx = Math.round(x * DETAIL);
    const cy = Math.round(y * DETAIL);
    for (const [dy, half] of disc) {
      const row = cy + dy;
      if (row < 0 || row >= side) continue;
      blocked.fill(1, row * side + Math.max(0, cx - half), row * side + Math.min(side, cx + half + 1));
    }
  }

  /** Points at most one unit apart along a line, with the direction at each. */
  function walk(points: Vec2[]): Seed[] {
    const steps: Seed[] = [];
    for (let i = 1; i < points.length; i++) {
      const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
      const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
      const angle = Math.atan2(by - ay, bx - ax);
      for (let j = i === 1 ? 0 : 1; j <= count; j++) {
        steps.push({ at: [ax + ((bx - ax) * j) / count, ay + ((by - ay) * j) / count], angle });
      }
    }
    return steps;
  }

  const step = ([x, y]: Vec2, angle: number, distance: number): Vec2 => [
    x + Math.cos(angle) * distance,
    y + Math.sin(angle) * distance,
  ];

  function add(points: Vec2[], kind: Stroke['kind']) {
    strokes.push({ points, kind });
    const steps = walk(points);
    const beside = pitch + 1 / DETAIL;
    steps.forEach(({ at, angle }, i) => {
      block(at);
      if (i % 3 !== 0 && i !== steps.length - 1) return;
      seeds.push({ at: step(at, angle + Math.PI / 2, beside), angle });
      seeds.push({ at: step(at, angle - Math.PI / 2, beside), angle });
    });
    const [first, last] = [steps[0], steps[steps.length - 1]];
    seeds.push({ at: step(first.at, first.angle, -beside), angle: first.angle });
    seeds.push({ at: step(last.at, last.angle, beside), angle: last.angle });
  }

  /** Lays a street down, broken wherever something is already in the way. */
  function addStreet(points: Vec2[]) {
    let run: Vec2[] = [];
    const runs: Vec2[][] = [];
    for (const { at } of walk(points)) {
      if (isFree(at)) run.push(at);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    runs.filter((r) => r.length > pitch * 1.5).forEach((r) => add(r, 'street'));
  }

  /** Keeps the space of a ring clear. */
  function addRing(centre: Vec2, radius: number): boolean {
    const around = Array.from({ length: 24 }, (_, i) => step(centre, (i / 24) * Math.PI * 2, radius));
    if (![centre, ...around].every(isFree)) return false;
    [centre, ...around].forEach(block);
    around.forEach((at, i) => {
      const angle = (i / 24) * Math.PI * 2;
      seeds.push({ at: step(at, angle, pitch + 1 / DETAIL), angle: angle + Math.PI / 2 });
    });
    return true;
  }

  /** The furthest free point in a direction. */
  function grow(from: Vec2, angle: number, limit: number): Vec2 {
    let end = from;
    for (let d = 0.5; d <= limit; d += 0.5) {
      const next = step(from, angle, d);
      if (!isFree(next)) break;
      end = next;
    }
    return end;
  }

  function fill() {
    const [shortest, longest] = options.length;
    while (seeds.length) {
      // Take a random seed, by swapping it with the last.
      const i = Random.rangeFloor(0, seeds.length);
      const { at, angle: beside } = seeds[i];
      seeds[i] = seeds[seeds.length - 1];
      seeds.pop();
      if (!isFree(at)) continue;

      // Prefer the wanted direction, but take the other if this one has no room.
      const crossing = Random.chance(options.cross);
      const angles = [beside, beside + Math.PI / 2];
      if (crossing) angles.reverse();
      const limit = pitch * (shortest + (longest - shortest) * Random.value() ** 2);
      const tries = angles.map((angle) => {
        const end = grow(at, angle, limit);
        const used = Math.hypot(end[0] - at[0], end[1] - at[1]);
        return { angle, end, start: grow(at, angle + Math.PI, limit - used) };
      });
      const lengthOf = ({ start, end }: (typeof tries)[number]) =>
        Math.hypot(end[0] - start[0], end[1] - start[1]);
      const best =
        lengthOf(tries[0]) >= pitch * shortest || lengthOf(tries[0]) >= lengthOf(tries[1])
          ? tries[0]
          : tries[1];

      const points = [best.start, best.end];
      if (Random.chance(options.bend) && lengthOf(best) > pitch * 2) {
        const corner = grow(best.end, best.angle + (Random.sign() * Math.PI) / 2, pitch * 4);
        if (Math.hypot(corner[0] - best.end[0], corner[1] - best.end[1]) > pitch * 1.5) {
          points.push(corner);
        }
      }
      add(points, 'fill');
    }
  }

  return { strokes, addStreet, addRing, fill };
}
