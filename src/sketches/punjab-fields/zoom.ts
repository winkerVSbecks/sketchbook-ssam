/**
 * What the zoom does to the drawing. Plots, ways and plants are scaled by it;
 * the lines are not, they are redrawn. Zoomed out, lines are finer, closer
 * together and cover more, so small fields are a dense texture. Zoomed in, they
 * are bolder and more open. At 1 nothing is changed.
 */

/** 1 is the plan at its own size. At the farthest the view is four canvases across. */
export const ZOOM = { min: 0.25, max: 2 };

/**
 * On the canvas, the space from line to line grows by this power of the zoom: 0
 * would hold it at one size, 1 would change it as much as the fields.
 */
const SPACING_POWER = 0.5;
/**
 * The share of that space the lines cover goes by this power of the zoom. It is
 * below 0, so the gaps between lines shrink faster than the lines do. The widest
 * lines (`LINE_WEIGHT`) must still leave a gap at the farthest zoom.
 */
const COVERAGE_POWER = -0.08;
/** No line is thinner on the canvas than this, in plan cells at zoom 1. */
const LEAST_WIDTH = 0.2;
/** Power of the zoom that plants hold back from shrinking, so a tree stays a dot, not a speck. */
const PLANT_POWER = -0.25;

export interface LineFit {
  /** Between neighbouring lines, in plan cells, where the plan at its own size has 1. */
  spacing: number;
  /** Line width against that spacing, as a share of what the plan at its own size has. */
  coverage: number;
  /** The thinnest a line may be, in plan cells. */
  leastWidth: number;
}

export function lineFit(zoom: number): LineFit {
  return {
    spacing: zoom ** SPACING_POWER / zoom,
    coverage: zoom ** COVERAGE_POWER,
    leastWidth: LEAST_WIDTH / zoom,
  };
}

/** Size of plants against the plots around them. They are never smaller than planned. */
export const plantSize = (zoom: number) => Math.max(1, zoom ** PLANT_POWER);
