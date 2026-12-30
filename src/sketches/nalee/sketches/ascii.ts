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
 * ascii: a wave crosses a grid of dots and leaves nalee behind it, typed out with play.core
 * (https://github.com/ertdfgcvb/play.core). A second wave takes the page back to dots.
 *
 * play.core asks one question per character cell, the way a fragment shader does: what goes here?
 * A walker can't be answered that way, because it needs to know where everyone has been. So the
 * walkers run first and leave a table of which sides each cell is joined on, and that never changes.
 * What is left to ask is where the wave is: ahead of it a cell is a dot, behind it a piece of pipe,
 * and the closer the crest, the heavier the character.
 *
 * ssam keeps the canvas and the clock. play.core gets a renderer that draws into ssam's context,
 * never starts its own loop, and is stepped once per ssam frame.
 */

type Shape = 'sweep' | 'ripple';
type Glyphs = 'ascii' | 'box';

const config = {
  glyphs: 'ascii' as Glyphs,
  seed: 5,
  /** Lines of type down the page. Divides the height evenly, so rows land on whole pixels. */
  rows: 90,
  walkers: 40,
  walkerType: 'mixed' as 'mixed' | 'turning',
  margin: 1,

  /** A bent front crossing the page, or a ring opening from the middle. */
  shape: 'sweep' as Shape,
  /** The way a sweep travels, in degrees clockwise from rightwards. */
  angle: 25,
  /** From one crest to the next, how far the ripples carry, and how far the front bows out of
   * straight. All as shares of the page. */
  crest: 0.2,
  carry: 0.3,
  bend: 0.12,
  /** How heavy the pipes are once the wave has gone, 0 to 2. */
  line: 1,

  colorSeed: 7,
};

const FONT = 'Menlo, "DejaVu Sans Mono", Consolas, monospace';
/** Two characters across to one line down makes a square lattice at this line height. */
const LEADING = 1.2;

/** When each wave starts and ends, as shares of the loop. The page rests in between. */
const FILL = [0.03, 0.47];
const CLEAR = [0.6, 1];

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

/** From the lightest to the crest of the wave. */
const WEIGHTS: Record<Glyphs, Weight[]> = {
  ascii: [
    { across: '-', down: ':', corners: "..''", end: '.', link: ' ' },
    { across: '-', down: '|', corners: "..''", end: 'o', link: '-' },
    { across: '=', down: 'H', corners: '++++', end: 'O', link: '=', bold: true },
    { across: '#', down: '#', corners: '####', end: '#', link: '#', bold: true },
  ],
  box: [
    { across: '─', down: '│', corners: '┌┐└┘', end: '○', link: '─' },
    { across: '━', down: '┃', corners: '┏┓┗┛', end: '●', link: '━' },
    { across: '█', down: '█', corners: '████', end: '█', link: '█', solid: true },
    { across: '█', down: '█', corners: '████', end: '█', link: '█', solid: true },
  ],
};

/** What a dot swells into as the wave comes near. */
const DOTS: Record<Glyphs, string[]> = {
  ascii: ['.', '+', 'o', 'O', '@'],
  box: ['·', '•', '○', '●', '●'],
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
      const { color } = walker;
      path.forEach((p, i) => {
        const next = path[i + 1];
        const sides = sideTo(p, path[i - 1]) | sideTo(p, next);
        const index = at(p[0], p[1]);
        cells[index] = { color, sides, link: false };
        if (next && next[1] === p[1]) {
          cells[index + next[0] - p[0]] = { color, sides: E | W, link: true };
        }
      });
    }
  }
  return cells;
}

/** How far along the wave's way a point of the page is. The page runs from 0 to 1 in all three. */
function distance(x: number, y: number, playhead: number): number {
  const { shape, angle, bend } = config;
  const [dx, dy] = [x - 0.5, y - 0.5];
  // the front keeps bending as it goes
  const t = playhead * Math.PI * 2;
  if (shape === 'ripple') {
    const a = Math.atan2(dy, dx);
    const bow = Math.sin(a * 3 + t) * 0.6 + Math.sin(a * 5 - t * 2) * 0.4;
    const d = Math.hypot(dx, dy) * Math.SQRT2;
    return d + bow * bend * Math.min(1, d * 2);
  }
  const a = (angle / 180) * Math.PI;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const across = dy * c - dx * s;
  const bow = Math.sin(across * 5 + t * 2) * 0.65 + Math.sin(across * 11 - t * 3) * 0.35;
  return (dx * c + dy * s) / (Math.abs(c) + Math.abs(s)) + 0.5 + bow * bend;
}

/** Whether a point is dots or pipe, and how high the wave stands there, 0 to 1. */
function wave(x: number, y: number, playhead: number): { piped: boolean; height: number } {
  const filling = playhead < CLEAR[0];
  const [from, to] = filling ? FILL : CLEAR;
  const progress = Math.max(0, Math.min(1, (playhead - from) / (to - from)));
  // starts and ends just far enough off the page for its ripples to round down to nothing
  const clearance = config.bend + config.carry * 1.65;
  const front = -clearance + progress * (1 + clearance * 2);
  const behind = front - distance(x, y, playhead);
  const ripple = 0.5 + 0.5 * Math.cos((behind / config.crest) * Math.PI * 2);
  return { piped: behind > 0 === filling, height: Math.exp(-Math.abs(behind) / config.carry) * ripple };
}

function createColors() {
  Random.setSeed(config.colorSeed);
  const ramp = [...randomPalette()].sort((a, b) => wcagLuminance(a) - wcagLuminance(b));
  if (Random.chance(0.5)) ramp.reverse();
  const [bg, ...rest] = ramp;
  logColors(ramp);
  const clear = rest.filter((ink) => wcagContrast(ink, bg) > 2.5);
  const inks: string[] = clear.length ? clear : rest.slice(-1);
  return { bg, inks, dot: inks[inks.length - 1] };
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

  const program: PlayProgram = {
    main({ x, y, index }) {
      const cell = cells[index];
      if (!cell) return ' ';
      const { piped, height: swell } = wave((x + 0.5) / cols, (y + 0.5) / config.rows, playhead);
      if (!piped) {
        if (cell.link) return ' ';
        return { char: DOTS[config.glyphs][Math.floor(swell * 4.99)], color: colors.dot };
      }
      const weight = WEIGHTS[config.glyphs][Math.floor(config.line + swell * (3.99 - config.line))];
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

  pane.addBinding(config, 'glyphs', { options: options('ascii', 'box') });

  const front = pane.addFolder({ title: 'Wave' });
  front.addBinding(config, 'shape', { options: options('sweep', 'ripple') });
  front.addBinding(config, 'angle', { min: -180, max: 180, step: 1 });
  front.addBinding(config, 'crest', { min: 0.03, max: 0.5, step: 0.01 });
  front.addBinding(config, 'carry', { min: 0.02, max: 0.4, step: 0.01 });
  front.addBinding(config, 'bend', { min: 0, max: 0.4, step: 0.01 });

  const pipes = pane.addFolder({ title: 'Pipes' });
  pipes.addBinding(config, 'line', { min: 0, max: 2, step: 1, label: 'weight' });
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
  duration: 10000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
