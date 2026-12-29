import { colors } from '../window/config';
import { drawPart, drawVectorNetwork, drawWindow } from '../window/ui';
import type { Domain } from '../types';
import { paperAt } from './neon';
import type { Neon } from './neon';
import type { Pages } from './pages';
import { cut, slideBy } from './slide';
import type { Direction } from './slide';

type Pt = Point;

export interface SlideView {
  height: number;
  /** How far down the list the top of the picture is, in pixels. */
  scroll: number;
  /** How far in the polygon of the page at `index` is, 0 to 1. */
  progress: (index: number) => number;
  direction: Direction;
}

/** Shadows reach this far past a window. */
const SHADOW = 30;

/**
 * The pages with nothing to load: their windows are there from the start, and empty. Then the
 * page's polygon slides through them in one piece. A window shows what is behind it as a solid, and
 * open space as vertices and lines, so it changes from one to the other on its way.
 */
export function drawSlide(
  ctx: CanvasRenderingContext2D,
  pages: Pages,
  neonOf: (page: number) => Neon,
  width: number,
  { height, scroll, progress, direction }: SlideView,
) {
  ctx.fillStyle = paperAt(pages, neonOf, scroll, height);
  ctx.fillRect(0, 0, width, height);
  ctx.lineJoin = 'round';

  const first = Math.max(0, Math.floor((scroll - SHADOW) / pages.height));
  const last = Math.floor((scroll + height + SHADOW) / pages.height);
  for (let index = first; index <= last; index++) {
    const items = pages.page(index);
    const polygon = pages.polygon(index);
    const top = index * pages.height - scroll;
    const across =
      direction === 'both' ? pages.own(index) % 2 === 0 : direction === 'left to right';
    const [dx, dy] = slideBy(items, polygon, across, progress(index));
    const moved = polygon.map(([x, y]): Pt => [x + dx, y + dy]);
    const seen = items.filter(({ y, h }) => top + y < height + SHADOW && top + y + h > -SHADOW);
    neonOf(pages.own(index)).wear();

    ctx.lineWidth = 1;
    for (const { kind, x, y, w, h } of seen)
      if (kind === 'window') drawWindow(ctx, x, top + y, w, h);
    for (const item of seen) {
      const area = cut(moved, item.room).map(([x, y]): Pt => [x, top + y]);
      if (area.length < 3) continue;
      ctx.lineWidth = 1;
      const color = colors.parts[item.tint % colors.parts.length];
      if (item.kind === 'window') drawPart(ctx, area, color);
      else drawVectorNetwork(ctx, { area, island: true, domain: item as unknown as Domain });
    }
  }
}
