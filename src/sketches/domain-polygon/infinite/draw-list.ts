import { colors, config } from '../window/config';
import { drawPart, drawVectorNetwork, drawWindow } from '../window/ui';
import type { Domain } from '../types';
import type { Item, Pages } from './pages';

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
   * Pixels a second, when the list only ever scrolls at one speed. How far something has loaded then
   * follows from where it is on the screen, so the same scroll position always gives the same frame.
   */
  speed?: number;
  /** The light that sweeps over the ghosts. */
  shimmer?: boolean;
}

interface Loading {
  /** When all of it was first on the screen, or null before that. */
  seen: number | null;
  /** How long it then still takes to load. */
  wait: number;
  outline: { shape: Pt[]; ghost: Pt[] } | null;
  picture?: HTMLCanvasElement;
}

/** Shadows reach this far past a window. */
const SHADOW = 30;
/** How long a ghost takes to turn into the real thing. */
const ARRIVE = 700;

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

/**
 * The pages, one after another, drawn with the three things in `window/sketch`: windows, solid
 * pieces of polygon, and vertices where there is no window.
 *
 * Each window comes into view as a ghost: a grey window holding a grey block, which is all a
 * placeholder knows. It stays one until all of it is on screen. Then the real one arrives, and the
 * block turns out to be a piece of polygon. `wait` stretches the short, uneven pause in between.
 */
export function createList(pages: Pages, width: number, wait: number) {
  const loading = new Map<string, Loading & { index: number }>();

  function loadingOf(item: Item, index: number, view: View): Loading {
    // By place in the list, not by page: in a loop, a page that comes round again loads again.
    const key = `${index}:${item.id}`;
    const known = loading.get(key);
    if (known) return known;
    const { piece, x, y, h } = item;
    const local = piece?.map((p): Pt => [p[0] - x, p[1] - y]);
    const outline = local ? ghostOf(local) : null;
    // At one speed, that moment follows from the place in the list.
    const entry = index * pages.height + y + Math.min(h, view.height) - view.height;
    const seen = view.speed ? (entry / view.speed) * 1000 : null;
    const fresh = { index, outline, seen, wait: wait * (100 + lateness(item.id) * 500) };
    loading.set(key, fresh);
    return fresh;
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
  ) {
    ctx.fillStyle = grey;
    ctx.beginPath();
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
  function pictureOf(item: Item, load: Loading, density: number): HTMLCanvasElement {
    if (load.picture) return load.picture;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((item.w + SHADOW * 2) * density);
    canvas.height = Math.ceil((item.h + SHADOW * 2) * density);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(density, density);
    drawItem(ctx, item, SHADOW, SHADOW);
    return (load.picture = canvas);
  }

  /** Expects the context to be scaled already, so that one unit is one layout pixel. */
  function draw(ctx: CanvasRenderingContext2D, view: View) {
    const { height, scroll, now, density, shimmer = true } = view;
    const first = Math.max(0, Math.floor((scroll - SHADOW) / pages.height));
    const last = Math.floor((scroll + height + SHADOW) / pages.height);

    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);

    const sweep = shimmer ? lerp(-0.6, 1.6, (now / 1800) % 1) * width : -width;
    const sheen = (dark: string, bright: string) => {
      const gradient = ctx.createLinearGradient(sweep - width * 0.3, 0, sweep + width * 0.3, 0);
      gradient.addColorStop(0, dark);
      gradient.addColorStop(0.5, bright);
      gradient.addColorStop(1, dark);
      return gradient;
    };
    const [pale, mid] = colors.window.topbar;
    const light = { grey: sheen(mid, pale), edge: sheen(colors.vector.connector, mid) };

    for (let index = first; index <= last; index++)
      for (const item of pages.page(index)) {
        const y = index * pages.height + item.y - scroll;
        if (y > height + SHADOW || y + item.h < -SHADOW) continue;
        drawLoading(ctx, item, loadingOf(item, index, view), y, view, light);
      }

    for (const load of loading.values())
      if (load.picture && (load.index < first - 1 || load.index > last + 1))
        load.picture = undefined;
  }

  function drawLoading(
    ctx: CanvasRenderingContext2D,
    item: Item,
    load: Loading,
    y: number,
    { now, density, height }: View,
    light: { grey: CanvasGradient; edge: CanvasGradient },
  ) {
    const { x, w, h, kind } = item;
    const { grey } = light;
    // A cell taller than the screen counts once it covers the screen from top to bottom.
    const shown = Math.min(y + h, height) - Math.max(y, 0);
    if (load.seen === null && shown > Math.min(h, height) - 0.5) load.seen = now;
    const t =
      load.seen === null ? 0 : Math.min(1, Math.max(0, (now - load.seen - load.wait) / ARRIVE));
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
      drawVertexLoading(ctx, at, t, light.edge);
      return;
    }

    ctx.globalAlpha = 1 - t;
    drawGhost(ctx, item, x, y, grey);
    if (t > 0) {
      ctx.globalAlpha = t;
      ctx.lineWidth = 1;
      drawWindow(ctx, x, y, w, h);
      // A half-faded window lets its own shadow through, so the inside is painted over.
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.background;
      const bar = config.window.toolbar + 1;
      ctx.fillRect(x + 1, y + bar, w - 2, h - bar - 1);
    }
    ctx.globalAlpha = 1;
    if (!load.outline) return;
    const { shape, ghost } = load.outline;
    const bend = 1 - Math.pow(1 - t, 3);
    const at = ghost.map(([gx, gy], i): Pt => [
      x + lerp(gx, shape[i][0], bend),
      y + lerp(gy, shape[i][1], bend),
    ]);
    ctx.fillStyle = grey;
    trace(ctx, at);
    ctx.fill();
    if (t > 0) {
      ctx.globalAlpha = t;
      ctx.lineJoin = 'round';
      drawPart(ctx, at, colorOf(item));
      ctx.globalAlpha = 1;
    }
  }

  /**
   * An outline starts as a selection box, the way a layer is held in Figma: a grey frame with a
   * handle in each corner. Then the line draws itself round, leaving a vertex wherever it turns.
   */
  function drawVertexLoading(
    ctx: CanvasRenderingContext2D,
    at: Pt[],
    t: number,
    edge: CanvasGradient,
  ) {
    const xs = at.map((p) => p[0]);
    const ys = at.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    ctx.fillStyle = colors.background;
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.5;
    // The box lets go once the line is most of the way round.
    ctx.globalAlpha = Math.min(1, (1 - t) / 0.4);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    // Smaller handles on a small box, so that they never meet.
    const size = Math.min(8, (x1 - x0) / 2.5, (y1 - y0) / 2.5);
    for (const x of [x0, x1])
      for (const y of [y0, y1]) {
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
        ctx.strokeRect(x - size / 2, y - size / 2, size, size);
      }
    ctx.globalAlpha = 1;
    if (t === 0) return;

    const ends = [0];
    at.forEach((a, i) => {
      const b = at[(i + 1) % at.length];
      ends.push(ends[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    });
    const round = ends[at.length];
    const drawn = round * (t * t * (3 - 2 * t));
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.vector.connector;
    ctx.setLineDash([drawn, round]);
    trace(ctx, at);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = colors.window.background;
    ctx.strokeStyle = colors.vector.fg;
    at.forEach(([x, y], i) => {
      if (ends[i] > drawn) return;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }

  return { draw };
}
