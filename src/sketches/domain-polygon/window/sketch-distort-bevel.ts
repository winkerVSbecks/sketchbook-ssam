import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import { drawPath } from '@daeinc/draw';
import { toCss } from 'nutelch';
import {
  generateDomainSystem,
  isIsland,
  polygonToParts,
  relativePolygonToPolygon,
} from '../domain-polygon-system';
import { drawVectorNetwork } from './ui';
import { config, colors } from './config';
import { logColors } from '../../../colors';
import { cuspPalette, type CuspPalette } from '../../../colors/cusphanger';

// Fork of sketch-distort-cusp in the bevelled vocabulary of mid-90s window
// chrome: square windows with raised two-line bevels, a title bar from one
// period (a Windows-style gradient or Platinum stripes, picked by the seed),
// no drop shadows. The polygon's pieces are sunken panes, and their bevels
// follow the polygon's own edges — a bevel on a diagonal, which the chrome
// it borrows from only ever drew on rectangles.

const cycles = 12;

const params = new URLSearchParams(window.location.search);

const bevel = {
  /** Width of each of the bevel's two lines. */
  unit: 2,
  /** Foreground hues on the cusp ring; panes cycle through them. */
  count: 4,
  /** Which tier fills a pane: 'low' (≈1.6:1 wash) or 'mid' (≈4.5:1). `?fill=` overrides. */
  fill: (params.get('fill') ?? 'low') as 'low' | 'mid',
  /** Title bar period; the seed picks when `?titlebar=` is absent. */
  titlebar: params.get('titlebar') as TitleBar | null,
  button: 14,
};

type TitleBar = 'gradient' | 'platinum';

/** The four greys of a two-line bevel plus the window face, all leaning to one hue. */
interface Chrome {
  face: string;
  light: string;
  hilite: string;
  shade: string;
  dark: string;
  bar: [string, string];
  stripe: string;
}

interface PaneColor {
  fill: string;
}

const distort = () => {
  const xs = [0];
  for (let i = 1; i < config.res[0]; i++) {
    const next = Math.min(xs[i - 1] + Random.range(0.2, 1.8), config.res[0] - 1);
    xs.push(next);
  }
  xs.push(config.res[0]);

  const ys = [0];
  for (let i = 1; i < config.res[1]; i++) {
    const next = Math.min(ys[i - 1] + Random.range(0.2, 1.8), config.res[1] - 1);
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
      inset: [config.window.toolbar + config.inset, config.inset, config.inset, config.inset],
      doCombineSmallRegions: true,
      doCombineNarrowRegions: true,
      doReduceNarrowRegions: true,
    },
    grid
  );

  const windows = domains.filter((d) => !isIsland(d));

  // Drawn after the layout so a `?seed=` gives the same windows as sketch-distort.
  const palette = cuspPalette({ ground: 'light', count: bevel.count });
  const chrome = chromeFrom(palette);
  const panes = palette.hues.map<PaneColor>((_, i) => ({
    fill: palette.tiers[bevel.fill][i].css,
  }));
  const titlebar: TitleBar = bevel.titlebar ?? Random.pick(['gradient', 'platinum']);
  colors.vector.fg = palette.tiers.high[palette.baseIndex === -1 ? 0 : palette.baseIndex].css;
  colors.vector.connector = chrome.shade;
  colors.window.background = palette.bg.css;
  logColors(palette.colors);

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    const gridIndex = Math.floor(playhead * cycles);
    const currentGrid = grids[gridIndex];
    const nextGrid = grids[gridIndex + 1];
    const t = eases.cubicInOut((playhead * cycles) % 1);

    const polygon = relativePolygonToPolygon(relativePolygon, currentGrid, nextGrid, t);
    const scaledDomains = domains.map((d) => {
      const { rect, rectWithInset } = d.scale(currentGrid, nextGrid, t);
      return { ...d, rect, rectWithInset };
    });
    const polygonParts = polygonToParts(scaledDomains, polygon);

    const solidParts = polygonParts.filter((part) => part.area.length > 2 && !part.island);
    const islands = polygonParts.filter((part) => part.area.length > 2 && part.island);

    windows.forEach((d) => {
      const { x, y, width, height } = d.scale(currentGrid, nextGrid, t);
      drawBevelWindow(context, x, y, width, height, chrome, titlebar);
    });

    solidParts.forEach((part, idx) => {
      drawSunkenPane(context, part.area, panes[idx % panes.length].fill, chrome);
    });

    context.lineJoin = 'round';
    islands.forEach((part) => {
      drawVectorNetwork(context, part, colors.vector.fg, palette.bg.css);
    });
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

// Period greys (face ≈ #c0c0c0, shade ≈ #808080) nudged a little toward the
// ground's hue so the chrome belongs to the palette without turning colourful.
// The gradient title bar runs the base hue's ink into its accent.
function chromeFrom(p: CuspPalette): Chrome {
  const { h } = p.bg.color;
  const grey = (l: number): string => toCss({ mode: 'oklch', l, c: 0.012, h });
  const k = p.baseIndex === -1 ? 0 : p.baseIndex;
  return {
    face: grey(0.82),
    light: grey(0.995),
    hilite: grey(0.9),
    shade: grey(0.6),
    dark: grey(0.18),
    bar: [p.tiers.high[k].css, p.tiers.mid[k].css],
    stripe: grey(0.62),
  };
}

// Signed area in screen space (y down): positive for clockwise rings.
function signedArea(ring: Point[]): number {
  return (
    ring.reduce((sum, [x0, y0], i) => {
      const [x1, y1] = ring[(i + 1) % ring.length];
      return sum + (x0 * y1 - x1 * y0);
    }, 0) / 2
  );
}

// A two-line bevel inside any ring. Each edge is lit by whether its outward
// normal faces the light (top-left): raised rings get the light lines there,
// sunken rings the dark ones. Strokes are clipped to the ring, so a stroke of
// width 2w shows w inside; the outer line is drawn over the inner one.
function drawBevel(
  context: CanvasRenderingContext2D,
  ring: Point[],
  raised: boolean,
  chrome: Chrome
): void {
  const orientation = Math.sign(signedArea(ring)) || 1;
  const u = bevel.unit;
  const lit = raised
    ? { outer: chrome.hilite, inner: chrome.light }
    : { outer: chrome.shade, inner: chrome.dark };
  const unlit = raised
    ? { outer: chrome.dark, inner: chrome.shade }
    : { outer: chrome.light, inner: chrome.hilite };

  context.save();
  drawPath(context, ring, true);
  context.clip();
  context.lineCap = 'butt';

  [
    { width: u * 4, key: 'inner' as const },
    { width: u * 2, key: 'outer' as const },
  ].forEach(({ width, key }) => {
    context.lineWidth = width;
    ring.forEach(([x0, y0], i) => {
      const [x1, y1] = ring[(i + 1) % ring.length];
      const nx = orientation * (y1 - y0);
      const ny = orientation * -(x1 - x0);
      const facesLight = nx + ny < 0;
      context.strokeStyle = (facesLight ? lit : unlit)[key];
      context.beginPath();
      context.moveTo(x0, y0);
      context.lineTo(x1, y1);
      context.stroke();
    });
  });
  context.restore();
}

function rectRing(x: number, y: number, w: number, h: number): Point[] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function drawBevelWindow(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  chrome: Chrome,
  titlebar: TitleBar
): void {
  const frame = rectRing(x, y, w, h);
  context.fillStyle = chrome.face;
  drawPath(context, frame, true);
  context.fill();
  drawBevel(context, frame, true, chrome);

  const inset = bevel.unit * 2 + 1;
  const bx = x + inset;
  const by = y + inset;
  const bw = w - inset * 2;
  const bh = config.window.toolbar - inset;

  if (titlebar === 'gradient') {
    const g = context.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, chrome.bar[0]);
    g.addColorStop(1, chrome.bar[1]);
    context.fillStyle = g;
    context.fillRect(bx, by, bw, bh);
  } else {
    context.fillStyle = chrome.stripe;
    for (let sy = by + 2; sy < by + bh - 1; sy += 2) {
      context.fillRect(bx + 2, sy, bw - 4, 1);
    }
  }

  // Three empty title-bar buttons: right-aligned for the gradient bar, one
  // left and two right for the striped one.
  const s = Math.min(bevel.button, bh - 2);
  const sy = by + (bh - s) / 2;
  const right = [bw - s - 2, bw - s * 2 - 4];
  const xs =
    titlebar === 'gradient' ? [...right, bw - s * 3 - 6] : [2, right[0], right[1]];
  xs.forEach((ox) => {
    const box = rectRing(bx + ox, sy, s, s);
    context.fillStyle = chrome.face;
    drawPath(context, box, true);
    context.fill();
    drawBevel(context, box, true, chrome);
  });
}

function drawSunkenPane(
  context: CanvasRenderingContext2D,
  area: Point[],
  fill: string,
  chrome: Chrome
): void {
  context.fillStyle = fill;
  drawPath(context, area, true);
  context.fill();
  drawBevel(context, area, false, chrome);
}
