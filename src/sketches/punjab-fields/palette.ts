/**
 * Field colours, all off `cuspPalette`: one palette per hue, its contrast
 * targets set per plot kind so green comes out deep, crop bright and earth quiet.
 */
import { cuspPalette } from '../../colors/cusphanger';
import type { PlotKind } from './layout';

type Targets = { high: number; mid: number; low: number };

export interface FieldPalette {
  /** Pale dirt: shows in the ways, the bunds and between lines. */
  ground: string;
  /** One entry per plot; a plot's lines mix the colours of its entry. */
  inks: Record<PlotKind, string[][]>;
}

const DIRT_HUE = 75;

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

/** Draws on the shared random generator: seed it first. */
export function createFieldPalette(): FieldPalette {
  const greens = [
    // Sunlit yellow-green, kelly, emerald and shaded bottle green.
    inks(134, 0.85, { high: 3.1, mid: 2.6, low: 2.05 }),
    inks(142, 0.85, { high: 5, mid: 4, low: 3.1 }),
    inks(150, 0.9, { high: 6.6, mid: 5, low: 3.7 }),
    inks(148, 0.9, { high: 10, mid: 8, low: 6.2 }),
  ];
  const crops = [
    // Mustard in flower, and a greener, lemon plot.
    inks(100, 0.95, { high: 1.75, mid: 1.5, low: 1.35 }),
    inks(106, 0.95, { high: 1.7, mid: 1.45, low: 1.3 }),
  ];
  const earths = [
    inks(65, 0.25, { high: 4.2, mid: 3.6, low: 3.1 }),
    inks(80, 0.2, { high: 3.8, mid: 3.3, low: 2.8 }),
  ];

  // Dusty enough to sit back: a pale ground glares between the lines and washes the greens out.
  const [, , dirt] = inks(DIRT_HUE, 0.3, { high: 9, mid: 4.5, low: 1.75 });

  return {
    ground: dirt,
    inks: { green: greens, crop: crops, earth: earths },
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
  const [, track, way] = inks(DIRT_HUE, 0.25, { high: 9, mid: 2.3, low: 1.4 });
  const [canopy, bush] = inks(150, 0.6, { high: 13, mid: 6.5, low: 3 });
  const [, , straw] = inks(60, 0.35, { high: 9, mid: 4.5, low: 1.25 });
  const [shadow] = inks(155, 0.4, { high: 16, mid: 9, low: 5 });

  return { way, track, canopy, straw, bush, shadow, shadowAlpha: 0.55 };
}
