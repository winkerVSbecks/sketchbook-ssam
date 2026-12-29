import { colors, config } from '../window/config';
import { drawPart, drawVectorNetwork, drawWindow } from '../window/ui';
import type { Domain } from '../types';
import { blendPaper } from './neon';
import type { Neon } from './neon';
import type { Item, Pages } from './pages';
import { ARRIVE, drawVectorLoading, opened, settle, smooth, trace } from './vector-loading';

type Pt = Point;

export interface View {
  height: number;
  /** How far down the list the top of the picture is, in pixels. */
  scroll: number;
  /** Milliseconds. */
  now: number;
  /** Real pixels per pixel. */
  density: number;
  /**
   * When a page is there at all, and when its contents start to come in. Left out, every page is
   * always there and loads once all of it has been on the screen.
   */
  stop?: (page: number) => { appear: number; load: number };
  /** The light that sweeps over the ghosts. */
  shimmer?: boolean;
}

interface Loading {
  /** When its ghost comes in. */
  appear: number;
  outline: { shape: Pt[]; ghost: Pt[] } | null;
  picture?: HTMLCanvasElement;
}

/** Shadows reach this far past a window. */
const SHADOW = 30;
/** The widest stroke of `drawPart`. A ghost's block has it too, so that both end at the same line. */
const EDGE = 6;
/** How long a ghost takes to come in, and how far it rises. */
const APPEAR = 480;
const RISE = 140;

/** 0 to 1, always the same for the same id. */
const lateness = (id: string) => {
  let hash = 2166136261;
  for (const letter of id) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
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

/** Without this the neon is clipped to sRGB. */
const P3: CanvasRenderingContext2DSettings = { colorSpace: 'display-p3' };

/**
 * The pages, one after another, drawn with the three things in `window/sketch`: windows, solid
 * pieces of polygon, and vertices where there is no window.
 *
 * Each window comes into view as a ghost: a grey window holding a grey block, which is all a
 * placeholder knows. It stays one until its whole page is on screen. Then the real ones arrive, and
 * the blocks turn out to be pieces of one polygon, which all land at the same moment. `wait`
 * stretches the short pause in between, which is uneven from page to page.
 *
 * Every page has its own colours. The paper is that of the page in the middle of the picture, and
 * runs into the next as that one takes its place.
 */
export function createList(
  pages: Pages,
  width: number,
  wait: number,
  neonOf: (page: number) => Neon,
) {
  const loading = new Map<string, Loading & { index: number }>();
  /** When each page began to turn into the real thing. */
  const begun = new Map<number, number>();
  const layer = document.createElement('canvas').getContext('2d', P3)!;

  function loadingOf(item: Item, index: number, view: View): Loading {
    // By place in the list, not by page: in a loop, a page that comes round again loads again.
    const key = `${index}:${item.id}`;
    const known = loading.get(key);
    if (known) return known;
    const { piece, x, y } = item;
    const local = piece?.map((p): Pt => [p[0] - x, p[1] - y]);
    const outline = local ? ghostOf(local) : null;
    const late = lateness(item.id);
    const stop = view.stop?.(index);
    // A page comes in from the top down.
    const down = y / pages.height;
    const fresh = {
      index,
      outline,
      appear: stop ? stop.appear + down * 280 + late * 60 : -Infinity,
    };
    loading.set(key, fresh);
    return fresh;
  }

  function beganOf(index: number, { stop, scroll, height, now }: View): number {
    const known = begun.get(index);
    if (known !== undefined) return known;
    const pause = wait * (250 + lateness(`page ${pages.own(index)}`) * 250);
    let from = stop?.(index).load;
    if (from === undefined) {
      const items = pages.page(index);
      const top = Math.min(...items.map((item) => item.y));
      const bottom = Math.max(...items.map((item) => item.y + item.h));
      const y = index * pages.height - scroll;
      // A page taller than the screen counts once it covers the screen from top to bottom.
      const shown = Math.min(y + bottom, height) - Math.max(y + top, 0);
      if (shown < Math.min(bottom - top, height) - 0.5) return Infinity;
      from = now;
    }
    begun.set(index, from + pause);
    return from + pause;
  }

  const colorOf = (item: Item) => colors.parts[item.tint % colors.parts.length];

  /** The finished thing. */
  function drawItem(ctx: CanvasRenderingContext2D, item: Item, x: number, y: number) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1;
    if (item.kind === 'window') drawWindow(ctx, x, y, item.w, item.h);
    if (!item.piece) return;
    const at = item.piece.map((p): Pt => [p[0] - item.x + x, p[1] - item.y + y]);
    if (item.kind === 'window') drawPart(ctx, at, colorOf(item));
    else drawVectorNetwork(ctx, { area: at, island: true, domain: item as unknown as Domain });
  }

  function drawGhost(
    ctx: CanvasRenderingContext2D,
    { w, h }: Item,
    x: number,
    y: number,
    grey: CanvasGradient,
    edge: string,
  ) {
    ctx.fillStyle = colors.window.background;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, config.r);
    ctx.fill();
    ctx.fillStyle = grey;
    ctx.beginPath();
    ctx.roundRect(x, y, w, config.window.toolbar, [config.r, config.r, 0, 0]);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = edge;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, config.r);
    ctx.stroke();
  }

  /** Shadows are slow to draw, so a finished item is painted once and kept while it is near. */
  function pictureOf(item: Item, load: Loading, density: number): HTMLCanvasElement {
    if (load.picture) return load.picture;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((item.w + SHADOW * 2) * density);
    canvas.height = Math.ceil((item.h + SHADOW * 2) * density);
    const ctx = canvas.getContext('2d', P3)!;
    ctx.scale(density, density);
    drawItem(ctx, item, SHADOW, SHADOW);
    return (load.picture = canvas);
  }

  /**
   * Fades what `paint` draws around an item as one thing. A piece hides the inner half of its strokes
   * under its fill: see-through, they would show and look thick. So it is painted solid, on a layer.
   */
  function faded(
    ctx: CanvasRenderingContext2D,
    { x, w, h }: Item,
    y: number,
    alpha: number,
    density: number,
    paint: (ctx: CanvasRenderingContext2D) => void,
  ) {
    if (alpha === 1) return paint(ctx);
    // Giving it a size also wipes it.
    layer.canvas.width = Math.ceil((w + SHADOW * 2) * density);
    layer.canvas.height = Math.ceil((h + SHADOW * 2) * density);
    layer.scale(density, density);
    layer.translate(SHADOW - x, SHADOW - y);
    paint(layer);
    const { width, height } = layer.canvas;
    ctx.globalAlpha = alpha;
    ctx.drawImage(layer.canvas, x - SHADOW, y - SHADOW, width / density, height / density);
    ctx.globalAlpha = 1;
  }

  /** Expects the context to be scaled already, so that one unit is one layout pixel. */
  function draw(ctx: CanvasRenderingContext2D, view: View) {
    const { height, scroll, now, density, shimmer = true } = view;
    const first = Math.max(0, Math.floor((scroll - SHADOW) / pages.height));
    const last = Math.floor((scroll + height + SHADOW) / pages.height);

    const neon = (index: number) => neonOf(pages.own(index));
    const middle = Math.max(0, (scroll + height / 2) / pages.height - 0.5);
    const near = Math.floor(middle);
    const over = smooth((middle - near - 0.15) / 0.7);
    ctx.fillStyle = blendPaper(neon(near).paper, neon(near + 1).paper, over);
    ctx.fillRect(0, 0, width, height);

    const sweep = shimmer ? lerp(-0.6, 1.6, (now / 1800) % 1) * width : -width;
    const sheen = (dark: string, bright: string) => {
      const gradient = ctx.createLinearGradient(sweep - width * 0.3, 0, sweep + width * 0.3, 0);
      gradient.addColorStop(0, dark);
      gradient.addColorStop(0.5, bright);
      gradient.addColorStop(1, dark);
      return gradient;
    };

    for (let index = first; index <= last; index++) {
      const { ghost, wear } = neon(index);
      wear();
      const grey = sheen(ghost.tint, ghost.light);
      const began = beganOf(index, view);
      for (const item of pages.page(index)) {
        const y = index * pages.height + item.y - scroll;
        if (y > height + SHADOW || y + item.h < -SHADOW) continue;
        drawLoading(ctx, item, loadingOf(item, index, view), y, began, view, grey, ghost.tint);
      }
    }

    for (const load of loading.values())
      if (load.picture && (load.index < first - 1 || load.index > last + 1))
        load.picture = undefined;
  }

  function drawLoading(
    ctx: CanvasRenderingContext2D,
    item: Item,
    load: Loading,
    top: number,
    began: number,
    { now, density }: View,
    grey: CanvasGradient,
    edge: string,
  ) {
    if (now < load.appear) return;
    const here = Math.min(1, (now - load.appear) / APPEAR);
    const alpha = Math.min(1, here * 2);
    const y = top + RISE * (1 - settle(here));
    const { x, w, h, kind } = item;
    const t = Math.min(1, Math.max(0, (now - began) / ARRIVE));
    if (kind === 'vertex' && !item.piece) return;
    if (t === 1) {
      const picture = pictureOf(item, load, density);
      ctx.drawImage(
        picture,
        x - SHADOW,
        y - SHADOW,
        picture.width / density,
        picture.height / density,
      );
      return;
    }
    if (kind === 'vertex') {
      const at = item.piece!.map((p): Pt => [p[0], p[1] - item.y + y]);
      drawVectorLoading(ctx, { at, t, now, began, alpha });
      return;
    }

    // The window first, then what is in it.
    const frame = Math.min(1, t / 0.45);
    const inside = Math.max(0, (t - 0.2) / 0.8);
    ctx.globalAlpha = alpha * (1 - frame);
    drawGhost(ctx, item, x, y, grey, edge);
    if (frame > 0) {
      ctx.globalAlpha = frame;
      ctx.lineWidth = 1;
      drawWindow(ctx, x, y, w, h);
      // A half-faded window lets its own shadow through, so the inside is painted over.
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.window.background;
      const bar = config.window.toolbar + 1;
      ctx.fillRect(x + 1, y + bar, w - 2, h - bar - 1);
    }
    ctx.globalAlpha = 1;
    if (!load.outline) return;
    const { shape, ghost: block } = load.outline;
    const bend = opened(t);
    const at = block.map(([gx, gy], i): Pt => [
      x + lerp(gx, shape[i][0], bend),
      y + lerp(gy, shape[i][1], bend),
    ]);
    faded(ctx, item, y, alpha, density, (ctx) => {
      ctx.fillStyle = ctx.strokeStyle = grey;
      ctx.lineJoin = 'round';
      ctx.lineWidth = EDGE;
      trace(ctx, at);
      ctx.fill();
      ctx.stroke();
    });
    if (inside > 0)
      faded(ctx, item, y, Math.min(1, inside * 1.6), density, (ctx) => {
        ctx.lineJoin = 'round';
        drawPart(ctx, at, colorOf(item));
      });
  }

  return { draw };
}
