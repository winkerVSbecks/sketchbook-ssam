import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { wcagContrast, wcagLuminance } from 'culori';
import { Pane } from 'tweakpane';
import { run } from '@ertdfgcvb/play';
import type { PlayMetrics, PlayProgram } from '@ertdfgcvb/play';
import { drawCells } from '@ertdfgcvb/play/renderers/canvas.js';
import { logColors, randomPalette } from '../../../colors';
import { createNaleeSystem } from '../nalee-system';
import { makeDomain } from '../domain';
import { walkerToPaths } from '../walker';

/**
 * ascii: nalee typed out, with play.core (https://github.com/ertdfgcvb/play.core).
 *
 * play.core asks one question per character cell, the way a fragment shader does: what goes here?
 * A walker can't be answered that way, because it needs to know where everyone has been. So the
 * walkers run first and leave a table of which sides each cell is joined on, and that never changes.
 * The question then left for every cell is how heavy its character should be. The routing is nalee,
 * the picture is only the weight of the type.
 *
 * ssam keeps the canvas and the clock. play.core gets a renderer that draws into ssam's context,
 * never starts its own loop, and is stepped once per ssam frame.
 */

type Tone = 'ring' | 'ball' | 'pulse';
type Glyphs = 'ascii' | 'box';

const config = {
  tone: 'ring' as Tone,
  glyphs: 'ascii' as Glyphs,
  seed: 5,
  /** Lines of type down the page. Divides the height evenly, so rows land on whole pixels. */
  rows: 90,
  walkers: 40,
  walkerType: 'mixed' as 'mixed' | 'turning',
  margin: 3,

  /** How heavy the type is away from the form, 0 to 4. */
  ground: 1,
  contrast: 1,
  scale: 1.15,
  /** Cells from one swell to the next along a pipe, and how many pass in a loop. */
  swell: 36,
  passes: 2,

  colorSeed: 7,
};

const FONT = 'Menlo, "DejaVu Sans Mono", Consolas, monospace';
/** Two characters across to one line down makes a square lattice at this line height. */
const LEADING = 1.2;

const N = 1;
const E = 2;
const S = 4;
const W = 8;

/** One weight of type: how it spells each way a cell can be joined. */
type Weight = {
  across: string;
  down: string;
  /** Corners by the sides they join: right-down, left-down, up-right, up-left. */
  corners: string;
  end: string;
  /** The character between two joined cells of a row. */
  link: string;
  bold?: boolean;
  /** Fills the whole cell, so that neighbours leave no hairline between them. */
  solid?: boolean;
};

const WEIGHTS: Record<Glyphs, Weight[]> = {
  ascii: [
    { across: '.', down: '.', corners: '....', end: '.', link: ' ' },
    { across: '-', down: ':', corners: "..''", end: '.', link: ' ' },
    { across: '-', down: '|', corners: "..''", end: 'o', link: '-' },
    { across: '=', down: 'H', corners: '++++', end: 'O', link: '=', bold: true },
    { across: '#', down: '#', corners: '####', end: '#', link: '#', bold: true },
  ],
  box: [
    { across: '·', down: '·', corners: '····', end: '·', link: ' ' },
    { across: '╌', down: '╎', corners: '┌┐└┘', end: '·', link: '╌' },
    { across: '─', down: '│', corners: '┌┐└┘', end: '○', link: '─' },
    { across: '━', down: '┃', corners: '┏┓┗┛', end: '●', link: '━' },
    { across: '█', down: '█', corners: '████', end: '█', link: '█', solid: true },
  ],
};

const CORNERS = [E | S, W | S, N | E, N | W];

function spell(sides: number, weight: Weight): string {
  if (sides === (E | W)) return weight.across;
  if (sides === (N | S)) return weight.down;
  const corner = CORNERS.indexOf(sides);
  return corner >= 0 ? weight.corners[corner] : weight.end;
}

type Typed = {
  sides: number;
  /** True for the character between two cells, which only joins them. */
  link: boolean;
  /** How far along its pipe the character is, in cells. */
  along: number;
  phase: number;
  color: string;
};

/** Runs the walkers and files every character of every pipe under its cell. */
function route(cols: number, rows: number, inks: string[], bg: string) {
  const { margin, seed, walkers, walkerType } = config;
  const resolution = [(cols - 1) / 2 - margin * 2, rows - 1 - margin * 2];
  const toWorld = (x: number, y: number): Point => [x, y];
  Random.setSeed(seed);
  const system = createNaleeSystem(
    makeDomain(resolution, toWorld),
    {
      resolution,
      size: 1,
      stepSize: 1,
      walkerCount: walkers,
      walkerType,
      flat: true,
      padding: 0,
      pathStyle: 'solidStyle',
      quiet: true,
    },
    toWorld,
    inks,
    bg,
  );

  const cells: (Typed | undefined)[] = new Array(cols * rows);
  const at = (x: number, y: number) => (y + margin) * cols + (x + margin) * 2;
  const sideTo = ([x, y]: Point, to?: Point) =>
    !to ? 0 : to[0] > x ? E : to[0] < x ? W : to[1] > y ? S : N;

  for (const walker of system.walkers) {
    for (const path of walkerToPaths(walker)) {
      const pipe = { color: walker.color, phase: Random.value() };
      path.forEach((p, i) => {
        const next = path[i + 1];
        const sides = sideTo(p, path[i - 1]) | sideTo(p, next);
        const index = at(p[0], p[1]);
        cells[index] = { ...pipe, sides, link: false, along: i };
        if (next && next[1] === p[1]) {
          cells[index + next[0] - p[0]] = { ...pipe, sides: E | W, link: true, along: i + 0.5 };
        }
      });
    }
  }
  return cells;
}

/**
 * How brightly a torus is lit at a point of the page, or nothing where it isn't. It wobbles like a
 * coin settling on a table: the tilt holds and the way it leans goes round.
 * Marched head on, with x and y from -1 to 1.
 */
function ringLight(px: number, py: number, playhead: number): number | undefined {
  const [R, r] = [0.58, 0.25];
  const a = playhead * Math.PI * 2;
  const tilt = 0.95;
  const [ca, sa, ct, st] = [Math.cos(a), Math.sin(a), Math.cos(tilt), Math.sin(tilt)];
  // the page turns round the torus, so the torus itself can lie still
  const turn = (x: number, y: number, z: number) => {
    const [tx, ty] = [x * ca + y * sa, y * ca - x * sa];
    return [tx, ty * ct - z * st, ty * st + z * ct];
  };
  if (Math.hypot(px, py) > R + r) return undefined;

  let z = -(R + r);
  for (let i = 0; i < 40 && z < R + r; i++) {
    const [x, y, w] = turn(px, py, z);
    const q = Math.hypot(x, y);
    const d = Math.hypot(q - R, w) - r;
    if (d < 0.004) {
      const k = (q - R) / q;
      const [lx, ly, lz] = turn(-0.45, -0.6, -0.66);
      return Math.max(0, (x * k * lx + y * k * ly + w * lz) / r);
    }
    z += d;
  }
  return undefined;
}

/** A sphere that keeps still while the light goes round it. */
function ballLight(x: number, y: number, playhead: number): number | undefined {
  const r = 0.8;
  const h = r * r - x * x - y * y;
  if (h < 0) return undefined;
  const a = playhead * Math.PI * 2;
  const lit = x * Math.cos(a) * 0.8 + y * Math.sin(a) * 0.8 + Math.sqrt(h) * 0.6;
  return Math.max(0, lit / r);
}

const LIGHTS = { ring: ringLight, ball: ballLight };

function createColors() {
  Random.setSeed(config.colorSeed);
  const ramp = [...randomPalette()].sort((a, b) => wcagLuminance(a) - wcagLuminance(b));
  if (Random.chance(0.5)) ramp.reverse();
  const [bg, ...rest] = ramp;
  logColors(ramp);
  const clear = rest.filter((ink) => wcagContrast(ink, bg) > 2.5);
  return { bg, inks: clear.length ? clear : rest.slice(-1) };
}

export const sketch = async ({ wrap, context, width, height }: SketchProps) => {
  const pixelRatio = context.canvas.width / width;

  let colors = createColors();
  let cells: (Typed | undefined)[] = [];
  let cols = 0;
  let metrics: PlayMetrics;
  let playhead = 0;

  function layout() {
    const lineHeight = height / config.rows;
    const fontSize = lineHeight / LEADING;
    context.font = `400 ${fontSize}px ${FONT}`;
    const box = context.measureText('X');
    // an odd number of characters, so that the lattice has a cell at both ends
    cols = Math.floor(width / box.width / 2) * 2 + 1;
    const cellWidth = width / cols;
    const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } = box;
    metrics = {
      cellWidth,
      lineHeight,
      aspect: cellWidth / lineHeight,
      fontFamily: FONT,
      fontSize,
      baseline: (lineHeight - ascent - descent) / 2 + ascent,
    };
    cells = route(cols, config.rows, colors.inks, colors.bg);
  }
  layout();

  /** How heavy a character is, 0 to 4. */
  function weigh(cell: Typed, col: number, row: number): number {
    if (config.tone === 'pulse') {
      const turns = (cell.along + cell.phase * config.swell) / config.swell;
      const wave = 0.5 + 0.5 * Math.cos((turns - playhead * config.passes) * Math.PI * 2);
      return wave ** (2 / config.contrast) * 4.99;
    }
    const x = ((col + 0.5) / cols) * 2 - 1;
    const y = ((row + 0.5) / config.rows) * 2 - 1;
    const light = LIGHTS[config.tone](x / config.scale, y / config.scale, playhead);
    if (light === undefined) return config.ground;
    // the shaded side stops at a plain line, so the form never sinks into the ground
    return Math.max(2, Math.min(4, 2 + (light - 0.25) * 3.2 * config.contrast));
  }

  const program: PlayProgram = {
    main({ x, y, index }) {
      const cell = cells[index];
      if (!cell) return ' ';
      const weights = WEIGHTS[config.glyphs];
      const weight = weights[Math.max(0, Math.min(4, Math.floor(weigh(cell, x, y))))];
      return {
        char: cell.link ? weight.link : spell(cell.sides, weight),
        color: cell.color,
        fontWeight: weight.bold ? 700 : 400,
        ...(weight.solid && { backgroundColor: cell.color }),
      };
    },
  };

  const play = await run(program, {
    autoStart: false,
    renderer: () => ({
      element: null,
      measure: () => ({ cols, rows: config.rows, width, height, metrics }),
      render(_, buffer) {
        context.save();
        drawCells(
          context,
          buffer,
          metrics,
          {
            color: colors.inks[0],
            backgroundColor: colors.bg,
            fontWeight: 400,
            fontSize: metrics.fontSize,
            fontFamily: FONT,
          },
          pixelRatio,
        );
        context.restore();
      },
      dispose() {},
    }),
  });

  const pane = createPanel({
    onLayout: () => {
      colors = createColors();
      layout();
    },
    onCopy: () => navigator.clipboard.writeText(play.text()),
  });

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      play.stop();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  wrap.render = (p: SketchProps) => {
    playhead = p.playhead;
    play.step();
  };
};

function createPanel({ onLayout, onCopy }: { onLayout: () => void; onCopy: () => void }) {
  const pane = new Pane({ title: 'ASCII nalee' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const options = (...values: string[]) => Object.fromEntries(values.map((v) => [v, v]));

  pane.addBinding(config, 'tone', { options: options('ring', 'ball', 'pulse') });
  pane.addBinding(config, 'glyphs', { options: options('ascii', 'box') });

  const type = pane.addFolder({ title: 'Weight' });
  type.addBinding(config, 'ground', { min: 0, max: 4, step: 1 });
  type.addBinding(config, 'contrast', { min: 0.25, max: 2, step: 0.05 });
  type.addBinding(config, 'scale', { min: 0.4, max: 1.6, step: 0.05, label: 'form size' });
  type.addBinding(config, 'swell', { min: 6, max: 120, step: 1 });
  type.addBinding(config, 'passes', { min: 1, max: 8, step: 1 });

  const pipes = pane.addFolder({ title: 'Pipes' });
  const relayout = [
    pipes.addBinding(config, 'seed', { min: 0, max: 999, step: 1 }),
    pipes.addBinding(config, 'rows', { options: { 40: 40, 54: 54, 60: 60, 72: 72, 90: 90 } }),
    pipes.addBinding(config, 'walkers', { min: 1, max: 200, step: 1 }),
    pipes.addBinding(config, 'walkerType', { options: options('mixed', 'turning'), label: 'walk' }),
    pipes.addBinding(config, 'margin', { min: 0, max: 8, step: 1 }),
    pane.addBinding(config, 'colorSeed', { min: 0, max: 999, step: 1, label: 'colour seed' }),
  ];
  for (const binding of relayout) {
    binding.on('change', (ev: { last: boolean }) => ev.last && onLayout());
  }
  pane.addButton({ title: 'Copy as text' }).on('click', onCopy);
  return pane;
}

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 8000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
