import { colors } from '../window/config';

type Pt = Point;

/**
 * What stands in for an outline until it loads.
 * - `spinner`: its vertices chase each other round a ring, and the ring opens into the outline.
 * - `typing`: its vertices wait in a row and bob, like someone typing, then go to their corners.
 * - `block`: a grey block, as in the windows. It takes the outline's shape and drains away.
 * - `dashes`: the outline itself, in faint dashes that run round until it holds.
 */
export const vectorStates = ['spinner', 'typing', 'block', 'dashes'] as const;
export type VectorState = (typeof vectorStates)[number];

/** How long a placeholder takes to turn into the real thing, in milliseconds. */
export const ARRIVE = 900;

export interface VectorLoading {
  /** The outline, where it is on the screen. */
  at: Pt[];
  /** The same outline and its bounding box, point for point. */
  outline: { shape: Pt[]; ghost: Pt[] };
  /** 0 while it loads, 1 once it is there. */
  t: number;
  /** Milliseconds. */
  now: number;
  /** When `t` left 0, on the same clock. */
  began: number;
  /** The light that sweeps over the ghosts. */
  grey: CanvasGradient;
  /** Fades all of it. */
  alpha: number;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number) => Math.min(1, Math.max(0, v));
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
  else if (state === 'typing') drawTyping(ctx, loading);
  else drawSpinner(ctx, loading);
  ctx.restore();
}

function drawTyping(ctx: CanvasRenderingContext2D, { at, t, now, alpha }: VectorLoading) {
  const [x0, x1, y0, y1] = boundsOf(at);
  const [w, h, n] = [x1 - x0, y1 - y0, at.length];
  // Big enough to read as a placeholder, unless the outline itself is small.
  const big = Math.min(7, Math.max(3, Math.max(w, h) / n / 3.5));
  const step = Math.min(26, Math.max(w, h) / n);
  // A tall, thin outline has no room for a row, so its vertices queue downwards.
  const queue = w < n * step && h > w;
  const bob = (i: number) => Math.max(0, Math.sin((now / 1100) * Math.PI * 2 - i * 0.8));
  const points = at.map(([x, y], i): Pt => {
    const along = (i - (n - 1) / 2) * step;
    const [dx, dy] = queue ? [bob(i) * 6, along] : [along, -bob(i) * 12];
    // One leaves after another.
    const go = settle((t - (i / n) * 0.3) / 0.7, 0.7);
    return [lerp((x0 + x1) / 2 + dx, x, go), lerp((y0 + y1) / 2 + dy, y, go)];
  });
  // The lines stretch out between them.
  drawConnector(ctx, points, alpha * smooth(t / 0.35));
  const real = smooth(t / 0.6);
  points.forEach(([x, y], i) => {
    ctx.globalAlpha = alpha * (1 - real) * lerp(0.45, 1, bob(i));
    ctx.fillStyle = colors.vector.connector;
    dot(ctx, x, y, lerp(big, 3, real));
    ctx.fill();
  });
  drawVertices(ctx, points, alpha * real);
}

const TURN = Math.PI * 2;
/** How much of its arrival an outline spends turning. */
const TURNING = 0.7;

/** Where the spinner has vertex `i` of `n`. They bunch up and spread out as they go round. */
const spin = (i: number, n: number, now: number) =>
  (now / 1000) * TURN + (i / n) * Math.PI * (1.25 + 0.5 * Math.sin(now / 320));

/**
 * The vertices go round a ring. When the outline loads the ring slows down and opens, and each
 * vertex swings out to its corner. They never pass each other, so the outline never crosses itself.
 */
function drawSpinner(ctx: CanvasRenderingContext2D, { at, t, now, began, alpha }: VectorLoading) {
  const [x0, x1, y0, y1] = boundsOf(at);
  const n = at.length;
  const [cx, cy] = [0, 1].map((k) => at.reduce((sum, p) => sum + p[k], 0) / n);
  const ring = Math.min(26, Math.max(10, Math.min(x1 - x0, y1 - y0) / 2));

  if (t === 0) {
    const waiting = at.map((_, i): Pt => {
      const angle = spin(i, n, now);
      return [cx + Math.cos(angle) * ring, cy + Math.sin(angle) * ring];
    });
    drawVertices(ctx, waiting, alpha);
    return;
  }

  const corners = cornersFrom(at, [cx, cy]);
  // On the ring they all look alike, so any can go to any corner as long as they keep their order.
  // The first takes the corner that lets the ring run on for a bit and no more.
  const from = spin(0, n, began);
  const ahead = (angle: number) => mod(angle - from - 2, TURN);
  const first = corners.reduce((k, c, i) => (ahead(c.angle) < ahead(corners[k].angle) ? i : k), 0);
  const lap = from + 2 + ahead(corners[first].angle) - corners[first].angle;

  // Done turning before it is wide, or a long outline would swing across its neighbours.
  const turn = clamp(t / TURNING);
  const open = smooth((t - 0.15) / 0.85);
  const points = corners.map((_, i): Pt => {
    const corner = corners[(first + i) % n];
    const to = corner.angle + lap + (first + i >= n ? TURN : 0);
    const start = spin(i, n, began);
    // As fast as it was going, down to a stop.
    const speed = (start - spin(i, n, began - 1)) * ARRIVE * TURNING;
    const angle = lerp(start, to, smooth(turn)) + speed * turn * (1 - turn) ** 2;
    const r = lerp(ring, corner.r, open);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });
  drawConnector(ctx, points, alpha * smooth(t / 0.35));
  drawVertices(ctx, points, alpha);
}

const mod = (a: number, b: number) => ((a % b) + b) % b;

/** The corners as seen from the middle, in order, with angles that go up all the way round. */
function cornersFrom(at: Pt[], [cx, cy]: Pt) {
  const polar = at.map(([x, y]) => ({
    angle: Math.atan2(y - cy, x - cx),
    r: Math.hypot(x - cx, y - cy),
  }));
  const step = (a: number, b: number) => mod(b - a + Math.PI, TURN) - Math.PI;
  const round = polar.reduce(
    (sum, p, i) => sum + step(p.angle, polar[(i + 1) % polar.length].angle),
    0,
  );
  if (round < 0) polar.reverse();
  for (let i = 1; i < polar.length; i++)
    polar[i].angle = polar[i - 1].angle + step(polar[i - 1].angle, polar[i].angle);
  return polar;
}

function drawConnector(ctx: CanvasRenderingContext2D, points: Pt[], alpha: number) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = colors.vector.connector;
  trace(ctx, points);
  ctx.stroke();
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
