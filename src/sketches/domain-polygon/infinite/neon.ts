import Random from 'canvas-sketch-util/random';
import { toCss } from 'nutelch';
import { cuspPalette } from '../../../colors/cusphanger';
import { colors } from '../window/config';
import { applyCuspChrome, neonPartOf } from '../window/cusp-colors';

/** What the ghosts are painted with, and the light that sweeps over them. */
export interface Ghost {
  tint: string;
  light: string;
}

/**
 * The neon monochrome of `window/sketch-distort-cusp`: tinted paper, windows in the same hue, and
 * every piece in that hue's most vivid P3 colour. Writes the shared `colors`, which the drawing
 * reads as it goes, and returns what the ghosts need. The seed decides the hue.
 */
export function useNeon(seed: number): Ghost {
  Random.setSeed(`${seed}/colours`);
  const palette = cuspPalette({ ground: 'light', count: 4 });
  colors.background = palette.bg.css;
  colors.parts = [neonPartOf(palette)];
  applyCuspChrome(palette);
  // Between the paper and the title bars, so that a ghost is quieter than what it turns into.
  const { l, c } = palette.bg.color;
  const { h } = palette.tiers.low[Math.max(0, palette.baseIndex)].color;
  return {
    tint: toCss({ mode: 'oklch', l: l - 0.055, c: c * 1.6 + 0.008, h }),
    light: toCss({ mode: 'oklch', l: l - 0.015, c: c + 0.004, h }),
  };
}
