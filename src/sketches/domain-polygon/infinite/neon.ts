import Random from 'canvas-sketch-util/random';
import { formatCss, interpolate } from 'culori';
import { toCss } from 'nutelch';
import { cuspPalette } from '../../../colors/cusphanger';
import { colors } from '../window/config';
import { applyCuspChrome, neonPartOf } from '../window/cusp-colors';
import type { Pages } from './pages';
import { smooth } from './vector-loading';

/** The colours of one page. */
export interface Neon {
  paper: string;
  /** What its ghosts are painted with, and the light that sweeps over them. */
  ghost: { tint: string; light: string };
  /** Puts them in the shared `colors`, which the drawing reads as it goes. */
  wear: () => void;
}

/**
 * The neon monochrome of `window/sketch-distort-cusp`, in another hue for every page: tinted paper,
 * windows in the same hue, and every piece in that hue's most vivid P3 colour. The seed decides the
 * first hue, and each page is `step` of the way round the wheel from the one before.
 */
export function createNeons(seed: number, step: number): (page: number) => Neon {
  Random.setSeed(`${seed}/colours`);
  const start = Random.range(0, 360);
  const neons: Neon[] = [];

  function mix(page: number): Neon {
    Random.setSeed(`${seed}/colours/${page}`);
    const hue = (start + page * step * 360) % 360;
    // Unshuffled, so that the hue asked for is always the one the windows and pieces take.
    const palette = cuspPalette({ hue, ground: 'light', count: 4, shuffle: false });
    const part = neonPartOf(palette);
    const { l, c, h } = palette.bg.color;
    return {
      paper: palette.bg.css,
      // Between the paper and the title bars, so that a ghost is quieter than what it turns into.
      ghost: {
        tint: toCss({ mode: 'oklch', l: l - 0.055, c: c * 1.6 + 0.008, h }),
        light: toCss({ mode: 'oklch', l: l - 0.015, c: c + 0.004, h }),
      },
      wear() {
        colors.background = palette.bg.css;
        colors.parts = [part];
        applyCuspChrome(palette);
      },
    };
  }

  return (page) => (neons[page] ??= mix(page));
}

/**
 * The paper of the page in the middle of the picture. As the next takes its place it runs into that
 * one's, by way of a paler tint rather than round the wheel.
 */
export function paperAt(
  pages: Pages,
  neonOf: (page: number) => Neon,
  scroll: number,
  height: number,
): string {
  const middle = Math.max(0, (scroll + height / 2) / pages.height - 0.5);
  const near = Math.floor(middle);
  const over = smooth((middle - near - 0.15) / 0.7);
  const [from, to] = [near, near + 1].map((index) => neonOf(pages.own(index)).paper);
  if (over <= 0 || over >= 1) return over <= 0 ? from : to;
  return formatCss(interpolate([from, to], 'oklab')(over));
}
