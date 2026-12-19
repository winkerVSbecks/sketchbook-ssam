import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import { drawPath } from '@daeinc/draw';
import {
  generateDomainSystem,
  isIsland,
  polygonToParts,
  relativePolygonToPolygon,
} from '../domain-polygon-system';
import { drawWindow, drawPart, drawVectorNetwork, drawTopBar } from './ui';
import { config, colors } from './config';
import type { Domain } from '../types';
import { logColors } from '../../../colors';
import { cuspPalette, lutFor, type CuspPalette } from '../../../colors/cusphanger';
import { maxChromaAt } from 'cusphanger';
import { toCss } from 'nutelch';

const cycles = 12;

// Fork of sketch-distort coloured by cusphanger instead of radix, pieces and
// window chrome alike. The ground is always light: the tinted paper becomes
// the desktop, the near-white windows sit on it, and each piece takes one
// hue's contrast tiers.
const params = new URLSearchParams(window.location.search);

const cusp = {
  /** Foreground hues on the ring; parts cycle through them. */
  count: 4,
  /** Which tier fills a part: 'mid' (≈4.5:1, vivid) or 'low' (≈1.6:1, wash). `?fill=` overrides. */
  fill: (params.get('fill') ?? 'low') as 'mid' | 'low',
  /** 'cusp' colours the window chrome from the palette too; 'plain' keeps the radix greys. `?chrome=` overrides. */
  chrome: (params.get('chrome') ?? 'cusp') as 'cusp' | 'plain',
  /**
   * Neon: hues at their P3 cusp (the most chroma the gamut allows). 'all'
   * fills every piece in one neon, 'mixed' gives each piece its own neon hue,
   * 'piece' fills only the smallest piece, 'outline' draws the off-window
   * wireframes, 'titlebar' paints the smallest piece's window bar; 'none'
   * leaves it out. `?neon=` overrides.
   */
  /**
   * How neon hues relate to the ground's hue: 'classic' picks from the fixed
   * neon hues, farthest first; 'complement' is the exact complement (h + 180)
   * then the ground's own hue; 'split' is h + 150 and h + 210; 'mono' is the
   * window chrome's own hue at its P3 peak, then a deeper shade of it.
   * `?neonHue=` overrides.
   */
  neonHue: (params.get('neonHue') ?? 'classic') as 'classic' | 'complement' | 'split' | 'mono',
  /** Most neon hues in one piece; with 'mixed', pieces alternate between them. */
  neonColors: 2,
  neon: (params.get('neon') ?? 'mixed') as 'none' | 'all' | 'mixed' | 'piece' | 'outline' | 'titlebar',
};

/** Classic neon hues (pink, orange, yellow, green, cyan); the one farthest from the ground's hue is used. */
const neonHues = [350, 50, 105, 145, 200];

/**
 * Keeps the windows sparse. Grids come from this list (the shared config's
 * 5×5 packs too many windows), and a layout with more than `maxWindows`
 * windows, or whose polygon reaches none of them, is redrawn up to `attempts`
 * times. 3×3 only ever merges down to two windows; 4×4 is what yields three.
 */
const density = {
  res: [
    [4, 4],
    [3, 3],
    [2, 2],
  ] as [number, number][],
  maxWindows: 3,
  attempts: 40,
  /**
   * Smallest a window may get, in px, at any moment of the loop — enough for
   * the title-bar buttons and an inset body, so nothing spills out of it.
   */
  minWindow: 96,
};
const res: [number, number] = Random.pick(density.res);

// To do:
// - Combine thin areas into a single cell

const baseGrid = [
  Array.from({ length: res[0] + 1 }, (_, idx) => idx),
  Array.from({ length: res[1] + 1 }, (_, idx) => idx),
];

export const sketch = ({ wrap, context, width, height }: SketchProps) => {
  const grid = {
    w: width * 0.75,
    h: height * 0.75,
    x: width * 0.125,
    y: height * 0.125,
  };

  const { domains, relativePolygon } = generateReachingLayout(width, height, grid);

  const windows = domains.filter((d) => !isIsland(d));

  // The loop's keyframes: the base grid at both ends, distorted grids between.
  // Every keyframe keeps each window at least `density.minWindow` wide and
  // tall, and a window's size is linear in t between keyframes, so it holds
  // for every frame.
  const grids = [
    baseGrid,
    ...Array.from({ length: cycles - 1 }, () => distortWithin(windows)),
    baseGrid,
  ];

  const palette = cuspPalette({ ground: 'light', count: cusp.count });
  applyCuspColors(palette);
  const neons = neonsFor(palette.bg.color.h, palette.hues[palette.baseIndex === -1 ? 0 : palette.baseIndex]);
  const neon = neons[0];
  const neonParts = neons.map<PartColor>((n) => ({
    base: [n.fill, n.fill, n.fill],
    border: n.edge,
    accent: n.fill,
  }));
  const neonDomain = smallestPieceDomain(domains, relativePolygon);
  logColors([...palette.colors, ...neons.map((n) => n.fill)]);

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = colors.background;
    context.fillRect(0, 0, width, height);

    const gridIndex = Math.floor(playhead * cycles);

    const currentGrid = grids[gridIndex];
    const nextGrid = grids[gridIndex + 1];

    const t = eases.cubicInOut((playhead * cycles) % 1);

    const polygon = relativePolygonToPolygon(
      relativePolygon,
      currentGrid,
      nextGrid,
      t
    );
    const scaledDomains = domains.map((d) => {
      const { rect, rectWithInset } = d.scale(currentGrid, nextGrid, t);
      return { ...d, rect, rectWithInset };
    });
    const polygonParts = polygonToParts(scaledDomains, polygon);

    const solidParts = polygonParts.filter(
      (part) => part.area.length > 2 && !part.island
    );
    const islands = polygonParts.filter(
      (part) => part.area.length > 2 && part.island
    );

    context.lineJoin = 'round';

    if (solidParts.length === 0) {
      drawTopBar(context, grid.x, grid.y - config.window.toolbar, grid.w);
    }

    // Render macos style windows with top bar,
    // three circular buttons and shadow
    windows.forEach((d) => {
      const { x, y, width, height } = d.scale(currentGrid, nextGrid, t);
      const topbar = colors.window.topbar;
      if (cusp.neon === 'titlebar' && d.id === neonDomain) colors.window.topbar = [neon.fill, neon.fill];
      drawWindow(context, x, y, width, height, d.debug);
      colors.window.topbar = topbar;
    });

    // render solid parts with button style aesthetic
    solidParts.forEach((part, idx) => {
      drawPart(context, part.area, pieceColor(part.domain.id, idx));
    });

    // render islands with vector network aesthetic
    function pieceColor(id: number, idx: number): PartColor {
      if (cusp.neon === 'all') return neonParts[0];
      if (cusp.neon === 'mixed') return neonParts[idx % Math.min(cusp.neonColors, neonParts.length)];
      if (cusp.neon === 'piece' && id === neonDomain) return neonParts[0];
      return colors.parts[idx % colors.parts.length];
    }

    const connector = colors.vector.connector;
    if (cusp.neon === 'outline') colors.vector.connector = neon.fill;
    islands.forEach((part) => {
      drawVectorNetwork(context, part, cusp.neon === 'outline' ? neon.fill : colors.vector.fg);
    });
    colors.vector.connector = connector;

    if (config.debug) {
      context.fillStyle = 'red';
      drawPath(context, polygon, true);
      context.fill();

      context.fillStyle = 'red';
      polygon.forEach((point) => {
        context.beginPath();
        context.arc(point[0], point[1], 3, 0, Math.PI * 2);
        context.fill();
      });
    }
  };
};

export const settings: SketchSettings = {
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: cycles * 2000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);

// Rewrites the shared `colors` roles in place (ui.ts reads them at draw time).
// Parts are flat: the fill tier throughout, the 6px border one tier darker,
// the inner highlight stroke the wash.
function applyCuspColors(p: CuspPalette): void {
  colors.background = p.bg.css;
  colors.parts = p.hues.map((_, i) => {
    const fill = p.tiers[cusp.fill][i].css;
    const border = p.tiers[cusp.fill === 'low' ? 'mid' : 'high'][i].css;
    return {
      base: [fill, fill, fill],
      border,
      accent: p.tiers.low[i].css,
    };
  });
  colors.vector.fg = p.tiers.high[p.baseIndex === -1 ? 0 : p.baseIndex].css;
  if (cusp.chrome === 'cusp') applyCuspChrome(p);
}

// The chrome takes the ground's hue (or the first hue if the ring skipped it):
// a near-white body, a flat wash title bar, a translucent accent outline and a
// shadow tinted with the ink. The three title-bar buttons become the first
// three hues' accents, so every window carries the palette's swatches.
function applyCuspChrome(p: CuspPalette): void {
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

// Draw layouts until one is sparse enough and has a window the polygon
// actually reaches; the last draw stands if none does within `density.attempts`.
function generateReachingLayout(
  width: number,
  height: number,
  grid: { x: number; y: number; w: number; h: number }
): ReturnType<typeof generateDomainSystem> {
  let system = generateLayout(width, height, grid);
  for (let i = 1; i < density.attempts && !acceptable(system); i++) {
    system = generateLayout(width, height, grid);
  }
  return system;
}

function generateLayout(
  width: number,
  height: number,
  grid: { x: number; y: number; w: number; h: number }
): ReturnType<typeof generateDomainSystem> {
  return generateDomainSystem(
    res,
    config.gap,
    width,
    height,
    {
      inset: [config.window.toolbar + config.inset, config.inset, config.inset, config.inset],
      doCombineSmallRegions: true,
      doCombineNarrowRegions: true,
      doReduceNarrowRegions: true,
    },
    grid
  );
}

function acceptable({ domains, relativePolygon }: ReturnType<typeof generateDomainSystem>): boolean {
  const windows = domains.filter((d) => !isIsland(d));
  if (windows.length > density.maxWindows || !fits(windows, baseGrid)) return false;
  const polygon = relativePolygonToPolygon(relativePolygon, baseGrid, baseGrid, 0);
  const atBase = domains.map((d) => {
    const { rect, rectWithInset } = d.scale(baseGrid, baseGrid, 0);
    return { ...d, rect, rectWithInset };
  });
  return polygonToParts(atBase, polygon).some((part) => part.area.length > 2 && !part.island);
}

// A distorted grid: each column and row gets a random weight, normalised so the
// lines still span 0…res. If a window would come out smaller than
// `density.minWindow`, the weights are pulled toward even, a quarter at a
// time; fully even is the base grid, which every accepted layout fits.
function distortWithin(windows: Domain[]): number[][] {
  const wx = Array.from({ length: res[0] }, () => Random.range(0.2, 1.8));
  const wy = Array.from({ length: res[1] }, () => Random.range(0.2, 1.8));
  for (const k of [0, 0.25, 0.5, 0.75]) {
    const g = [gridLines(wx, k), gridLines(wy, k)];
    if (fits(windows, g)) return g;
  }
  return baseGrid;
}

function gridLines(weights: number[], evenness: number): number[] {
  const mixed = weights.map((w) => w + (1 - w) * evenness);
  const total = mixed.reduce((a, b) => a + b, 0);
  const lines = [0];
  mixed.forEach((w) => lines.push(lines[lines.length - 1] + (w / total) * weights.length));
  return lines;
}

function fits(windows: Domain[], g: number[][]): boolean {
  return windows.every((d) => {
    const { width, height } = d.scale(g, g, 0);
    return width >= density.minWindow && height >= density.minWindow;
  });
}

type PartColor = (typeof colors.parts)[number];

// The neons: by default the fixed neon hues ordered from farthest to nearest
// the ground's hue round the wheel, dropping any within 60° of it; or exact
// complements of the ground (see `cusp.neonHue`). Each sits at the lightness
// where its P3 chroma peaks. The edge is the same hue a step darker so a piece keeps
// its outline.
function neonsFor(groundHue: number, chromeHue: number): { fill: string; edge: string }[] {
  const gap = (h: number): number => Math.abs((((h - groundHue) % 360) + 540) % 360 - 180);
  const lut = lutFor('p3');
  if (cusp.neonHue === 'mono') {
    const peak = neonAt(chromeHue, lut);
    const deep = Math.max(0.3, peak.l - 0.22);
    return [
      peak,
      {
        fill: toCss({ mode: 'oklch', l: deep, c: maxChromaAt(chromeHue, deep, lut), h: chromeHue }),
        edge: toCss({ mode: 'oklch', l: deep - 0.12, c: maxChromaAt(chromeHue, deep - 0.12, lut), h: chromeHue }),
      },
    ];
  }
  const wrap = (h: number): number => ((h % 360) + 360) % 360;
  const hues =
    cusp.neonHue === 'complement'
      ? [wrap(groundHue + 180), wrap(groundHue)]
      : cusp.neonHue === 'split'
        ? [wrap(groundHue + 150), wrap(groundHue + 210)]
        : [...neonHues].sort((a, b) => gap(b) - gap(a)).filter((h, i) => i === 0 || gap(h) >= 60);
  return hues.map((h) => {
      let l = 0.5;
      for (let li = 0.5; li <= 0.97; li += 0.01) {
        if (maxChromaAt(h, li, lut) > maxChromaAt(h, l, lut)) l = li;
      }
      return {
        fill: toCss({ mode: 'oklch', l, c: maxChromaAt(h, l, lut), h }),
        edge: toCss({ mode: 'oklch', l: l - 0.15, c: maxChromaAt(h, l - 0.15, lut), h }),
      };
    });
}

// The window holding the smallest piece on the undistorted grid; which window
// holds which piece never changes over the loop, so neither does this.
function smallestPieceDomain(
  domains: Domain[],
  relativePolygon: ReturnType<typeof generateDomainSystem>['relativePolygon']
): number {
  const polygon = relativePolygonToPolygon(relativePolygon, baseGrid, baseGrid, 0);
  const atBase = domains.map((d) => {
    const { rect, rectWithInset } = d.scale(baseGrid, baseGrid, 0);
    return { ...d, rect, rectWithInset };
  });
  const area = (ring: Point[]): number =>
    Math.abs(ring.reduce((sum, [x0, y0], i) => {
      const [x1, y1] = ring[(i + 1) % ring.length];
      return sum + x0 * y1 - x1 * y0;
    }, 0)) / 2;
  const pieces = polygonToParts(atBase, polygon).filter((p) => p.area.length > 2 && !p.island);
  return pieces.reduce((min, p) => (area(p.area) < area(min.area) ? p : min), pieces[0])?.domain.id ?? -1;
}

// A hue at the lightness where its P3 chroma peaks, with an edge a step darker.
function neonAt(h: number, lut: ReturnType<typeof lutFor>): { fill: string; edge: string; l: number } {
  let l = 0.5;
  for (let li = 0.5; li <= 0.97; li += 0.01) {
    if (maxChromaAt(h, li, lut) > maxChromaAt(h, l, lut)) l = li;
  }
  return {
    fill: toCss({ mode: 'oklch', l, c: maxChromaAt(h, l, lut), h }),
    edge: toCss({ mode: 'oklch', l: l - 0.15, c: maxChromaAt(h, l - 0.15, lut), h }),
    l,
  };
}
