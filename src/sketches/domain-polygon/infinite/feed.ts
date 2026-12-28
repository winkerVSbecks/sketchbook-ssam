/**
 * An endless list of domains, and a chain of polygons that only exists across them.
 *
 * Same idea as `domain-polygon-system`: a polygon takes one point from each of a few domains and
 * every domain shows its own piece. Two things change so that it can go on forever. The domains are
 * dealt like a masonry feed, always into the shortest column, so there is never a page or a seam.
 * And each polygon starts at the exact point where the one above it ended.
 *
 * Everything here is in grid units and free of the DOM, apart from the canvas that `draw` is given.
 */

export type Pt = [number, number];

export interface Cell {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** As wide as the list. It has no box, and pieces in it are outlines (an island). */
  island: boolean;
}

/** A corner, held as a place inside its cell, so that it moves when the cell is squeezed. */
export interface Corner {
  cell: Cell;
  at: Pt;
}

export interface Shape {
  id: number;
  corners: Corner[];
  colors: string[];
  /** Fills the cells and leaves the polygon as paper. */
  inverted: boolean;
  /** Ids of the cells it covers while nothing is squeezed. */
  covers: Set<number>;
  top: number;
  bottom: number;
}

export interface FeedOptions {
  seed: number;
  columns: number;
  palettes: string[][];
  /** Chance of a shape that is cut out of filled cells. */
  invert: number;
}

export interface View {
  width: number;
  height: number;
  /** How far down the list, in pixels. */
  scroll: number;
  /** Height of one grid row, in pixels. */
  row: number;
  /** 0 is an ordinary list. 1 squeezes everything still to come into the bottom of the screen. */
  pile: number;
  /** How far the columns slide about as you scroll, 0 to 1. */
  sway: number;
  gap: number;
  line: number;
  ink: string;
  paper: string;
}

/** Share of the screen that scrolls like a normal list before the squeeze begins. */
const FLAT = 0.42;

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

export function createFeed({ seed, columns, palettes, invert }: FeedOptions) {
  // Cells and shapes roll their own dice, so the list is the same however far ahead it is dealt.
  const deal = mulberry32(seed);
  const random = mulberry32(seed ^ 0x5bd1e995);
  const range = (min: number, max: number) => min + random() * (max - min);
  const int = (min: number, max: number) => min + Math.floor(deal() * (max - min + 1));
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];

  const cells: Cell[] = [];
  /** Cells by the row they start on, so a view never has to look through the whole list. */
  const byRow: Cell[][] = [];
  const shapes: Shape[] = [];
  const heights = new Array<number>(columns).fill(0);
  let palette = pick(palettes);

  function addCell() {
    const y = Math.min(...heights);
    const x = heights.indexOf(y);
    let room = 1;
    while (x + room < columns && heights[x + room] === y) room++;
    const level = room === columns;
    const island = level && y > 0 && deal() < 0.35;
    // Leaves the row level less often than chance would, so gutters rarely run right across.
    const w = island ? columns : int(1, Math.min(room, level ? columns - 1 : room, 3));
    let h = island ? int(1, 2) : int(1, w === 1 ? 4 : 3);
    if (!island && w === room && heights.every((v, i) => (i >= x && i < x + w) || v === y + h))
      if (deal() < 0.6) h++;
    const cell = { id: cells.length, x, y, w, h, island };
    cells.push(cell);
    (byRow[y] ??= []).push(cell);
    for (let i = x; i < x + w; i++) heights[i] = y + h;
  }

  /** Every cell that reaches into these rows. They must have been dealt already. */
  function cellsBetween(top: number, bottom: number): Cell[] {
    const found: Cell[] = [];
    for (let r = Math.max(0, Math.floor(top) - 5); r < bottom; r++)
      for (const cell of byRow[r] ?? []) if (cell.y + cell.h > top) found.push(cell);
    return found;
  }

  const placed = ({ cell, at }: Corner): Pt => [cell.x + at[0] * cell.w, cell.y + at[1] * cell.h];
  const cornerIn = (cell: Cell): Corner => ({ cell, at: [range(0.08, 0.92), range(0.08, 0.92)] });

  function addShape() {
    if (!cells.length) addCell();
    const last = shapes[shapes.length - 1];
    const start = last
      ? last.corners.reduce((a, b) => (placed(b)[1] > placed(a)[1] ? b : a))
      : cornerIn(byRow[0][0]);
    const top = placed(start)[1];

    let corners: Corner[] = [];
    let best = 0;
    // The first few good ones compete on size. After that anything convex will do.
    for (let tries = 0; tries < 400 && !(corners.length && tries > 40); tries++) {
      const reach = range(4, 7.5);
      while (Math.min(...heights) < top + reach + 1) addCell();
      const below = cellsBetween(top, top + reach).filter((c) => c !== start.cell);
      const chosen: Corner[] = [start];
      const count = pick([3, 4, 5, 5, 5]);
      while (chosen.length < count && below.length)
        chosen.push(cornerIn(below.splice(Math.floor(random() * below.length), 1)[0]));
      if (chosen.length < 3 || chosen.some((c) => c !== start && placed(c)[1] <= top + 0.05))
        continue;
      const sorted = convexOrder(chosen, placed);
      const size = sorted ? area(sorted.map(placed)) : 0;
      if (sorted && size > best) {
        best = size;
        corners = sorted;
      }
    }
    if (!corners.length) {
      // Practically unreachable: a plain triangle straight below the last corner.
      while (Math.min(...heights) < top + 6) addCell();
      const pool = cellsBetween(top + 1, top + 5).filter((c) => c.y > top);
      corners = [start, { cell: pool[0], at: [0.1, 0.5] }, { cell: pool[1], at: [0.9, 0.9] }];
    }

    if (random() < 0.16) palette = pick(palettes);
    const fresh = [...palette].sort(() => random() - 0.5);
    // One colour is handed on from the shape above.
    const colors = [...new Set([...(last ? [last.colors[last.colors.length - 1]] : []), ...fresh])];
    const pts = corners.map(placed);
    const ys = pts.map((p) => p[1]);
    const bottom = Math.max(...ys);
    const covers = new Set(
      cellsBetween(top, bottom)
        .filter((c) => area(clip(pts, c.x, c.y, c.x + c.w, c.y + c.h)) > 0.04)
        .map((c) => c.id),
    );
    shapes.push({
      id: shapes.length,
      corners,
      colors: colors.slice(0, 3),
      inverted: random() < invert,
      covers,
      top: Math.min(...ys),
      bottom,
    });
  }

  function ensure(rows: number) {
    while (Math.min(...heights) < rows) addCell();
    while (!shapes.length || shapes[shapes.length - 1].bottom < rows) addShape();
  }

  /** Where the column lines stand once you have scrolled this many screens. */
  function columnLines(screens: number, sway: number): number[] {
    const linesAt = (step: number) => {
      const r = mulberry32(seed ^ Math.imul(step + 1, 0x9e3779b1));
      const widths = Array.from({ length: columns }, () =>
        step <= 0 ? 1 : 1 + sway * (r() * 1.7 - 0.8),
      );
      const total = widths.reduce((a, b) => a + b, 0);
      let x = 0;
      return [0, ...widths.map((w) => (x += w / total))];
    };
    const beat = Math.max(0, screens) / 0.8;
    const step = Math.floor(beat);
    const t = beat - step;
    const ease = t * t * (3 - 2 * t);
    const a = linesAt(step);
    const b = linesAt(step + 1);
    return a.map((x, i) => lerp(x, b[i], ease));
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

  function draw(ctx: CanvasRenderingContext2D, view: View) {
    const { width, height, scroll, row, pile, gap, line, ink, paper } = view;
    const knee = height * FLAT;
    const rest = height - knee;
    // This many squeezed screens down, a row is thinner than a third of a pixel. That is the edge.
    const far = Math.sqrt(3 * row);
    /** Grid row to pixels: straight to the knee, then every row to come fits in what is left. */
    const toY = (r: number) => {
      const y = r * row - scroll;
      if (y <= knee) return y;
      const past = (y - knee) / rest;
      return lerp(y, knee + rest * (past / (1 + past * (1 - 1 / far))), pile);
    };
    const flat = (scroll + height) / row;
    const piled = (scroll + knee + rest * far) / row;
    const top = scroll / row;
    const bottom = pile > 0.001 ? Math.max(flat, lerp(flat, piled, Math.min(1, pile * 2))) : flat;
    ensure(bottom + 1);

    const lines = columnLines(scroll / height, view.sway);
    const inner = width - gap;
    const toX = (c: number) => gap / 2 + lines[c] * inner;

    const box = (c: Cell) => {
      const y0 = toY(c.y);
      const y1 = toY(c.y + c.h);
      const squeeze = Math.min(1, (y1 - y0) / (c.h * row));
      const g = (gap / 2) * squeeze;
      return {
        x0: toX(c.x) + gap / 2,
        x1: toX(c.x + c.w) - gap / 2,
        y0: y0 + g,
        y1: y1 - g,
        squeeze,
      };
    };

    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;

    const visible = cellsBetween(top, bottom).map((cell) => ({ cell, ...box(cell) }));
    const path = (pts: Pt[]) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    };

    for (const shape of shapesBetween(top, bottom)) {
      const pts = shape.corners.map(({ cell, at }): Pt => {
        const b = box(cell);
        return [lerp(b.x0, b.x1, at[0]), lerp(b.y0, b.y1, at[1])];
      });
      const y0 = Math.min(...pts.map((p) => p[1]));
      const y1 = Math.max(...pts.map((p) => p[1]));
      for (const v of visible) {
        if (v.y1 < y0 || v.y0 > y1) continue;
        const color = shape.colors[v.cell.id % shape.colors.length];
        const piece = clip(pts, v.x0, v.y0, v.x1, v.y1);
        if (v.cell.island) {
          if (!piece.length) continue;
          path(piece);
          ctx.lineWidth = line * v.squeeze;
          ctx.stroke();
          continue;
        }
        if (shape.inverted && shape.covers.has(v.cell.id)) {
          ctx.fillStyle = color;
          ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0);
        }
        if (!piece.length) continue;
        path(piece);
        ctx.fillStyle = shape.inverted ? paper : color;
        ctx.fill();
      }
    }

    for (const { cell, x0, y0, x1, y1, squeeze } of visible) {
      if (cell.island) continue;
      ctx.lineWidth = line * squeeze;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
  }

  return { cells, shapes, ensure, cellsBetween, columnLines, placed, draw };
}

export type Feed = ReturnType<typeof createFeed>;
