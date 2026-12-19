import { ssam } from 'ssam';
import PolyBool from 'polybooljs';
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
import { applyShadow, drawWindow, drawPart, drawVectorNetwork, drawTopBar } from './ui';
import { config, colors } from './config';
import type { Domain, RelativePolygon } from '../types';
import { logColors } from '../../../colors';
import { cuspPalette, type CuspPalette } from '../../../colors/cusphanger';
import { toCss } from 'nutelch';
import { devtools } from '../../../colors/found';

const cycles = 12;

// Fork of sketch-distort coloured by cusphanger instead of radix. The window
// chrome keeps its light-mode greys, so the ground is always light: the tinted
// paper becomes the desktop, the white windows sit on it, and each part takes
// one hue's contrast tiers.
const params = new URLSearchParams(window.location.search);

const cusp = {
  /** 'cusp' builds a cusphanger palette; 'devtools' uses the DevTools box-model overlay colours. `?palette=` overrides. */
  palette: (params.get('palette') ?? 'cusp') as 'cusp' | 'devtools',
  /** Foreground hues on the ring; parts cycle through them. */
  count: 4,
  /** Which tier fills a part: 'mid' (≈4.5:1, vivid) or 'low' (≈1.6:1, wash). `?fill=` overrides. */
  fill: (params.get('fill') ?? 'low') as 'mid' | 'low',
  /** 'cusp' colours the window chrome from the palette too; 'plain' keeps the radix greys. `?chrome=` overrides. */
  chrome: (params.get('chrome') ?? 'cusp') as 'cusp' | 'plain',
  /**
   * A vector-editor selection of the whole polygon, drawn over the windows:
   * 'box' is the bounding box, handles and W × H label; 'outline' adds the
   * path's hairline across the gutters; 'none' leaves it off. `?select=` overrides.
   */
  select: (params.get('select') ?? 'none') as 'none' | 'box' | 'outline',
  /**
   * Chance that a window the polygon reaches subtracts it instead of
   * intersecting: the window body fills with the part's colour and the shape
   * becomes a hole. At least one such window always subtracts. `?subtract=` overrides.
   */
  subtract: Number(params.get('subtract') ?? 0.5),
};

type BooleanOp = 'intersect' | 'subtract';
type PartColor = (typeof colors.parts)[number];

const selection = {
  handle: 6,
  label: { font: '500 11px ui-monospace, Menlo, monospace', height: 18, padX: 6, gap: 8 },
};

// To do:
// - Combine thin areas into a single cell
// - If all islands, then convert one to a window

const distort = () => {
  const xs = [0];
  for (let i = 1; i < config.res[0]; i++) {
    const next = Math.min(
      xs[i - 1] + Random.range(0.2, 1.8),
      config.res[0] - 1
    );
    xs.push(next);
  }
  xs.push(config.res[0]);

  const ys = [0];
  for (let i = 1; i < config.res[1]; i++) {
    const next = Math.min(
      ys[i - 1] + Random.range(0.2, 1.8),
      config.res[1] - 1
    );
    ys.push(next);
  }
  ys.push(config.res[0]);

  return [xs, ys];
};

const baseGrid = [
  Array.from({ length: config.res[0] + 1 }, (_, idx) => idx),
  Array.from({ length: config.res[0] + 1 }, (_, idx) => idx),
];
const grids = Array.from({ length: cycles - 1 }, () => distort());
grids.unshift(baseGrid);
grids.push(baseGrid);

export const sketch = ({ wrap, context, width, height }: SketchProps) => {
  const grid = {
    w: width * 0.75,
    h: height * 0.75,
    x: width * 0.125,
    y: height * 0.125,
  };

  const { domains, relativePolygon } = generateDomainSystem(
    config.res,
    config.gap,
    width,
    height,
    {
      inset: [
        config.window.toolbar + config.inset,
        config.inset,
        config.inset,
        config.inset,
      ],
      doCombineSmallRegions: true,
      doCombineNarrowRegions: true,
      doReduceNarrowRegions: true,
    },
    grid
  );

  const windows = domains.filter((d) => !isIsland(d));

  // Drawn after the layout so a `?seed=` gives the same windows as sketch-distort.
  if (cusp.palette === 'devtools') {
    applyDevtoolsColors();
    logColors(devtools);
  } else {
    const palette = cuspPalette({ ground: 'light', count: cusp.count });
    applyCuspColors(palette);
    logColors(palette.colors);
  }
  const ops = pickBooleanOps(domains, relativePolygon);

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
      drawWindow(context, x, y, width, height, d.debug);
    });

    // render solid parts with button style aesthetic; a subtracting window
    // draws its body minus the polygon instead
    solidParts.forEach((part, idx) => {
      const color = colors.parts[idx % colors.parts.length];
      if (ops.get(part.domain.id) === 'subtract') {
        const field = PolyBool.difference(
          { regions: [part.domain.rectWithInset], inverted: false },
          { regions: [polygon], inverted: false }
        );
        drawField(context, field.regions as Point[][], color);
      } else {
        drawPart(context, part.area, color);
      }
    });

    // render islands with vector network aesthetic
    islands.forEach((part) => {
      drawVectorNetwork(context, part /* { ...part, area: scaledArea } */);
    });

    if (cusp.select !== 'none') {
      drawSelection(context, polygon, cusp.select === 'outline');
    }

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

// Parts take the box-model colours translucent, as DevTools paints them over a
// page (content, padding, border, margin), with a solid edge. The chrome stays
// plain: the three buttons become margin, border and padding (a softened
// red–amber–green) and the vector handles take the content blue.
function applyDevtoolsColors(): void {
  const alpha = [0.66, 0.55, 0.66, 0.66];
  colors.parts = devtools.map((hex, i) => {
    const fill = hexWithAlpha(hex, alpha[i]);
    return { base: [fill, fill, fill], border: hex, accent: hex };
  });
  colors.window.buttons = [devtools[3], devtools[2], devtools[1]];
  colors.vector.fg = devtools[0];
}

function hexWithAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// The editor's selection of the whole polygon: it ignores the windows, so it
// spans the gutters the windows cut the shape along. Hairlines sit on the
// half-pixel so they stay one pixel wide.
function drawSelection(
  context: CanvasRenderingContext2D,
  polygon: Point[],
  outline: boolean,
): void {
  const ink = colors.vector.fg;
  const paper = colors.window.background;
  const xs = polygon.map((p) => p[0]);
  const ys = polygon.map((p) => p[1]);
  const x0 = Math.round(Math.min(...xs)) + 0.5;
  const y0 = Math.round(Math.min(...ys)) + 0.5;
  const x1 = Math.round(Math.max(...xs)) + 0.5;
  const y1 = Math.round(Math.max(...ys)) + 0.5;

  context.save();
  context.lineWidth = 1;
  context.strokeStyle = ink;

  if (outline) {
    drawPath(context, polygon, true);
    context.stroke();
  }

  context.strokeRect(x0, y0, x1 - x0, y1 - y0);

  const xm = (x0 + x1) / 2;
  const ym = (y0 + y1) / 2;
  const h = selection.handle;
  context.fillStyle = paper;
  [
    [x0, y0], [xm, y0], [x1, y0],
    [x0, ym], [x1, ym],
    [x0, y1], [xm, y1], [x1, y1],
  ].forEach(([x, y]) => {
    context.fillRect(x - h / 2, y - h / 2, h, h);
    context.strokeRect(x - h / 2, y - h / 2, h, h);
  });

  const { font, height, padX, gap } = selection.label;
  const text = `${Math.round(x1 - x0)} × ${Math.round(y1 - y0)}`;
  context.font = font;
  const w = context.measureText(text).width + padX * 2;
  const ly = y1 + h / 2 + gap;
  context.fillStyle = ink;
  context.beginPath();
  context.roundRect(xm - w / 2, ly, w, height, 3);
  context.fill();
  context.fillStyle = paper;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, xm, ly + height / 2 + 0.5);
  context.restore();
}

// Which windows the polygon reaches is fixed for the whole loop (its points
// ride the grid), so resolve it once on the undistorted grid and give each of
// those windows an operation. If the draw left every one intersecting, one
// is flipped so the loop always shows both.
function pickBooleanOps(
  domains: Domain[],
  relativePolygon: RelativePolygon
): Map<number, BooleanOp> {
  const polygon = relativePolygonToPolygon(relativePolygon, baseGrid, baseGrid, 0);
  const atBase = domains.map((d) => {
    const { rect, rectWithInset } = d.scale(baseGrid, baseGrid, 0);
    return { ...d, rect, rectWithInset };
  });
  const reached = polygonToParts(atBase, polygon)
    .filter((part) => part.area.length > 2 && !part.island)
    .map((part) => part.domain.id);

  const ops = new Map<number, BooleanOp>(
    reached.map((id) => [id, Random.chance(cusp.subtract) ? 'subtract' : 'intersect'])
  );
  if (reached.length > 0 && ![...ops.values()].includes('subtract')) {
    ops.set(Random.pick(reached), 'subtract');
  }
  return ops;
}

// A window body with the polygon cut out: every ring of the boolean result in
// one path, filled even-odd so holes stay open, stroked like drawPart.
function drawField(
  context: CanvasRenderingContext2D,
  regions: Point[][],
  color: PartColor
): void {
  applyShadow(context, () => {
    context.beginPath();
    regions.forEach((ring) => {
      ring.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
      context.closePath();
    });
    context.strokeStyle = color.border;
    context.lineWidth = 6;
    context.stroke();
    context.strokeStyle = color.accent;
    context.lineWidth = 3;
    context.stroke();
    context.fillStyle = color.base[0];
    context.fill('evenodd');
  });
}
