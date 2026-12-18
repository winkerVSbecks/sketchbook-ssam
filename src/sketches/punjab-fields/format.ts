/**
 * The frame Fields is shown in: `square`, the 1080 × 1080 canvas it has always
 * had, or `reel`, an Instagram Reel's 1080 × 1920 (9:16).
 *
 * The land does not change with the frame. Its plan is laid out on the square
 * canvas in both (`LAND`), so a seed gives the same plots, roads and tractors,
 * and the pan, its reach and the drift's moves are measured on it as before.
 * The frame is a window onto that land centred on the same point: a reel shows
 * the square's land and more above and below it, at the same scale, so lines,
 * plants and plots are the size they are in the square at the same zoom.
 *
 * Exports follow the frame: the export folder's size is the frame's width in
 * pixels, so a take is 1080 × 1080 or 2160 × 2160 in the square and 1080 × 1920
 * or 2160 × 3840 in the reel. Widescreen bars belong to the square only: a
 * 2.39:1 opening in a 9:16 frame would leave a strip under a quarter of it.
 */
import type { Pt } from '../../ui';
import type { View } from './gestures';

export type Format = 'square' | 'reel';
export const FORMATS: Format[] = ['square', 'reel'];
/** What a fresh load opens in: the square, as before. */
export const DEFAULT_FORMAT: Format = 'square';

/** Each frame's size in canvas units. */
export const FRAME_SIZES: Record<Format, Pt> = {
  square: { x: 1080, y: 1080 },
  reel: { x: 1080, y: 1920 },
};

/** The canvas the land's plan is laid out on, in both frames: the square's. */
export const LAND: Pt = FRAME_SIZES.square;

/** Whether the camera folder's widescreen bars apply in a frame. */
export const hasWidescreen = (format: Format) => format === 'square';

/**
 * Where the land's origin falls on the frame, before snapping: the middle of
 * the frame shows the land's middle moved by the pan, and the zoom holds it
 * still. In the square this is `(size / 2)(1 - zoom) - pan × zoom`, as before.
 */
export function viewOrigin({ pan, zoom }: View, frame: Pt, land: Pt = LAND): Pt {
  // Written so that in the square, where the first term is 0, it is the old sum exactly.
  return {
    x: (frame.x - land.x) / 2 + (land.x / 2) * (1 - zoom) - pan.x * zoom,
    y: (frame.y - land.y) / 2 + (land.y / 2) * (1 - zoom) - pan.y * zoom,
  };
}

/** A rectangle in land units. */
export interface FrameBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The land a frame shows at a view, in land units, with `margin` more on every
 * side: what the sketch loads, draws and builds lines for. `origin` is the
 * snapped one the sketch draws at, if given.
 */
export function visibleBounds(
  view: View,
  frame: Pt,
  margin = 0,
  origin: Pt = viewOrigin(view, frame),
): FrameBounds {
  return {
    x: -origin.x / view.zoom - margin,
    y: -origin.y / view.zoom - margin,
    w: frame.x / view.zoom + 2 * margin,
    h: frame.y / view.zoom + 2 * margin,
  };
}

/** A video take's size in pixels: the export folder's `size` across, the frame's shape. */
export function exportPixels(format: Format, size: number): [number, number] {
  const { x, y } = FRAME_SIZES[format];
  return [size, Math.round((size * y) / x)];
}

/** The export folder's label for a size in a frame: its pixels, width × height. */
export function sizeLabel(format: Format, size: number): string {
  const [w, h] = exportPixels(format, size);
  return `${w} × ${h}`;
}
