import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';

// Hankin's method ("polygons in contact"). Two rays leave the midpoint of every tile
// edge and stop where they meet the neighbouring edge's rays, which draws a star.
// The learning part is `starIn`.

const config = {
  /** Octagons across the canvas. */
  columns: 5,
  /** Angle between each ray and its edge, in degrees. Try 20–75. */
  contactAngle: 60,
};

type Vec2 = [number, number];
type Tile = { points: Vec2[]; kind: 'octagon' | 'square' };

Random.setSeed(Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 3 });
const tileColors = { octagon: palette.tiers.low[0].css, square: palette.tiers.low[1].css };
const starColors = { octagon: palette.tiers.mid[2].css, square: palette.tiers.high[1].css };

function regularPolygon(cx: number, cy: number, sides: number, radius: number, turn: number) {
  return Array.from({ length: sides }, (_, i): Vec2 => {
    const a = turn + (i / sides) * Math.PI * 2;
    return [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius];
  });
}

/** The 4.8.8 tiling: octagons on a grid with a tilted square in every gap. */
function tiling(width: number, height: number): Tile[] {
  const pitch = width / config.columns;
  const edge = pitch * Math.tan(Math.PI / 8);
  const tiles: Tile[] = [];
  for (let y = 0; y <= Math.ceil(height / pitch); y++) {
    for (let x = 0; x <= config.columns; x++) {
      const cx = x * pitch;
      const cy = y * pitch;
      tiles.push({
        points: regularPolygon(cx, cy, 8, edge / (2 * Math.sin(Math.PI / 8)), Math.PI / 8),
        kind: 'octagon',
      });
      tiles.push({
        points: regularPolygon(cx + pitch / 2, cy + pitch / 2, 4, edge / Math.SQRT2, 0),
        kind: 'square',
      });
    }
  }
  return tiles;
}

// TODO(varun): find where the rays meet.
//   Tile points run clockwise on screen. From each edge's midpoint, send one ray toward each
//   end of the edge, turned `angle` radians into the tile. The ray leaving edge i toward its
//   end meets the ray leaving edge i + 1 toward its start; that crossing is an inner corner.
//   Return midpoint, corner, midpoint, corner… round the tile, which is the star's outline.
// Stand-in: joins the midpoints directly, so every star is a plain polygon.
function starIn(tile: Vec2[], _angle: number): Vec2[] {
  return tile.map((a, i) => {
    const b = tile[(i + 1) % tile.length];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  });
}

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const fill = (points: Vec2[], color: string) => {
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x, y));
    context.closePath();
    context.fillStyle = color;
    context.fill();
  };

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    const angle = (config.contactAngle * Math.PI) / 180;
    for (const { points, kind } of tiling(width, height)) {
      fill(points, tileColors[kind]);
      fill(starIn(points, angle), starColors[kind]);
    }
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
