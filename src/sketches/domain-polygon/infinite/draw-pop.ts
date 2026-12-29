import { colors } from '../window/config';
import { drawPart, drawVectorNetwork, drawWindow } from '../window/ui';
import type { Domain } from '../types';
import { paperAt } from './neon';
import type { Neon } from './neon';
import type { Pages } from './pages';
import { cut } from './slide';
import { settle } from './vector-loading';

type Pt = Point;

export interface PopView {
  height: number;
  /** How far down the list the top of the picture is, in pixels. */
  scroll: number;
  /** How open a window is, 0 to 1: the `order`th to open of `count` on the page at `index`. */
  progress: (index: number, order: number, count: number) => number;
}

/** Shadows reach this far past a window. */
const SHADOW = 30;
/** How far a window overshoots its size: a few hundredths, or it would cover its neighbours. */
const OVER = 1;

/**
 * The pages with their polygon there from the start, as vertices and lines, all in one piece. It
 * stays where it is, and the windows pop open over it from the top left down. Whatever a window
 * covers turns solid, so a piece grows with its window.
 */
export function drawPop(
  ctx: CanvasRenderingContext2D,
  pages: Pages,
  neonOf: (page: number) => Neon,
  width: number,
  { height, scroll, progress }: PopView,
) {
  ctx.fillStyle = paperAt(pages, neonOf, scroll, height);
  ctx.fillRect(0, 0, width, height);
  ctx.lineJoin = 'round';

  const first = Math.max(0, Math.floor((scroll - SHADOW) / pages.height));
  const last = Math.floor((scroll + height + SHADOW) / pages.height);
  for (let index = first; index <= last; index++) {
    const top = index * pages.height - scroll;
    const polygon = pages.polygon(index).map(([x, y]): Pt => [x, top + y]);
    const windows = pages.page(index).filter((item) => item.kind === 'window');
    windows.sort((a, b) => a.x + a.y - b.x - b.y);
    neonOf(pages.own(index)).wear();

    ctx.lineWidth = 1;
    drawVectorNetwork(ctx, { area: polygon, island: true, domain: {} as Domain });

    windows.forEach((item, order) => {
      const size = settle(progress(index, order, windows.length), OVER);
      if (size <= 0) return;
      const [cx, cy] = [item.x + item.w / 2, top + item.y + item.h / 2];
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(size, size);
      ctx.lineWidth = 1;
      // `drawWindow` restores once more than it saves, and would undo the scale halfway.
      ctx.save();
      drawWindow(ctx, -item.w / 2, -item.h / 2, item.w, item.h);
      ctx.restore();

      const [x0, y0, x1, y1] = item.room;
      const across = (x: number) => cx + (x - cx) * size;
      const down = (y: number) => cy + (top + y - cy) * size;
      const area = cut(polygon, [across(x0), down(y0), across(x1), down(y1)]);
      if (area.length > 2) drawPart(ctx, area, colors.parts[item.tint % colors.parts.length]);
    });
  }
}
