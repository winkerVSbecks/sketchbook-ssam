import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { cuspPalette } from '../../colors/cusphanger';
import { drawScreen, stoneColors } from './screen';
import type { Opening, Vec2 } from './screen';
import { addWindowControls, defaultWindow, jaliFrame } from './windows';

// The jali window with a Penrose screen, made with De Bruijn's multigrid: five families of
// parallel lines are laid over each other and every crossing of two lines becomes a rhombus.
// The wide rhombi are cut out and the narrow ones stay stone, so the bars swell into
// solid stars and darts that never settle into a repeat.

/** Seeds of the versions worth keeping. */
const saved = {
  light: '174947',
  dark: '885356',
};

const config = {
  /** Set to a seed, such as `saved.light`, to redraw that version. Empty draws a new one. */
  seed: '',
  window: { ...defaultWindow },
  /** Rhombus edge, as a fraction of the canvas width. */
  edge: 0.05,
  /** Bar thickness and slab depth, in rhombus edges. */
  bar: 0.16,
  depth: 0.16,
  /** Keep the narrow rhombi solid, or cut every rhombus out. */
  solidThin: true,
};

const FAMILIES = 5;
/** On average the tiling is this many times larger than the grid it comes from. */
const GROWTH = FAMILIES / 2;

type Rhombus = { points: Vec2[]; kind: 'thick' | 'thin' };

Random.setSeed(config.seed || Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const palette = cuspPalette({ count: 3 });
const stone = stoneColors(palette);
const light = palette.tiers.low[2].css;

/** Unit direction of each family; the first points up, so some bars stand vertical. */
const directions = Array.from({ length: FAMILIES }, (_, j): Vec2 => {
  const a = (j / FAMILIES) * Math.PI * 2 - Math.PI / 2;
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

/**
 * The lines number the plane's regions with five strip counts. Read as steps along the five
 * directions, the four regions around a crossing are the corners of a rhombus.
 */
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

/** Every rhombus within `radius` edges of the centre, and some beyond. */
function rhombi(radius: number): Rhombus[] {
  const reach = Math.ceil(radius / GROWTH) + 2;
  const found: Rhombus[] = [];
  for (let j = 0; j < FAMILIES; j++) {
    for (let l = j + 1; l < FAMILIES; l++) {
      for (let kj = -reach; kj <= reach; kj++) {
        for (let kl = -reach; kl <= reach; kl++) found.push(rhombusAt(j, kj, l, kl));
      }
    }
  }
  return found.filter(({ points: [[x, y]] }) => Math.hypot(x, y) < radius + 2);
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
    const edge = config.edge * width;
    const openings = rhombi(Math.hypot(w, h) / 2 / edge).map(
      ({ points, kind }): Opening => ({
        points: points.map(([px, py]) => [x + w / 2 + px * edge, y + h / 2 + py * edge]),
        color: config.solidThin && kind === 'thin' ? null : light,
      }),
    );
    drawScreen(
      context,
      frame,
      { openings, bar: config.bar * edge, depth: config.depth * edge },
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
