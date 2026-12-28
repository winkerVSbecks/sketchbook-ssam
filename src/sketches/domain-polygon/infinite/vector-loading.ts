import { colors } from '../window/config';

type Pt = Point;

/**
 * What stands in for an outline until it loads.
 * - `typing`: its vertices wait in a row and bob, like someone typing, then go to their corners.
 * - `spinner`: its vertices chase each other round a ring, and the ring opens into the outline.
 * - `block`: a grey block, as in the windows. It takes the outline's shape and drains away.
 * - `dashes`: the outline itself, in faint dashes that run round until it holds.
 */
export const vectorStates = ['typing', 'spinner', 'block', 'dashes'] as const;
export type VectorState = (typeof vectorStates)[number];

export interface VectorLoading {
  /** The outline, where it is on the screen. */
  at: Pt[];
  /** The same outline and its bounding box, point for point. */
  outline: { shape: Pt[]; ghost: Pt[] };
  /** 0 while it loads, 1 once it is there. */
  t: number;
  /** Milliseconds. */
  now: number;
  /** The light that sweeps over the ghosts. */
  grey: CanvasGradient;
  /** Fades all of it. */
  alpha: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
/** Goes a little too far, and comes back. */
export const settle = (v: number, over = 1.1) => {
  const u = clamp(v) - 1;
  return 1 + (over + 1) * u ** 3 + over * u ** 2;
};

export function drawVectorLoading(
  ctx: CanvasRenderingContext2D,
  state: VectorState,
  loading: VectorLoading,
) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1;
  if (state === 'block') drawBlock(ctx, loading);
  else if (state === 'dashes') drawDashes(ctx, loading);
  else drawGathered(ctx, loading, state === 'typing' ? inRow : inRing);
  ctx.restore();
}

/** Where vertex `i` of `n` waits, from the middle of a `w` by `h` box, and how strongly it shows. */
type Waiting = (i: number, n: number, w: number, h: number, now: number) => [number, number, number];

const inRow: Waiting = (i, n, w, h, now) => {
  const step = Math.min(26, Math.max(w, h) / n);
  const along = (i - (n - 1) / 2) * step;
  const up = Math.max(0, Math.sin((now / 1100) * Math.PI * 2 - i * 0.8));
  // A tall, thin outline has no room for a row, so its vertices queue downwards.
  return w < n * step && h > w ? [up * 6, along, up] : [along, -up * 12, up];
};

const inRing: Waiting = (i, n, w, h, now) => {
  const r = Math.min(26, Math.max(10, Math.min(w, h) / 2));
  // They bunch up and spread out as they go round.
  const angle = (now / 1000) * Math.PI * 2 + (i / n) * Math.PI * (1.25 + 0.5 * Math.sin(now / 320));
  return [Math.cos(angle) * r, Math.sin(angle) * r, (i + 1) / n];
};

function drawGathered(
  ctx: CanvasRenderingContext2D,
  { at, t, now, alpha }: VectorLoading,
  waiting: Waiting,
) {
  const [x0, x1, y0, y1] = boundsOf(at);
  const n = at.length;
  // Big enough to read as a placeholder, unless the outline itself is small.
  const big = Math.min(7, Math.max(3, Math.max(x1 - x0, y1 - y0) / n / 3.5));
  const strength: number[] = [];
  const points = at.map(([x, y], i): Pt => {
    const [dx, dy, strong] = waiting(i, n, x1 - x0, y1 - y0, now);
    strength.push(strong);
    // One leaves after another.
    const go = settle((t - (i / n) * 0.3) / 0.7, 0.7);
    return [lerp((x0 + x1) / 2 + dx, x, go), lerp((y0 + y1) / 2 + dy, y, go)];
  });
  // The lines stretch out between them.
  ctx.globalAlpha = alpha * smooth(t / 0.35);
  ctx.strokeStyle = colors.vector.connector;
  trace(ctx, points);
  ctx.stroke();
  const real = smooth(t / 0.6);
  points.forEach(([x, y], i) => {
    ctx.globalAlpha = alpha * (1 - real) * lerp(0.45, 1, strength[i]);
    ctx.fillStyle = colors.vector.connector;
    dot(ctx, x, y, lerp(big, 3, real));
    ctx.fill();
  });
  drawVertices(ctx, points, alpha * real);
}

function drawBlock(ctx: CanvasRenderingContext2D, { at, outline, t, grey, alpha }: VectorLoading) {
  const [x0, , y0] = boundsOf(at);
  const [sx, , sy] = boundsOf(outline.shape);
  const bend = settle(t / 0.7);
  const points = outline.ghost.map(([gx, gy], i): Pt => [
    x0 - sx + lerp(gx, outline.shape[i][0], bend),
    y0 - sy + lerp(gy, outline.shape[i][1], bend),
  ]);
  ctx.globalAlpha = alpha * (1 - smooth((t - 0.3) / 0.7));
  ctx.fillStyle = grey;
  trace(ctx, points);
  ctx.fill();
  ctx.globalAlpha = alpha * smooth(t / 0.4);
  ctx.strokeStyle = colors.vector.connector;
  ctx.stroke();
  at.forEach(([x, y], i) => {
    const pop = settle((t - 0.45 - (i / at.length) * 0.25) / 0.3, 2.5);
    if (pop > 0) drawVertices(ctx, [[x, y]], alpha, 3 * pop);
  });
}

function drawDashes(ctx: CanvasRenderingContext2D, { at, t, now, alpha }: VectorLoading) {
  // The gaps close.
  const gap = 6 * (1 - smooth(t));
  ctx.globalAlpha = alpha * lerp(0.75, 1, t);
  ctx.strokeStyle = colors.vector.connector;
  ctx.setLineDash(gap > 0.01 ? [12 - gap, gap] : []);
  ctx.lineDashOffset = -(now / 1000) * 24;
  trace(ctx, at);
  ctx.stroke();
  ctx.setLineDash([]);
  at.forEach((p, i) => {
    const pop = settle((t - (i / at.length) * 0.5) / 0.5, 2.5);
    if (pop > 0) drawVertices(ctx, [p], alpha, 3 * pop);
  });
}

function drawVertices(ctx: CanvasRenderingContext2D, points: Pt[], alpha: number, r = 3) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors.window.background;
  ctx.strokeStyle = colors.vector.fg;
  for (const [x, y] of points) {
    dot(ctx, x, y, r);
    ctx.fill();
    ctx.stroke();
  }
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
}

export function trace(ctx: CanvasRenderingContext2D, points: Pt[]) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function boundsOf(points: Pt[]): [number, number, number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}
