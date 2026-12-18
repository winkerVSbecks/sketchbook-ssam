/**
 * Widescreen bars for Fields: solid bands of the darkest colour (Black Stallion)
 * across the top and bottom of the canvas, so the picture left between them is
 * 2.39:1 and centred. They are a mask only, drawn last over the frame: nothing
 * under them is framed or built any differently. Each bar is a whole number of
 * device pixels, so its edge is hard; a canvas already 2.39:1 or wider gets none.
 */
import { overlayPalette } from './palette';

/** The opening's width over its height. */
export const WIDESCREEN_RATIO = 2.39;

/** The height of each bar, top and bottom, in canvas units: 0 when none is needed. */
export function widescreenBar(width: number, height: number, pixelRatio: number): number {
  const opening = width / WIDESCREEN_RATIO;
  const devicePixels = Math.max(0, Math.round(((height - opening) / 2) * pixelRatio));
  return devicePixels / pixelRatio;
}

/** What `drawWidescreen` uses of a canvas context. */
export type WidescreenContext = Pick<CanvasRenderingContext2D, 'fillRect'> & { fillStyle: unknown };

/** Draws the two bars over whatever is on the canvas; with `on` false, draws nothing. */
export function drawWidescreen(
  context: WidescreenContext,
  width: number,
  height: number,
  pixelRatio: number,
  on: boolean,
): void {
  const bar = on ? widescreenBar(width, height, pixelRatio) : 0;
  if (bar <= 0) return;
  context.fillStyle = overlayPalette.shadow;
  context.fillRect(0, 0, width, bar);
  context.fillRect(0, height - bar, width, bar);
}
