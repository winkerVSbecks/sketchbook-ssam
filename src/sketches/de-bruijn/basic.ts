import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';

// De Bruijn's multigrid. Five families of parallel lines are laid over each other and
// every crossing of two lines becomes a rhombus, which together make a Penrose tiling.
// The learning part is `rhombusAt`.

const config = {
  /** Distance from the canvas centre to its edge, in rhombus edges. */
  extent: 9,
};

const FAMILIES = 5;
/** On average the tiling is this many times larger than the grid it comes from. */
const GROWTH = FAMILIES / 2;

type Vec2 = [number, number];
type Rhombus = { points: Vec2[]; kind: 'thick' | 'thin' };

Random.setSeed(Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 3 });
const colors = { thick: palette.tiers.mid[0].css, thin: palette.tiers.low[1].css };
const lineColors = [...palette.tiers.mid, ...palette.tiers.high].map((s) => s.css);

/** Unit direction of each family. */
const directions = Array.from({ length: FAMILIES }, (_, j): Vec2 => {
  const a = (j / FAMILIES) * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)];
});

/** Family j's lines are the points p where p · directions[j] + shifts[j] is a whole number. */
const shifts = directions.map(() => Random.range(-0.5, 0.5));
// Penrose tilings need the shifts to add up to a whole number.
shifts[FAMILIES - 1] = -shifts.slice(0, -1).reduce((sum, s) => sum + s, 0);

/** Where line kj of family j crosses line kl of family l, in grid space. */
function crossing(j: number, kj: number, l: number, kl: number): Vec2 {
  const [ax, ay] = directions[j];
  const [bx, by] = directions[l];
  const a = kj - shifts[j];
  const b = kl - shifts[l];
  const det = ax * by - ay * bx;
  return [(a * by - b * ay) / det, (ax * b - bx * a) / det];
}

// TODO(varun): turn a crossing into a rhombus.
//   1. p = crossing(j, kj, l, kl).
//   2. For every family i, index[i] = Math.ceil(p · directions[i] + shifts[i]).
//      Set index[j] = kj and index[l] = kl exactly, because rounding is unreliable on a line.
//   3. A corner is the sum of index[i] * directions[i] over all families. The four corners use
//      (kj, kl), (kj + 1, kl), (kj + 1, kl + 1), (kj, kl + 1) for index[j] and index[l].
//   4. Neighbouring families (l - j is 1 or 4) give a thick rhombus, the others a thin one.
// Stand-in: returns nothing, so the sketch draws the five line families instead.
function rhombusAt(_j: number, _kj: number, _l: number, _kl: number): Rhombus | null {
  return null;
}

/** Enough lines in each family to cover the canvas corners. */
const reach = Math.ceil((config.extent / GROWTH) * Math.SQRT2) + 2;

function rhombi(): Rhombus[] {
  const found: Rhombus[] = [];
  for (let j = 0; j < FAMILIES; j++) {
    for (let l = j + 1; l < FAMILIES; l++) {
      for (let kj = -reach; kj <= reach; kj++) {
        for (let kl = -reach; kl <= reach; kl++) {
          const rhombus = rhombusAt(j, kj, l, kl);
          if (rhombus) found.push(rhombus);
        }
      }
    }
  }
  return found;
}

const tiles = rhombi();

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const drawTiles = (scale: number) => {
    context.lineWidth = 2;
    context.lineJoin = 'round';
    context.strokeStyle = palette.bg.css;
    for (const { points, kind } of tiles) {
      context.beginPath();
      points.forEach(([x, y]) => context.lineTo(x * scale, y * scale));
      context.closePath();
      context.fillStyle = colors[kind];
      context.fill();
      context.stroke();
    }
  };

  const drawGrid = (scale: number) => {
    context.lineWidth = 3;
    directions.forEach(([dx, dy], j) => {
      context.strokeStyle = lineColors[j];
      for (let k = -reach; k <= reach; k++) {
        const d = (k - shifts[j]) * scale;
        const far = reach * 2 * scale;
        context.beginPath();
        context.moveTo(dx * d - dy * far, dy * d + dx * far);
        context.lineTo(dx * d + dy * far, dy * d - dx * far);
        context.stroke();
      }
    });
  };

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    const scale = width / (2 * config.extent);
    context.save();
    context.translate(width / 2, height / 2);
    if (tiles.length > 0) drawTiles(scale);
    else drawGrid(scale * GROWTH);
    context.restore();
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
