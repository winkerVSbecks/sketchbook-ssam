/**
 * An endless list of domains, with polygons that lie across them.
 *
 * Same idea as `domain-polygon-system`: a polygon takes one point from each of a few domains, and
 * every domain shows its own piece. Here the domains are dealt like a multi-column feed, always into
 * the shortest column, so the list has no pages and no end. Many are left open: no window, only
 * space, and a polygon that passes through one shows there as an outline.
 *
 * Grid units only: x counts columns, y counts rows. No canvas.
 */

export type Pt = [number, number];

export type Kind = 'window' | 'open' | 'controls';

export interface Cell {
  id: number;
  kind: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Shape {
  id: number;
  points: Pt[];
  top: number;
  bottom: number;
}

export interface FeedOptions {
  seed: number;
  columns: number;
  /** Chance that a domain is left open, with no window in it. */
  open: number;
}

/** Tallest domain, in rows. */
const TALLEST = 6;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The points in order round their middle if they make a convex polygon, otherwise nothing. */
export function convexOrder<T>(items: T[], at: (item: T) => Pt): T[] | null {
  const pts = items.map(at);
  const cx = pts.reduce((sum, p) => sum + p[0], 0) / pts.length;
  const cy = pts.reduce((sum, p) => sum + p[1], 0) / pts.length;
  const angle = (item: T) => Math.atan2(at(item)[1] - cy, at(item)[0] - cx);
  const sorted = [...items].sort((a, b) => angle(a) - angle(b));
  const n = sorted.length;
  for (let i = 0; i < n; i++) {
    const a = at(sorted[i]);
    const b = at(sorted[(i + 1) % n]);
    const c = at(sorted[(i + 2) % n]);
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return null;
  }
  return sorted;
}

export function area(pts: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    sum += ax * by - bx * ay;
  }
  return Math.abs(sum) / 2;
}

/** Cut a polygon down to a box (Sutherland–Hodgman). */
export function clip(pts: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  let out = pts;
  for (const [axis, edge, side] of [
    [0, x0, 1],
    [0, x1, -1],
    [1, y0, 1],
    [1, y1, -1],
  ]) {
    const from = out;
    out = [];
    for (let i = 0; i < from.length; i++) {
      const a = from[i];
      const b = from[(i + 1) % from.length];
      const da = (a[axis] - edge) * side;
      const db = (b[axis] - edge) * side;
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        out.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

export function createFeed({ seed, columns, open }: FeedOptions) {
  // Cells and shapes roll their own dice, so the list is the same however far ahead it is dealt.
  const deal = mulberry32(seed);
  const random = mulberry32(seed ^ 0x5bd1e995);
  const range = (min: number, max: number) => min + random() * (max - min);
  const int = (min: number, max: number) => min + Math.floor(deal() * (max - min + 1));

  const cells: Cell[] = [];
  /** Cells by the row they start on, so a view never has to look through the whole list. */
  const byRow: Cell[][] = [];
  const shapes: Shape[] = [];
  const heights = new Array<number>(columns).fill(0);
  let shaped = 0;
  /** Cells dealt since the last strip of controls, which should stay a rare thing. */
  let calm = 0;

  function addCell() {
    const y = Math.min(...heights);
    const x = heights.indexOf(y);
    let room = 1;
    while (x + room < columns && heights[x + room] === y) room++;
    // The list opens on a window, so the first screen always has something in it.
    const roll = cells.length ? deal() : 1;
    const kind: Kind =
      roll < open ? 'open' : roll < open + 0.06 && room > 1 && calm > 12 ? 'controls' : 'window';
    calm = kind === 'controls' ? 0 : calm + 1;
    const w = kind === 'controls' ? 2 : int(1, Math.min(room, Math.max(2, Math.ceil(columns / 3))));
    const h = kind === 'controls' ? 1 : int(3, TALLEST);
    const cell: Cell = { id: cells.length, kind, x, y, w, h };
    cells.push(cell);
    (byRow[y] ??= []).push(cell);
    for (let i = x; i < x + w; i++) heights[i] = y + h;
  }

  /** Every cell that reaches into these rows. They must have been dealt already. */
  function cellsBetween(top: number, bottom: number): Cell[] {
    const found: Cell[] = [];
    for (let r = Math.max(0, Math.floor(top) - TALLEST); r < bottom; r++)
      for (const cell of byRow[r] ?? []) if (cell.y + cell.h > top) found.push(cell);
    return found;
  }

  function addShape() {
    const top = shaped;
    const reach = range(5, 8);
    while (Math.min(...heights) < top + reach) addCell();
    const near = cellsBetween(top, top + reach).filter((c) => c.kind !== 'controls');
    let best: Pt[] | null = null;
    let bestScore = 0;
    for (let tries = 0; tries < 60; tries++) {
      const pool = [...near];
      const points: Pt[] = [];
      while (points.length < 5 && pool.length) {
        const [c] = pool.splice(Math.floor(random() * pool.length), 1);
        const y0 = Math.max(c.y, top);
        const y1 = Math.min(c.y + c.h, top + reach);
        points.push([range(c.x, c.x + c.w), range(y0, y1)]);
      }
      const sorted = points.length > 2 ? convexOrder(points, (p) => p) : null;
      if (!sorted) continue;
      let inside = 0;
      let pieces = 0;
      let full = 0;
      for (const c of near) {
        const piece = area(clip(sorted, c.x, c.y, c.x + c.w, c.y + c.h));
        if (piece < 0.05) continue;
        pieces++;
        if (c.kind === 'window') inside += piece;
        if (piece > 0.9 * c.w * c.h) full++;
      }
      // Best is a few large pieces, mostly in windows, that still show a slanted edge.
      const score =
        ((0.2 * area(sorted) + inside) * range(0.4, 1)) / (1 + Math.max(0, pieces - 4) + full);
      if (score > bestScore) [best, bestScore] = [sorted, score];
    }
    if (best) {
      const ys = best.map((p) => p[1]);
      const shape = {
        id: shapes.length,
        points: best,
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      };
      shapes.push(shape);
    }
    shaped = (best ? shapes[shapes.length - 1].bottom : top + 2) + range(1, 4);
  }

  /** Deal the list at least this many rows deep. */
  function ensure(rows: number) {
    while (Math.min(...heights) < rows) addCell();
    while (shaped < rows) addShape();
  }

  /** Shapes in these rows. They are in order, so a binary search finds the first. */
  function shapesBetween(top: number, bottom: number): Shape[] {
    let lo = 0;
    let hi = shapes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (shapes[mid].bottom < top) lo = mid + 1;
      else hi = mid;
    }
    const found: Shape[] = [];
    for (let i = lo; i < shapes.length && shapes[i].top < bottom; i++) found.push(shapes[i]);
    return found;
  }

  return { cells, shapes, ensure, cellsBetween, shapesBetween };
}

export type Feed = ReturnType<typeof createFeed>;
