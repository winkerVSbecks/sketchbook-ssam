import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';

// De Bruijn's multigrid. Five families of parallel lines are laid over each other and
// every crossing of two lines becomes a rhombus, which together make a Penrose tiling.
// The technique is in `rhombusAt`.

const config = {
  /** Distance from the canvas centre to its edge, in rhombus edges. */
  extent: 9,
  /** Draw the five line families instead of the tiling they turn into. */
  showGrid: false,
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

// Each family's lines cut the plane into numbered strips, so any point has five strip numbers.
// Read those as "take index[i] steps in direction i" and every region of the grid becomes one
// corner of the tiling. Four regions touch where two lines cross, and their numbers differ only
// in those two families, so the four corners are a rhombus with sides along the two directions.
function rhombusAt(j: number, kj: number, l: number, kl: number): Rhombus {
  const [px, py] = crossing(j, kj, l, kl);
  const index = directions.map(([dx, dy], i) => Math.ceil(px * dx + py * dy + shifts[i]));

  const corner = (stepJ: number, stepL: number): Vec2 => {
    // Set these two by hand: the crossing lies on both lines, where rounding is unreliable.
    index[j] = kj + stepJ;
    index[l] = kl + stepL;
    return [
      directions.reduce((sum, [dx], i) => sum + index[i] * dx, 0),
      directions.reduce((sum, [, dy], i) => sum + index[i] * dy, 0),
    ];
  };

  return {
    points: [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)],
    // Neighbouring directions are 72° apart (thick); the others are 144° apart (thin).
    kind: l - j === 1 || l - j === 4 ? 'thick' : 'thin',
  };
}

/** Enough lines in each family to cover the canvas corners. */
const reach = Math.ceil((config.extent / GROWTH) * Math.SQRT2) + 2;

function rhombi(): Rhombus[] {
  const found: Rhombus[] = [];
  for (let j = 0; j < FAMILIES; j++) {
    for (let l = j + 1; l < FAMILIES; l++) {
      for (let kj = -reach; kj <= reach; kj++) {
        for (let kl = -reach; kl <= reach; kl++) {
          found.push(rhombusAt(j, kj, l, kl));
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
    if (config.showGrid) drawGrid(scale * GROWTH);
    else drawTiles(scale);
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
