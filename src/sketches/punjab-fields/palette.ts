/**
 * Field colours, all off `cuspPalette`: one palette per hue, its contrast
 * targets set per plot kind so green comes out deep, crop straw and earth quiet.
 * The dirt between plots is darker than any plot's lines, so it divides them.
 */
import { cuspPalette } from '../../colors/cusphanger';
import type { PlotKind, WayKind } from './layout';

type Targets = { high: number; mid: number; low: number };

export interface FieldPalette {
  /** Shadowed dirt: shows only in the bunds and along the ways. */
  ground: string;
  /** Each plot takes one entry of its kind. */
  plots: Record<PlotKind, PlotColors[]>;
}

export interface PlotColors {
  /** Solid beneath the lines: a deeper shade of their hue, so no dirt shows between them. */
  underlay: string;
  /** The plot's lines mix these. */
  lines: string[];
}

const DIRT_HUE = 62;

/** A single-hue palette on light ground, as [high, mid, low]. Unshuffled, so the hue is the one asked for. */
function inks(hue: number, saturation: number, targets: Targets): string[] {
  const { fg } = cuspPalette({
    hue,
    saturation,
    targets,
    count: 1,
    shuffle: false,
    ground: 'light',
  });
  return fg.map(({ css }) => css);
}

/** A plot's colours: the darkest tier lies under the two lighter ones. */
function plotColors(hue: number, saturation: number, targets: Targets): PlotColors {
  const [underlay, ...lines] = inks(hue, saturation, targets);
  return { underlay, lines };
}

/** Draws on the shared random generator: seed it first. */
export function createFieldPalette(): FieldPalette {
  const greens = [
    // Leaf green, olive and shaded bottle green.
    plotColors(140, 0.45, { high: 9.2, mid: 6.2, low: 4.9 }),
    plotColors(128, 0.46, { high: 7.4, mid: 5, low: 4 }),
    plotColors(150, 0.38, { high: 11.5, mid: 7.8, low: 6.1 }),
  ];
  const crops = [
    // Ripe straw, and a browner plot.
    plotColors(93, 0.58, { high: 3, mid: 2.15, low: 1.85 }),
    plotColors(87, 0.56, { high: 3.3, mid: 2.35, low: 2 }),
  ];
  const earths = [
    plotColors(56, 0.32, { high: 4.2, mid: 3, low: 2.5 }),
    plotColors(66, 0.26, { high: 3.8, mid: 2.7, low: 2.3 }),
  ];

  const [dirt] = inks(DIRT_HUE, 0.4, { high: 14.5, mid: 4.5, low: 2 });

  return {
    ground: dirt,
    plots: { green: greens, crop: crops, earth: earths },
  };
}

export interface OverlayPalette {
  /** The strip of each kind of way: a little paler than the ground, a road more so. */
  ways: Record<WayKind, string>;
  /** Wheel tracks on a road: dusty, the one light mark on the dark ways. */
  track: string;
  /** The two tree tones. */
  canopy: string;
  straw: string;
  bush: string;
  /** Laid over the fields at `shadowAlpha`, so the lines beneath still show. */
  shadow: string;
  shadowAlpha: number;
}

/** Draws on the shared random generator, so call it after the fills are made. */
export function createOverlayPalette(): OverlayPalette {
  const [laneway, road, track] = inks(DIRT_HUE, 0.36, { high: 12, mid: 9, low: 3.2 });
  const [canopy, bush] = inks(146, 0.38, { high: 7.4, mid: 5, low: 3 });
  const [, , straw] = inks(88, 0.36, { high: 9, mid: 4.5, low: 1.5 });
  const [shadow] = inks(155, 0.4, { high: 18, mid: 9, low: 5 });

  return {
    ways: { road, laneway },
    track,
    canopy,
    straw,
    bush,
    shadow,
    shadowAlpha: 0.7,
  };
}
