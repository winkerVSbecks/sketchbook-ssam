/**
 * Field colours, all off `cuspPalette`: one palette per hue, its contrast
 * targets set per plot kind so green comes out deep, crop bright and earth quiet.
 */
import { cuspPalette } from '../../colors/cusphanger';
import type { PlotKind } from './layout';

type Targets = { high: number; mid: number; low: number };

export interface FieldPalette {
  /** Bare dirt: shows only in the bunds and along the ways. */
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

const DIRT_HUE = 72;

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
    // Sunlit yellow-green, kelly, emerald and shaded bottle green.
    plotColors(134, 0.85, { high: 5, mid: 2.6, low: 2 }),
    plotColors(142, 0.85, { high: 8, mid: 4, low: 3 }),
    plotColors(150, 0.9, { high: 9, mid: 4.3, low: 3.2 }),
    plotColors(148, 0.9, { high: 13.5, mid: 6.8, low: 5.2 }),
  ];
  const crops = [
    // Mustard in flower, and a greener, lemon plot.
    plotColors(96, 0.95, { high: 2.4, mid: 1.6, low: 1.4 }),
    plotColors(103, 0.95, { high: 2.2, mid: 1.45, low: 1.3 }),
  ];
  const earths = [
    plotColors(58, 0.4, { high: 3.4, mid: 2.4, low: 2 }),
    plotColors(66, 0.35, { high: 3, mid: 2.1, low: 1.8 }),
  ];

  const [, , dirt] = inks(DIRT_HUE, 0.5, { high: 9, mid: 4.5, low: 2.05 });

  return {
    ground: dirt,
    plots: { green: greens, crop: crops, earth: earths },
  };
}

export interface OverlayPalette {
  /** The strip of a road or laneway: paler than the ground. */
  way: string;
  /** Wheel tracks on a road. */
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
  const [, track, way] = inks(DIRT_HUE, 0.45, { high: 9, mid: 2.8, low: 1.65 });
  const [canopy, bush] = inks(150, 0.6, { high: 13, mid: 6.5, low: 3 });
  const [, , straw] = inks(60, 0.35, { high: 9, mid: 4.5, low: 1.25 });
  const [shadow] = inks(155, 0.4, { high: 16, mid: 9, low: 5 });

  return { way, track, canopy, straw, bush, shadow, shadowAlpha: 0.55 };
}
