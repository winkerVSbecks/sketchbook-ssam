import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';

// Random domino tiling of an Aztec diamond, grown by domino shuffling. The corners
// freeze into brickwork around a disordered circle (the arctic circle theorem).
// The technique is in `shuffle`.

const config = {
  /** Rounds of shuffling, which is also the diamond's order. */
  order: 160,
  /** Chance a hole fills with horizontal dominoes. Away from 0.5 the circle becomes an ellipse. */
  bias: 0.5,
};

/** The way a domino slides. N and S lie flat, E and W stand up. */
type Direction = 'N' | 'E' | 'S' | 'W';
/** `x`, `y` is the domino's top-left cell. y grows downward, and the diamond is centred on 0, 0. */
type Domino = { x: number; y: number; dir: Direction };

Random.setSeed(Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 4 });
const colors: Record<Direction, string> = {
  N: palette.tiers.mid[0].css,
  E: palette.tiers.low[1].css,
  S: palette.tiers.mid[2].css,
  W: palette.tiers.high[3].css,
};

/** Whether the cell is in the diamond of this order. Cells run from -order to order - 1. */
function inDiamond(x: number, y: number, order: number): boolean {
  return Math.abs(x + 0.5) + Math.abs(y + 0.5) <= order;
}

const STEP: Record<Direction, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

/** The direction a domino would collide with, if that domino sits one step ahead of it. */
const OPPOSITE: Record<Direction, Direction> = { N: 'S', E: 'W', S: 'N', W: 'E' };

// One round of domino shuffling, from `order` to `order + 1`: delete, slide, fill.
// Near the corners all dominoes slide the same way, so none are deleted and the brickwork
// is frozen. Only the middle keeps colliding and being refilled by coin flips. If the coin
// is fair, every tiling of the diamond is equally likely.
function shuffle(dominoes: Domino[], order: number): Domino[] {
  const key = (x: number, y: number) => `${x},${y}`;

  // 1. Delete both dominoes of every pair about to swap places.
  const directionAt = new Map(dominoes.map(({ x, y, dir }) => [key(x, y), dir]));
  const survivors = dominoes.filter(({ x, y, dir }) => {
    const [dx, dy] = STEP[dir];
    return directionAt.get(key(x + dx, y + dy)) !== OPPOSITE[dir];
  });

  // 2. Slide the rest one cell.
  const next = survivors.map(({ x, y, dir }): Domino => {
    const [dx, dy] = STEP[dir];
    return { x: x + dx, y: y + dy, dir };
  });

  // 3. The first empty cell in reading order is always the top-left of a 2×2 hole.
  const filled = new Set<string>();
  for (const { x, y, dir } of next) {
    const flat = dir === 'N' || dir === 'S';
    filled.add(key(x, y)).add(flat ? key(x + 1, y) : key(x, y + 1));
  }
  for (let y = -order - 1; y <= order; y++) {
    for (let x = -order - 1; x <= order; x++) {
      if (!inDiamond(x, y, order + 1) || filled.has(key(x, y))) continue;
      if (Random.value() < config.bias) {
        next.push({ x, y, dir: 'N' }, { x, y: y + 1, dir: 'S' });
      } else {
        next.push({ x, y, dir: 'W' }, { x: x + 1, y, dir: 'E' });
      }
      filled.add(key(x, y)).add(key(x + 1, y)).add(key(x, y + 1)).add(key(x + 1, y + 1));
    }
  }
  return next;
}

function grow(): Domino[] {
  let dominoes: Domino[] = [];
  for (let order = 0; order < config.order; order++) dominoes = shuffle(dominoes, order);
  return dominoes;
}

const dominoes = grow();

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    context.save();
    context.translate(width / 2, height / 2);
    // Turned 45°, the diamond is a square that fills the canvas; its stepped edge is cropped.
    context.rotate(Math.PI / 4);
    const cell = width / (config.order * Math.SQRT2);
    const seam = 0.5; // overlap hides the antialiasing between dominoes
    for (const { x, y, dir } of dominoes) {
      const flat = dir === 'N' || dir === 'S';
      context.fillStyle = colors[dir];
      context.fillRect(
        x * cell,
        y * cell,
        (flat ? 2 : 1) * cell + seam,
        (flat ? 1 : 2) * cell + seam,
      );
    }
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
