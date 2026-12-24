import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';

// Random domino tiling of an Aztec diamond, grown by domino shuffling. The corners
// freeze into brickwork around a disordered circle (the arctic circle theorem).
// The learning part is `shuffle`.

const config = {
  /** Rounds of shuffling, which is also the diamond's order. Try 150–200 once it works. */
  order: 60,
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

/** The plainest valid tiling: flat rows, the top half heading N and the bottom half S. */
function brickwork(order: number): Domino[] {
  const dominoes: Domino[] = [];
  for (let y = -order; y < order; y++) {
    for (let x = -order; x < order; x++) {
      if (!inDiamond(x, y, order)) continue;
      dominoes.push({ x, y, dir: y < 0 ? 'N' : 'S' });
      x++;
    }
  }
  return dominoes;
}

// TODO(varun): one round of domino shuffling, from `order` to `order + 1`.
//   1. Delete pairs about to collide: an S directly above an N, or an E directly left of a W.
//   2. Slide every survivor one cell in its own direction.
//   3. The cells of the larger diamond left empty form 2×2 blocks. Scan top to bottom, left to
//      right; at each empty cell fill its block with an N above an S when
//      Random.value() < config.bias, otherwise with a W left of an E.
//   `inDiamond(x, y, order + 1)` says which cells to scan.
// Stand-in: ignores the tiling and returns plain brickwork of the next order.
function shuffle(_dominoes: Domino[], order: number): Domino[] {
  return brickwork(order + 1);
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
