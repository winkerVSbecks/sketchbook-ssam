import type { Item } from './pages';

type Pt = Point;

export const directions = ['both', 'left to right', 'top to bottom'] as const;
export type Direction = (typeof directions)[number];

/** Where a page's polygon still has to go, `t` from 0 to 1. It starts just outside every cell. */
export function slideBy(items: Item[], polygon: Pt[], across: boolean, t: number): Pt {
  const k = across ? 0 : 1;
  const near = Math.min(...items.map((item) => (across ? item.x : item.y)));
  const far = Math.max(...polygon.map((p) => p[k]));
  // Off like a shot, and a long way to a stop.
  const left = (near - far) * (1 - Math.min(1, Math.max(0, t))) ** 4;
  return across ? [left, 0] : [0, left];
}

/** What a convex polygon leaves in a box from `x0, y0` to `x1, y1`. */
export function cut(polygon: Pt[], [x0, y0, x1, y1]: [number, number, number, number]): Pt[] {
  const sides: [0 | 1, number, 1 | -1][] = [
    [0, x0, 1],
    [0, x1, -1],
    [1, y0, 1],
    [1, y1, -1],
  ];
  return sides.reduce((points, [k, at, sign]) => {
    const inside = (p: Pt) => (p[k] - at) * sign >= 0;
    return points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length];
      const kept = inside(p) ? [p] : [];
      if (inside(p) === inside(q)) return kept;
      const t = (at - p[k]) / (q[k] - p[k]);
      return [...kept, [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as Pt];
    });
  }, polygon);
}
