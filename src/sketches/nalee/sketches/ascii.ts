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
 * ascii: a wave crosses a grid of dots. Each dot runs through a few symbols, the way they do in
 * maze-distance/ascii, and settles into its piece of nalee. A second wave runs it all back to dots.
 * Typed out with play.core (https://github.com/ertdfgcvb/play.core).
 *
 * play.core asks one question per character cell, the way a fragment shader does: what goes here?
 * A walker can't be answered that way, because it needs to know where everyone has been. So the
 * walkers run first and leave a table of which sides each cell is joined on, and that never changes.
 * What is left to ask is how long ago the wave came by.
 *
 * ssam keeps the canvas and the clock. play.core gets a renderer that draws into ssam's context,
 * never starts its own loop, and is stepped once per ssam frame.
 */

type Glyphs = 'ascii' | 'box';

const config = {
  glyphs: 'ascii' as Glyphs,
  seed: 5,
  /** Lines of type down the page. Divides the height evenly, so rows land on whole pixels. */
  rows: 60,
  walkers: 40,
  walkerType: 'mixed' as 'mixed' | 'turning',
  margin: 1,

  /** The way the wave travels, in degrees clockwise from rightwards. */
  angle: 0,
  /** How much of the page is changing at once, as a share of its width. */
  band: 0.2,
  /** Symbols a dot runs through before it settles. */
  symbols: 8,
  /** How unevenly the dots set off, and how far the front bows out of straight. Shares of the page. */
  scatter: 0.08,
  bend: 0.015,
  /** How heavy the pipes are, 0 to 2. */
  weight: 0,

  colorSeed: 7,
};

const FONT = 'Menlo, "DejaVu Sans Mono", Consolas, monospace';
/** Two characters across to one line down makes a square lattice at this line height. */
const LEADING = 1.2;

/** When each wave starts and ends, as shares of the loop. The page rests in between. */
const FILL = [0.02, 0.45];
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
  /** Fills the whole cell, so that neighbours leave no hairline between them. */
  solid?: boolean;
};

const WEIGHTS: Record<Glyphs, Weight[]> = {
  ascii: [
    { across: '-', down: '|', corners: "..''", end: 'o', link: '-' },
    { across: '=', down: 'H', corners: '++++', end: 'O', link: '=' },
    { across: '#', down: '#', corners: '####', end: '#', link: '#' },
  ],
  box: [
    { across: '━', down: '┃', corners: '┏┓┗┛', end: '●', link: '━' },
    { across: '═', down: '║', corners: '╔╗╚╝', end: '●', link: '═' },
    { across: '█', down: '█', corners: '████', end: '█', link: '█', solid: true },
  ],
};

const DOT: Record<Glyphs, string> = { ascii: '.', box: '·' };
const SYMBOLS: Record<Glyphs, string> = {
  ascii: '!$%&/()=?_<>^*#-:;~+',
  box: '○●□■◇◆△▲┼╳╬░▒▓',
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

/** The same number from 0 to 1 every time for the same pair, so a frame never depends on the last. */
function noise(a: number, b: number): number {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** How far a cell has got from dot to pipe, 0 to 1. `late` holds it back, also 0 to 1. */
function settled(x: number, y: number, late: number, playhead: number): number {
  const { angle, band, scatter, bend } = config;
  const a = (angle / 180) * Math.PI;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const [dx, dy] = [x - 0.5, y - 0.5];
  const along = (dx * c + dy * s) / (Math.abs(c) + Math.abs(s)) + 0.5;
  const bow = Math.sin((dy * c - dx * s) * 6) * bend;

  const filling = playhead < CLEAR[0];
  const [from, to] = filling ? FILL : CLEAR;
  const progress = Math.max(0, Math.min(1, (playhead - from) / (to - from)));
  const front = progress * (1 + band + scatter + bend * 2);
  const t = Math.max(0, Math.min(1, (front - along - bow - bend - late * scatter) / band));
  return filling ? t : 1 - t;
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
    context.font = `700 ${fontSize}px ${FONT}`;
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
      const { glyphs, symbols } = config;
      const [px, py] = [(x + 0.5) / cols, (y + 0.5) / config.rows];
      // the joins wait for the slowest of their neighbours
      const t = settled(px, py, cell.link ? 1 : noise(index, 0), playhead);
      if (t === 1) {
        const weight = WEIGHTS[glyphs][config.weight];
        return {
          char: cell.link ? weight.link : spell(cell.sides, weight),
          color: cell.color,
          ...(weight.solid && { backgroundColor: cell.color }),
        };
      }
      if (cell.link) return ' ';
      if (t === 0) return { char: DOT[glyphs], color: colors.dot };
      const nth = 1 + Math.floor(t * symbols);
      const set = SYMBOLS[glyphs];
      return { char: set[Math.floor(noise(index, nth) * set.length)], color: cell.color };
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
            fontWeight: 700,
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
  front.addBinding(config, 'angle', { min: -180, max: 180, step: 1 });
  front.addBinding(config, 'band', { min: 0.02, max: 1, step: 0.01 });
  front.addBinding(config, 'symbols', { min: 1, max: 30, step: 1 });
  front.addBinding(config, 'scatter', { min: 0, max: 1, step: 0.01 });
  front.addBinding(config, 'bend', { min: 0, max: 0.4, step: 0.005 });

  const pipes = pane.addFolder({ title: 'Pipes' });
  pipes.addBinding(config, 'weight', { min: 0, max: 2, step: 1 });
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
  duration: 12000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
