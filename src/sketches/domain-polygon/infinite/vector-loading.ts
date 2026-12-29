import { colors } from '../window/config';

type Pt = Point;

/** How long a placeholder takes to turn into the real thing, in milliseconds. */
export const ARRIVE = 420;

export interface VectorLoading {
  /** The outline, where it is on the screen. */
  at: Pt[];
  /** 0 while it loads, 1 once it is there. */
  t: number;
  /** Milliseconds. */
  now: number;
  /** When `t` left 0, on the same clock. */
  began: number;
  /** Fades all of it. */
  alpha: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => clamp(v) ** 2 * (3 - 2 * clamp(v));
/** Goes a little too far, and comes back. */
export const settle = (v: number, over = 1.1) => {
  const u = clamp(v) - 1;
  return 1 + (over + 1) * u ** 3 + over * u ** 2;
};

/** How far each part of the polygon has opened. They share it, so that they all land together. */
export const opened = (t: number) => smooth((t - 0.15) / 0.85);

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
export function drawVectorLoading(
  ctx: CanvasRenderingContext2D,
  { at, t, now, began, alpha }: VectorLoading,
) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1;
  const points = pointsAt(at, t, now, began);
  if (t > 0) drawConnector(ctx, points, alpha * smooth(t / 0.35));
  drawVertices(ctx, points, alpha);
  ctx.restore();
}

/** Where the vertices are by now. */
function pointsAt(at: Pt[], t: number, now: number, began: number): Pt[] {
  const [x0, x1, y0, y1] = boundsOf(at);
  const n = at.length;
  const [cx, cy] = [0, 1].map((k) => at.reduce((sum, p) => sum + p[k], 0) / n);
  const ring = Math.min(26, Math.max(10, Math.min(x1 - x0, y1 - y0) / 2));

  if (t === 0)
    return at.map((_, i): Pt => {
      const angle = spin(i, n, now);
      return [cx + Math.cos(angle) * ring, cy + Math.sin(angle) * ring];
    });

  const corners = cornersFrom(at, [cx, cy]);
  // On the ring they all look alike, so any can go to any corner as long as they keep their order.
  // The first takes the corner that lets the ring run on for a bit and no more.
  const from = spin(0, n, began);
  const ahead = (angle: number) => mod(angle - from - 1, TURN);
  const first = corners.reduce((k, c, i) => (ahead(c.angle) < ahead(corners[k].angle) ? i : k), 0);
  const lap = from + 1 + ahead(corners[first].angle) - corners[first].angle;

  // Done turning before it is wide, or a long outline would swing across its neighbours.
  const turn = clamp(t / TURNING);
  const open = opened(t);
  return corners.map((_, i): Pt => {
    const corner = corners[(first + i) % n];
    const to = corner.angle + lap + (first + i >= n ? TURN : 0);
    const start = spin(i, n, began);
    // As fast as it was going, down to a stop.
    const speed = (start - spin(i, n, began - 1)) * ARRIVE * TURNING;
    const angle = lerp(start, to, smooth(turn)) + speed * turn * (1 - turn) ** 2;
    const r = lerp(ring, corner.r, open);
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });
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
  ctx.fillStyle = colors.window.background;
  ctx.strokeStyle = colors.vector.connector;
  trace(ctx, points);
  ctx.fill();
  ctx.stroke();
}

function drawVertices(ctx: CanvasRenderingContext2D, points: Pt[], alpha: number) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors.window.background;
  ctx.strokeStyle = colors.vector.fg;
  for (const [x, y] of points) {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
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
