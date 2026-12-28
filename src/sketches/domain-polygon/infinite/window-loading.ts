import { colors, config } from '../window/config';
import { drawWindow } from '../window/ui';
import { clamp, lerp, settle } from './vector-loading';

/**
 * How a window comes in.
 * - `open`: it waits as a tiny window in the middle of its cell, and opens to fill it.
 * - `unroll`: it waits as a title bar, and the rest rolls down out of it.
 * - `fade`: it waits at full size, and only its colours come in.
 * In the first two its three buttons bob while it loads.
 */
export const windowStates = ['open', 'unroll', 'fade'] as const;
export type WindowState = (typeof windowStates)[number];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const { toolbar, button, buttonSpacing } = config.window;
/** The tiny window. */
const TINY = { w: 72, h: 56 };

/** Where the window is by now. `t` is 0 while it loads, 1 once it is there. */
export function windowBox(state: WindowState, { x, y, w, h }: Box, t: number): Box {
  if (state === 'open') {
    // Across first, then down.
    const wide = lerp(Math.min(TINY.w, w), w, settle(t / 0.65, 0.5));
    const high = lerp(Math.min(TINY.h, h), h, settle((t - 0.1) / 0.65, 0.5));
    return { x: x + (w - wide) / 2, y: y + (h - high) / 2, w: wide, h: high };
  }
  if (state === 'unroll') return { x, y, w, h: lerp(toolbar, h, settle(t / 0.7, 0.5)) };
  return { x, y, w, h };
}

/** How far along what is in the window is: it follows the window. */
export const insideOf = (state: WindowState, t: number) =>
  state === 'fade' ? clamp((t - 0.2) / 0.8) : clamp((t - 0.3) / 0.7);

/** Takes a point of the finished window, from its top left corner, to where it is in `box`. */
export function placeIn(state: WindowState, item: Box, box: Box, [px, py]: Point): Point {
  if (state !== 'open') return [box.x + px, box.y + py];
  return [
    box.x + px * (box.w / item.w),
    box.y + toolbar + (py - toolbar) * ((box.h - toolbar) / (item.h - toolbar)),
  ];
}

/** The window without what is in it: a grey one, and the real one coming in over it. */
export function drawFrame(
  ctx: CanvasRenderingContext2D,
  state: WindowState,
  { x, y, w, h }: Box,
  { t, now, grey, alpha }: { t: number; now: number; grey: CanvasGradient; alpha: number },
) {
  const real = clamp(t / 0.45);
  ctx.lineWidth = 1;
  ctx.globalAlpha = alpha * (1 - real);
  ctx.fillStyle = grey;
  ctx.beginPath();
  ctx.roundRect(x, y, w, toolbar, [config.r, config.r, 0, 0]);
  ctx.fill();
  ctx.strokeStyle = colors.window.topbar[1];
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, config.r);
  ctx.stroke();
  if (state !== 'fade') drawWaitingButtons(ctx, x, y, now);
  if (real > 0) {
    ctx.globalAlpha = real;
    drawWindow(ctx, x, y, w, h);
    // A half-faded window lets its own shadow through, so the inside is painted over.
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.background;
    const bar = toolbar + 1;
    if (h > bar + 1) ctx.fillRect(x + 1, y + bar, w - 2, h - bar - 1);
  }
  ctx.globalAlpha = 1;
}

/** Where `drawWindow` puts them, one hopping after another. */
function drawWaitingButtons(ctx: CanvasRenderingContext2D, x: number, y: number, now: number) {
  ctx.fillStyle = colors.background;
  for (let i = 0; i < 3; i++) {
    const hop = Math.max(0, Math.sin((now / 900) * Math.PI * 2 - i * 0.9));
    ctx.beginPath();
    ctx.arc(x + buttonSpacing * (0.75 + i), y + 11 - hop * 4, button, 0, Math.PI * 2);
    ctx.fill();
  }
}
