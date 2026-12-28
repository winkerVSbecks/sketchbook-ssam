import { colors, config } from '../window/config';
import { drawControls, drawPart, drawVectorNetwork, drawWindow } from '../window/ui';
import type { Domain } from '../types';
import { clip, mulberry32, type Cell, type Feed, type Pt } from './feed';

export interface Layout {
  width: number;
  columns: number;
  /** Empty space at the sides, and above the first window. */
  margin: number;
  /** Height of one row, in pixels. */
  row: number;
  gap: number;
  /** How long things take to load, as a multiple of about a second and a half. */
  wait: number;
}

export interface View {
  height: number;
  /** How far down the list the top of the picture is, in pixels. */
  scroll: number;
  /** Milliseconds. */
  now: number;
  /** Real pixels per pixel. */
  density: number;
  /** The light that sweeps over the ghosts. */
  shimmer?: boolean;
}

interface Item {
  cell: Cell;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What the polygons leave in this cell, relative to its corner. */
  pieces: { shape: Pt[]; ghost: Pt[] }[];
  /** When it came into view, and how long it then takes to load. */
  seen: number;
  wait: number;
  picture?: HTMLCanvasElement;
}

/** A piece thinner than this many pixels is a crumb. */
const CRUMB = 14;
/** Shadows reach this far past a window. */
const SHADOW = 30;
/** How long a ghost takes to turn into the real thing. */
const ARRIVE = 700;

const spread = (points: Pt[], axis: number) => {
  const along = points.map((p) => p[axis]);
  return Math.max(...along) - Math.min(...along);
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The same outline twice, point for point: a piece, and the plain block that fills its bounding box.
 * Both are cut at the same angles from the middle of the piece, so one can turn into the other.
 */
export function ghostOf(piece: Pt[]): { shape: Pt[]; ghost: Pt[] } {
  const mid = [0, 1].map((k) => piece.reduce((sum, p) => sum + p[k], 0) / piece.length) as Pt;
  const xs = piece.map((p) => p[0]);
  const ys = piece.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const block: Pt[] = [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const angles = [...piece, ...block].map((p) => Math.atan2(p[1] - mid[1], p[0] - mid[0]));
  angles.sort((a, b) => a - b);
  const cut = (outline: Pt[]) =>
    angles.map((angle): Pt => {
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      let reach = Infinity;
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length];
        const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
        const cross = dx * ey - dy * ex;
        if (Math.abs(cross) < 1e-9) return;
        const along = ((a[0] - mid[0]) * ey - (a[1] - mid[1]) * ex) / cross;
        const across = ((a[0] - mid[0]) * dy - (a[1] - mid[1]) * dx) / cross;
        if (along > 0 && across > -1e-6 && across < 1 + 1e-6) reach = Math.min(reach, along);
      });
      return [mid[0] + dx * reach, mid[1] + dy * reach];
    });
  return { shape: cut(piece), ghost: cut(block) };
}

/**
 * The feed, drawn with the windows of `window/sketch`. Windows are only ever moved, never resized.
 * Each comes into view as a ghost: a grey window holding a grey block, which is all a placeholder
 * knows. A little later the real one arrives and the block turns out to be a piece of polygon.
 */
export function createList(feed: Feed, layout: Layout) {
  const { width, columns, margin, row, gap, wait } = layout;
  const unit = (width - margin * 2 + gap) / columns;
  const items = new Map<number, Item>();

  function itemOf(cell: Cell, now: number): Item {
    const known = items.get(cell.id);
    if (known) return known;
    const [x, y] = [margin + cell.x * unit, margin + cell.y * row];
    const [w, h] = [cell.w * unit - gap, cell.h * row - gap];
    const inset = cell.kind === 'window' ? config.inset : 0;
    const bar = cell.kind === 'window' ? config.window.toolbar : 0;
    const pieces =
      cell.kind === 'controls'
        ? []
        : feed
            .shapesBetween(cell.y, cell.y + cell.h)
            .map(({ points }) =>
              clip(
                points.map(([px, py]): Pt => [margin + px * unit - x, margin + py * row - y]),
                inset,
                bar + inset,
                w - inset,
                h - inset,
              ),
            )
            .filter((piece) => piece.length > 2 && [0, 1].every((k) => spread(piece, k) > CRUMB))
            .map((piece) =>
              cell.kind === 'window' ? ghostOf(piece) : { shape: piece, ghost: piece },
            );
    const late = mulberry32(cell.id * 7919 + 13)();
    const item: Item = { cell, x, y, w, h, pieces, seen: now, wait: wait * (500 + late * 2200) };
    items.set(cell.id, item);
    return item;
  }

  const colorOf = (item: Item) => colors.parts[item.cell.id % colors.parts.length];

  /** The finished thing. */
  function drawItem(ctx: CanvasRenderingContext2D, item: Item, x: number, y: number) {
    const { cell, w, h, pieces } = item;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1;
    if (cell.kind === 'window') drawWindow(ctx, x, y, w, h);
    if (cell.kind === 'controls') drawControls(ctx, x, y, w, h);
    for (const { shape } of pieces) {
      const at = shape.map(([px, py]): Pt => [x + px, y + py]);
      if (cell.kind === 'window') {
        drawPart(ctx, at, colorOf(item));
      } else {
        ctx.lineWidth = 1;
        drawVectorNetwork(ctx, { area: at, island: true, domain: cell as unknown as Domain });
      }
    }
  }

  function drawGhost(
    ctx: CanvasRenderingContext2D,
    { cell, w, h }: Item,
    x: number,
    y: number,
    grey: CanvasGradient,
  ) {
    if (cell.kind === 'open') return;
    ctx.fillStyle = grey;
    ctx.beginPath();
    if (cell.kind === 'controls') {
      ctx.roundRect(x, y, w, h, config.r);
      ctx.fill();
      return;
    }
    ctx.roundRect(x, y, w, config.window.toolbar, [config.r, config.r, 0, 0]);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.window.topbar[1];
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, config.r);
    ctx.stroke();
  }

  function trace(ctx: CanvasRenderingContext2D, points: Pt[]) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  /** Shadows are slow to draw, so a finished item is painted once and kept while it is near. */
  function pictureOf(item: Item, density: number): HTMLCanvasElement {
    if (item.picture) return item.picture;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((item.w + SHADOW * 2) * density);
    canvas.height = Math.ceil((item.h + SHADOW * 2) * density);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(density, density);
    drawItem(ctx, item, SHADOW, SHADOW);
    return (item.picture = canvas);
  }

  /** Expects the context to be scaled already, so that one unit is one layout pixel. */
  function draw(ctx: CanvasRenderingContext2D, view: View) {
    const { height, scroll, now, density, shimmer = true } = view;
    const toRow = (y: number) => (y + scroll - margin) / row;
    const [top, bottom] = [toRow(-SHADOW), toRow(height + SHADOW)];
    // Far enough that every shape touching a visible cell has been dealt.
    feed.ensure(bottom + 8);

    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);

    const sweep = shimmer ? lerp(-0.6, 1.6, (now / 1800) % 1) * width : -width;
    const grey = ctx.createLinearGradient(sweep - width * 0.3, 0, sweep + width * 0.3, 0);
    grey.addColorStop(0, colors.window.topbar[1]);
    grey.addColorStop(0.5, colors.window.topbar[0]);
    grey.addColorStop(1, colors.window.topbar[1]);

    for (const cell of feed.cellsBetween(top, bottom)) {
      const item = itemOf(cell, now);
      const x = item.x;
      const y = item.y - scroll;
      const t = Math.min(1, Math.max(0, (now - item.seen - item.wait) / ARRIVE));
      if (t < 1) {
        ctx.globalAlpha = 1 - t;
        drawGhost(ctx, item, x, y, grey);
      }
      if (t > 0 && (t === 1 || cell.kind !== 'window')) {
        const picture = pictureOf(item, density);
        ctx.globalAlpha = t;
        ctx.drawImage(
          picture,
          x - SHADOW,
          y - SHADOW,
          picture.width / density,
          picture.height / density,
        );
      } else if (cell.kind === 'window') {
        if (t > 0) {
          ctx.globalAlpha = t;
          ctx.lineWidth = 1;
          drawWindow(ctx, x, y, item.w, item.h);
          // A half-faded window lets its own shadow through, so the inside is painted over.
          ctx.globalAlpha = 1;
          ctx.fillStyle = colors.background;
          const bar = config.window.toolbar + 1;
          ctx.fillRect(x + 1, y + bar, item.w - 2, item.h - bar - 1);
        }
        const bend = 1 - Math.pow(1 - t, 3);
        for (const { shape, ghost } of item.pieces) {
          const at = ghost.map(([gx, gy], i): Pt => [
            x + lerp(gx, shape[i][0], bend),
            y + lerp(gy, shape[i][1], bend),
          ]);
          ctx.globalAlpha = 1;
          ctx.fillStyle = grey;
          trace(ctx, at);
          ctx.fill();
          if (t > 0) {
            ctx.globalAlpha = t;
            ctx.lineJoin = 'round';
            drawPart(ctx, at, colorOf(item));
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    for (const item of items.values())
      if (item.picture && (item.y + item.h < scroll - height || item.y > scroll + height * 2))
        item.picture = undefined;
  }

  return { draw };
}
