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
    plotColors(135, 0.58, { high: 6.2, mid: 3.7, low: 3 }),
    plotColors(140, 0.58, { high: 8, mid: 4.6, low: 3.6 }),
    plotColors(145, 0.5, { high: 9, mid: 5, low: 3.9 }),
    plotColors(146, 0.52, { high: 13, mid: 7.4, low: 5.8 }),
  ];
  const crops = [
    // Mustard in flower, and a paler, slightly greener plot.
    plotColors(92, 0.69, { high: 2.6, mid: 1.8, low: 1.58 }),
    plotColors(96, 0.69, { high: 2.4, mid: 1.68, low: 1.48 }),
  ];
  const earths = [
    plotColors(64, 0.34, { high: 3.4, mid: 2.4, low: 2 }),
    plotColors(72, 0.28, { high: 3, mid: 2.1, low: 1.8 }),
  ];

  const [, , dirt] = inks(DIRT_HUE, 0.4, { high: 9, mid: 4.5, low: 2.05 });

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
  const [, track, way] = inks(DIRT_HUE, 0.36, { high: 9, mid: 2.8, low: 1.65 });
  const [canopy, bush] = inks(150, 0.6, { high: 13, mid: 6.5, low: 3 });
  const [, , straw] = inks(60, 0.35, { high: 9, mid: 4.5, low: 1.25 });
  const [shadow] = inks(155, 0.4, { high: 16, mid: 9, low: 5 });

  return { way, track, canopy, straw, bush, shadow, shadowAlpha: 0.55 };
}
