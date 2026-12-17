/**
 * Field colours, all off `cuspPalette`: one palette per hue, its contrast
 * targets set per plot kind so green comes out dark, crop light and earth pale.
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
    inks(140, 0.5, { high: 9, mid: 7, low: 5 }),
    inks(130, 0.5, { high: 7, mid: 5.5, low: 4.2 }),
    inks(150, 0.4, { high: 11, mid: 8.5, low: 6.5 }),
  ];
  const crops = [
    inks(95, 0.8, { high: 2.5, mid: 2.1, low: 1.75 }),
    inks(88, 0.75, { high: 2.8, mid: 2.3, low: 1.95 }),
  ];
  const earths = [
    inks(55, 0.4, { high: 3.6, mid: 3.1, low: 2.6 }),
    inks(65, 0.3, { high: 3.2, mid: 2.8, low: 2.4 }),
  ];

  // The palette's own ground is paper; a faint wash against it is dry dirt.
  const [, , dirt] = inks(DIRT_HUE, 0.3, { high: 9, mid: 4.5, low: 1.2 });

  return {
    ground: dirt,
    inks: { green: greens, crop: crops, earth: earths },
  };
}
