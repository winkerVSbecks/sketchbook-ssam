import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { mapRange } from 'canvas-sketch-util/math';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { drawScreen, stoneColors } from './screen';
import type { Opening, Vec2 } from './screen';
import { addWindowControls, defaultWindow, jaliFrame } from './windows';

// The jali window with a star screen, made with Hankin's method: two rays leave the midpoint
// of every tile edge and stop where they meet the next edge's rays. The tiles are dodecagons,
// hexagons and squares, and the rays' angle drifts from the foot of the window to its point,
// so one pattern sharpens from near-polygons into thin stars without a seam.

/** Seeds of the versions worth keeping. */
const saved = {
  light: '531637',
  dark: '960442',
};

const config = {
  /** Set to a seed, such as `saved.light`, to redraw that version. Empty draws a new one. */
  seed: '',
  window: { ...defaultWindow },
  /** Dodecagons across the opening. */
  columns: 3,
  /** Angle between ray and edge, in degrees, at the two ends of the window. Keep within 20–80. */
  angles: [36, 80],
  /** Bar thickness and slab depth, in tile edges. */
  bar: 0.2,
  depth: 0.2,
};

Random.setSeed(config.seed || Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 3 });
const stone = stoneColors(palette);
const light = palette.tiers.low[2].css;
/** Which way the drift runs. */
const angles = Random.chance() ? config.angles : [...config.angles].reverse();

function regularPolygon([cx, cy]: Vec2, sides: number, edge: number, turn: number): Vec2[] {
  const radius = edge / (2 * Math.sin(Math.PI / sides));
  return Array.from({ length: sides }, (_, i): Vec2 => {
    const a = turn + (i / sides) * Math.PI * 2;
    return [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius];
  });
}

/** Dodecagon centres are this many edges apart in the 4.6.12 tiling. */
const PITCH = 3 + Math.sqrt(3);

/** The 4.6.12 tiling around `centre`: a square between two dodecagons, a hexagon between three. */
function tiling([cx, cy]: Vec2, edge: number, w: number, h: number): Vec2[][] {
  const pitch = PITCH * edge;
  const rowHeight = (pitch * Math.sqrt(3)) / 2;
  const rows = Math.ceil(h / 2 / rowHeight) + 1;
  const cols = Math.ceil(w / 2 / pitch) + 1;
  const tiles: Vec2[][] = [];
  const step = (from: Vec2, angle: number, distance: number): Vec2 => [
    from[0] + Math.cos(angle) * distance,
    from[1] + Math.sin(angle) * distance,
  ];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -cols; col <= cols; col++) {
      const at: Vec2 = [cx + (col + (row % 2 ? 0.5 : 0)) * pitch, cy + row * rowHeight];
      tiles.push(regularPolygon(at, 12, edge, Math.PI / 12));
      // Each dodecagon brings three of its six squares and two of its six hexagons.
      for (const a of [0, Math.PI / 3, (Math.PI * 2) / 3]) {
        tiles.push(regularPolygon(step(at, a, pitch / 2), 4, edge, a + Math.PI / 4));
      }
      for (const a of [Math.PI / 6, Math.PI / 2]) {
        tiles.push(regularPolygon(step(at, a, pitch / Math.sqrt(3)), 6, edge, 0));
      }
    }
  }
  return tiles;
}

/**
 * The star in one tile: midpoint, meeting point, midpoint, meeting point… The angle belongs to
 * the midpoint, not the tile, so both tiles on an edge agree and the bars cross it straight.
 */
function starIn(tile: Vec2[], angleAt: (p: Vec2) => number): Vec2[] {
  const edges = tile.map((a, i) => {
    const b = tile[(i + 1) % tile.length];
    const midpoint: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return { midpoint, along: Math.atan2(b[1] - a[1], b[0] - a[0]), angle: angleAt(midpoint) };
  });
  return edges.flatMap(({ midpoint, along, angle }, i) => {
    const next = edges[(i + 1) % edges.length];
    // Points run clockwise on screen, so turning clockwise (+) from the edge goes into the tile.
    const toStart = next.along + Math.PI - next.angle;
    return [midpoint, meet(midpoint, along + angle, next.midpoint, toStart)];
  });
}

/** Where the line through p at angle a crosses the line through q at angle b. */
function meet(p: Vec2, a: number, q: Vec2, b: number): Vec2 {
  const [ax, ay] = [Math.cos(a), Math.sin(a)];
  const [bx, by] = [Math.cos(b), Math.sin(b)];
  const det = ax * by - ay * bx;
  // The rays run straight at each other, as in the squares at 45°: they meet halfway.
  if (Math.abs(det) < 1e-6) return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const t = ((q[0] - p[0]) * by - (q[1] - p[1]) * bx) / det;
  return [p[0] + ax * t, p[1] + ay * t];
}

const pane = new Pane() as any;
pane.containerElem_.style.zIndex = 1;

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  addWindowControls(pane, config.window, () => props.render());

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    const frame = jaliFrame(config.window, width, height);
    const { x, y, w, h } = frame.bounds;
    const edge = w / config.columns / PITCH;
    const angleAt = ([, py]: Vec2) =>
      (mapRange(py, y + h, y, angles[0], angles[1], true) * Math.PI) / 180;

    // The spaces between stars are openings too, so the light sits behind the whole screen.
    const behind: Opening = {
      points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
      color: light,
    };
    const stars = tiling([x + w / 2, y + h / 2], edge, w, h).map(
      (tile): Opening => ({ points: starIn(tile, angleAt), color: light }),
    );
    drawScreen(
      context,
      frame,
      { openings: [behind, ...stars], bar: config.bar * edge, depth: config.depth * edge },
      stone,
    );
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
