/**
 * A pierced screen in one of the windows of ./windows, for the jali variants.
 *
 * A technique only has to hand over the polygons its pattern is made of. Here they turn
 * into one slab of stone: every outline becomes a bar, every polygon an opening between bars.
 * The slab has depth, slid right like the arch's own extrusion, so each bar shows its side.
 *
 * Not a sketch: it exports no `sketch`, so the gallery and archive skip it.
 */
import type { CuspPalette } from '../../colors/cusphanger';
import type { FrameColors, WindowFrame } from '../differential-growth/window-frame';

export type Vec2 = [number, number];

export interface Opening {
  points: Vec2[];
  /** What shows through, or null to leave the polygon solid stone. */
  color: string | null;
}

export interface Screen {
  openings: Opening[];
  /** Bar thickness, in px. */
  bar: number;
  /** How far the slab goes back, in px. */
  depth: number;
}

/** Stone in the strongest colour, its sides one step quieter. */
export const stoneColors = (palette: CuspPalette): FrameColors => ({
  front: palette.tiers.high[0].css,
  side: palette.tiers.mid[1].css,
  top: palette.tiers.mid[1].css,
});

export function drawScreen(
  context: CanvasRenderingContext2D,
  frame: WindowFrame,
  { openings, bar, depth }: Screen,
  colors: FrameColors,
) {
  const outlines = new Path2D();
  const solids = new Path2D();
  for (const { points, color } of openings) {
    const path = new Path2D();
    points.forEach(([x, y]) => path.lineTo(x, y));
    path.closePath();
    outlines.addPath(path);
    if (color === null) solids.addPath(path);
  }

  const stone = (color: string) => {
    context.fillStyle = color;
    context.strokeStyle = color;
    context.lineWidth = bar;
    context.lineJoin = 'round';
    context.fill(solids);
    context.stroke(outlines);
    // The frame's inner edge belongs to the slab too, so it gets a side as well.
    context.stroke(frame.aperture);
  };

  frame.back?.(context, colors);

  context.save();
  context.clip(frame.aperture);
  for (const { points, color } of openings) {
    if (color === null) continue;
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x, y));
    context.closePath();
    context.fillStyle = color;
    context.fill();
    // Close the hairline between neighbouring fills; bars cover it later.
    context.strokeStyle = color;
    context.lineWidth = 1;
    context.stroke();
  }
  // Slide the slab back a pixel at a time to draw its sides, then lay the face on top.
  for (let d = Math.round(depth); d >= 1; d--) {
    context.save();
    context.translate(d, 0);
    stone(colors.side);
    context.restore();
  }
  stone(colors.front);
  context.restore();

  frame.draw(context, colors);
  // Two clips meet along the aperture and leave a hairline; the slab and frame are one piece.
  context.lineWidth = 2;
  context.lineJoin = 'miter';
  context.strokeStyle = colors.front;
  context.stroke(frame.aperture);
}
