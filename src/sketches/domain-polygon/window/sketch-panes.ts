import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import eases from 'eases';
import PolyBool from 'polybooljs';
import { toCss } from 'nutelch';
import {
  generateDomainSystem,
  isIsland,
  relativePolygonToPolygon,
} from '../domain-polygon-system';
import type { Domain } from '../types';
import { config } from './config';
import { logColors } from '../../../colors';
import { cuspPalette, type CuspPalette } from '../../../colors/cusphanger';

// One window that fills the canvas, built from the Win95 / Mac OS 8 bevel
// vocabulary: a raised frame, a title bar and sunken panes cut from the
// domain system. The polygon is never drawn — it only decides each pane's
// state, so the shape shows up as the panes it covers. The grid distorts
// exactly like sketch-distort and the panes re-proportion with it.
//
// `config` is imported for its side effect: it seeds Random (`?seed=`).
void config;

const cycles = 12;

const panes = {
  /** Grid resolution of the pane subdivision. */
  res: [12, 12] as [number, number],
  /** Gutter between panes, as a fraction of the content area. */
  gap: 0.012,
  /** Space between the canvas edge and the window frame. */
  margin: 14,
  /** Space between the frame and the content area. */
  padding: 10,
  /** Title bar height. */
  titleBar: 34,
  /** Width of one bevel line; a bevel is two lines. */
  line: 2,
  /** A pane the polygon covers at least this much of takes the colour. */
  fillCoverage: 0.5,
  /** A pane covered at least this much (but under fillCoverage) turns white. */
  touchCoverage: 0.1,
};

type PaneState = 'plain' | 'touched' | 'filled';
type TitleBar = 'gradient' | 'stripes';

interface Bevel {
  /** The lightest edge (white). */
  highlight: string;
  /** The face's lighter neighbour. */
  light: string;
  /** Mid grey shadow edge. */
  shadow: string;
  /** Near-black outer edge. */
  dark: string;
}

interface Scheme {
  ground: string;
  face: string;
  white: string;
  fill: string;
  fillBevel: Bevel;
  bevel: Bevel;
  title: [string, string];
}

const distort = (res: [number, number]): number[][] =>
  res.map((n) => {
    const lines = [0];
    for (let i = 1; i < n; i++) {
      lines.push(Math.min(lines[i - 1] + Random.range(0.2, 1.8), n - 1));
    }
    lines.push(n);
    return lines;
  });

const baseGrid = panes.res.map((n) => Array.from({ length: n + 1 }, (_, i) => i));
const grids = Array.from({ length: cycles - 1 }, () => distort(panes.res));
grids.unshift(baseGrid);
grids.push(baseGrid);

export const sketch = ({ wrap, context, width, height }: SketchProps) => {
  const frame = {
    x: panes.margin,
    y: panes.margin,
    w: width - panes.margin * 2,
    h: height - panes.margin * 2,
  };
  const content = {
    x: frame.x + panes.padding,
    y: frame.y + panes.padding + panes.titleBar + panes.padding,
    w: frame.w - panes.padding * 2,
    h: frame.h - panes.padding * 3 - panes.titleBar,
  };

  const { domains, relativePolygon } = generateDomainSystem(
    panes.res,
    panes.gap,
    width,
    height,
    {
      inset: [0, 0, 0, 0],
      doCombineSmallRegions: true,
      doCombineNarrowRegions: false,
      doReduceNarrowRegions: false,
    },
    content
  );

  // Islands are the cells the domain system leaves empty: bare window face.
  const paneDomains = domains.filter((d) => !isIsland(d));

  // Drawn after the layout, like the other variants.
  const palette = cuspPalette({ ground: 'light', count: 3 });
  const scheme = schemeFrom(palette);
  const titleBar: TitleBar = Random.chance(0.5) ? 'gradient' : 'stripes';
  logColors(palette.colors);

  // Which panes the polygon covers is resolved on the undistorted grid and
  // held: the polygon's points ride the grid, so coverage barely moves, and
  // holding it keeps a pane from flickering across the threshold.
  const states = paneStates(paneDomains, relativePolygon);

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = scheme.ground;
    context.fillRect(0, 0, width, height);

    const gridIndex = Math.floor(playhead * cycles);
    const currentGrid = grids[gridIndex];
    const nextGrid = grids[gridIndex + 1];
    const t = eases.cubicInOut((playhead * cycles) % 1);

    drawFrame(context, frame, scheme);
    drawTitleBar(context, frame, scheme, titleBar);

    paneDomains.forEach((d) => {
      const { x, y, width, height } = d.scale(currentGrid, nextGrid, t);
      const state = states.get(d.id) ?? 'plain';
      const fill =
        state === 'filled' ? scheme.fill : state === 'touched' ? scheme.white : scheme.face;
      const bevel = state === 'filled' ? scheme.fillBevel : scheme.bevel;
      drawPane(context, x, y, width, height, fill, bevel);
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

// Greys are the classic face / shadow / dark steps, tinted a little toward the
// ground's hue so the chrome belongs to the palette. The polygon's panes take
// one of the palette's hues (drawn by the seed) at its most chromatic tier —
// the swatch nearest that hue's cusp — so the one colour is as loud as the
// references' pure blue or yellow; the gradient title bar runs that hue's ink
// into it.
function schemeFrom(p: CuspPalette): Scheme {
  const { c, h } = p.bg.color;
  const grey = (l: number, tint = 0.2): string => toCss({ mode: 'oklch', l, c: c * tint, h });
  const hue = Random.rangeFloor(0, p.hues.length);
  const fill = [p.tiers.high[hue], p.tiers.mid[hue], p.tiers.low[hue]].reduce((a, b) =>
    b.color.c > a.color.c ? b : a
  );
  const shade = (l: number): string =>
    toCss({ mode: 'oklch', l, c: fill.color.c * 0.8, h: fill.color.h });

  return {
    ground: p.bg.css,
    face: grey(0.84),
    white: grey(0.995, 0.2),
    fill: fill.css,
    bevel: { highlight: grey(0.995, 0.2), light: grey(0.9), shadow: grey(0.58), dark: grey(0.16, 0.3) },
    fillBevel: {
      highlight: shade(Math.min(fill.color.l + 0.25, 0.97)),
      light: shade(Math.min(fill.color.l + 0.12, 0.92)),
      shadow: shade(fill.color.l * 0.6),
      dark: grey(0.16, 0.3),
    },
    title: [p.tiers.high[hue].css, fill.css],
  };
}

// Coverage of each pane by the polygon on the undistorted grid.
function paneStates(
  paneDomains: Domain[],
  relativePolygon: Parameters<typeof relativePolygonToPolygon>[0]
): Map<number, PaneState> {
  const polygon = relativePolygonToPolygon(relativePolygon, baseGrid, baseGrid, 0);
  const coverages = paneDomains.map((d) => {
      const { rect, width, height } = d.scale(baseGrid, baseGrid, 0);
      const clip = PolyBool.intersect(
        { regions: [polygon], inverted: false },
        { regions: [rect], inverted: false }
      );
      const covered = (clip.regions as Point[][]).reduce(
        (sum: number, ring: Point[]) => sum + Math.abs(ringArea(ring)),
        0
      );
    return covered / (width * height);
  });
  // If no pane reaches the threshold, the most covered one still fills, so
  // the shape always shows.
  const most = Math.max(...coverages);
  return new Map(
    paneDomains.map((d, i) => {
      const coverage = coverages[i];
      const state: PaneState =
        coverage >= panes.fillCoverage || coverage === most
          ? 'filled'
          : coverage >= panes.touchCoverage
            ? 'touched'
            : 'plain';
      return [d.id, state];
    })
  );
}

function ringArea(ring: Point[]): number {
  return ring.reduce((sum, [x0, y0], i) => {
    const [x1, y1] = ring[(i + 1) % ring.length];
    return sum + (x0 * y1 - x1 * y0) / 2;
  }, 0);
}

// Two-line bevel drawn as filled strips so it stays crisp. Raised: light
// top-left over a dark bottom-right; sunken is the reverse.
function drawBevel(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  raised: boolean,
  bevel: Bevel
): void {
  const l = panes.line;
  const [outerTL, outerBR, innerTL, innerBR] = raised
    ? [bevel.light, bevel.dark, bevel.highlight, bevel.shadow]
    : [bevel.shadow, bevel.highlight, bevel.dark, bevel.light];

  const edge = (inset: number, tl: string, br: string) => {
    const ix = x + inset;
    const iy = y + inset;
    const iw = w - inset * 2;
    const ih = h - inset * 2;
    context.fillStyle = br;
    context.fillRect(ix, iy + ih - l, iw, l);
    context.fillRect(ix + iw - l, iy, l, ih);
    context.fillStyle = tl;
    context.fillRect(ix, iy, iw - l, l);
    context.fillRect(ix, iy, l, ih - l);
  };
  edge(0, outerTL, outerBR);
  edge(l, innerTL, innerBR);
}

function drawFrame(
  context: CanvasRenderingContext2D,
  frame: { x: number; y: number; w: number; h: number },
  scheme: Scheme
): void {
  context.fillStyle = scheme.face;
  context.fillRect(frame.x, frame.y, frame.w, frame.h);
  drawBevel(context, frame.x, frame.y, frame.w, frame.h, true, scheme.bevel);
}

// 'gradient' is the Windows title bar in the palette's hue; 'stripes' is the
// Platinum bar: a raised strip ruled with alternating shadow and highlight lines.
function drawTitleBar(
  context: CanvasRenderingContext2D,
  frame: { x: number; y: number; w: number; h: number },
  scheme: Scheme,
  kind: TitleBar
): void {
  const x = frame.x + panes.padding;
  const y = frame.y + panes.padding;
  const w = frame.w - panes.padding * 2;
  const h = panes.titleBar;

  if (kind === 'gradient') {
    const gradient = context.createLinearGradient(x, 0, x + w, 0);
    gradient.addColorStop(0, scheme.title[0]);
    gradient.addColorStop(1, scheme.title[1]);
    context.fillStyle = gradient;
    context.fillRect(x, y, w, h);
    return;
  }

  context.fillStyle = scheme.bevel.light;
  context.fillRect(x, y, w, h);
  drawBevel(context, x, y, w, h, true, scheme.bevel);
  const inset = panes.line * 2 + 4;
  for (let ly = y + inset; ly < y + h - inset; ly += 4) {
    context.fillStyle = scheme.bevel.shadow;
    context.fillRect(x + inset, ly, w - inset * 2, 2);
    context.fillStyle = scheme.bevel.highlight;
    context.fillRect(x + inset, ly + 2, w - inset * 2, 2);
  }
}

function drawPane(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  bevel: Bevel
): void {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.round(x + w) - rx;
  const rh = Math.round(y + h) - ry;
  if (rw < panes.line * 4 || rh < panes.line * 4) return;
  context.fillStyle = fill;
  context.fillRect(rx, ry, rw, rh);
  drawBevel(context, rx, ry, rw, rh, false, bevel);
}
