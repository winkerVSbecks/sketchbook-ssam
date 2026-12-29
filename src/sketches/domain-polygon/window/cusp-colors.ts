import { maxChromaAt } from 'cusphanger';
import { toCss } from 'nutelch';
import { lutFor, type CuspPalette } from '../../../colors/cusphanger';
import { colors } from './config';

type PartColor = (typeof colors.parts)[number];

// The chrome takes the ground's hue (or the first hue if the ring skipped it):
// a near-white body, a flat wash title bar, a translucent accent outline and a
// shadow tinted with the ink. The three title-bar buttons become the first
// three hues' accents, so every window carries the palette's swatches.
export function applyCuspChrome(p: CuspPalette): void {
  const k = p.baseIndex === -1 ? 0 : p.baseIndex;
  const { l, c, h } = p.bg.color;
  const withAlpha = (css: string, a: number): string => css.replace(/\)$/, ` / ${a})`);

  colors.window.background = toCss({ mode: 'oklch', l: Math.max(l, 0.99), c: c * 0.35, h });
  colors.window.topbar = [p.tiers.low[k].css, p.tiers.low[k].css];
  colors.window.outline = withAlpha(p.tiers.mid[k].css, 0.45);
  colors.window.buttons = [0, 1, 2].map((i) => p.tiers.mid[i % p.hues.length].css);
  colors.vector.fg = p.tiers.high[k].css;
  colors.vector.connector = p.tiers.mid[k].css;
  colors.shadow = withAlpha(p.tiers.high[k].css, 0.18);
}

// Neon monochrome: one flat colour for every piece, the chrome's own hue at its P3 peak.
export function neonPartOf(p: CuspPalette): PartColor {
  const { fill, edge } = neonAt(p.hues[p.baseIndex === -1 ? 0 : p.baseIndex]);
  return { base: [fill, fill, fill], border: edge, accent: fill };
}

// A hue at the lightness where its P3 chroma peaks, with an edge a step darker
// so a piece keeps its outline.
function neonAt(h: number): { fill: string; edge: string } {
  const lut = lutFor('p3');
  let l = 0.5;
  for (let li = 0.5; li <= 0.97; li += 0.01) {
    if (maxChromaAt(h, li, lut) > maxChromaAt(h, l, lut)) l = li;
  }
  return {
    fill: toCss({ mode: 'oklch', l, c: maxChromaAt(h, l, lut), h }),
    edge: toCss({ mode: 'oklch', l: l - 0.15, c: maxChromaAt(h, l - 0.15, lut), h }),
  };
}
