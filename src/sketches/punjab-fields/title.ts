/**
 * The glide's title, ਪਿੰਡ ਦਾ ਨਕਸ਼ਾ (pind da naksha, map of the village), in white
 * pixel lettering that fades in, whole, when the last zoom move starts.
 *
 * The letters are a bitmap baked into the source (`TITLE_ROWS`), so the title
 * looks the same on every machine and needs no font at run time. They were not
 * drawn by hand: `scripts/punjab-fields-title-bitmap.ts` has a headless
 * Chromium shape the phrase in Gurmukhi Sangam MN Bold (macOS), take the ink's
 * height in 18 rows of square cells and light each cell at least half inked.
 * Run it again to redo the grid (it prints the literal), then reapply the hand
 * tidying, four cells as (row, column), listed here:
 * - (11, 10) lit and (12, 7) moved to (12, 10): the left arm of ਪ ran ragged.
 * - (17, 96) lit: the nukta under ਸ came out as an L of four cells; now it is
 *   a rounder dot of five, still a clear cell from the letter all round.
 * The headline over ਪਿੰਡ is open above ਪ, as ਪ is in every Gurmukhi font on the
 * system; it is not bridged.
 *
 * The phrase is always whole: there is no write-on. From the start of the
 * glide's last zoom move (read from `GLIDE_ZOOM`) all of it, letters and shadow
 * together, fades from clear to opaque as one opacity over `FADE_SECONDS`
 * with a smooth ease, then holds to the loop's end; the loop's restart clears
 * it, with no fade out. The cells stay hard-edged squares at every opacity.
 * All of it is read off the playhead, so exports match.
 */
import { GLIDE_ZOOM } from './drift';
import type { DriftMove, ZoomPath } from './drift';
import { overlayPalette } from './palette';

/** ਪਿੰਡ ਦਾ ਨਕਸ਼ਾ, three words, one space between each. */
export const TITLE_TEXT = String.fromCodePoint(
  ...[0x0a2a, 0x0a3f, 0x0a70, 0x0a21], // ਪ ਿ ੰ ਡ
  0x20,
  ...[0x0a26, 0x0a3e], // ਦ ਾ
  0x20,
  ...[0x0a28, 0x0a15, 0x0a38, 0x0a3c, 0x0a3e], // ਨ ਕ ਸ ਼ ਾ (ਸ with its nukta: ਸ਼)
);

/** The phrase as lit (`#`) and dark (`.`) cells, 109 × 18: see the header. */
export const TITLE_ROWS: string[] = [
  '....###.........##...........................................................................................',
  '...######.....######.........................................................................................',
  '..###..##.....##..##.........................................................................................',
  '..###..###....##..##.........................................................................................',
  '..###...#.....#...#..........................................................................................',
  '..###........................................................................................................',
  '##########......################....####################.....###############################################.',
  '##########......################.....###################.....###############################################.',
  '..###...###.....##..........##................###...###...........###................##....###....###...###..',
  '..###...###.....##.........###........###.....###...###...........###...........##...##....###....###...###..',
  '..###...###.....##....#######.........###########...###..........#####.......##########.....##....###...###..',
  '..###...###.....##....#######..........##########...###........#########....###....####.....#########...###..',
  '..###...###.....##.........###.........###..........###.......###.....###...###....####....##########...###..',
  '..###...###....###..........###........###....................###......###..###...#####...####....###........',
  '..###....#########...##########.........##....................###......###...###########..####....###........',
  '..###.....########...##....####.........###...###.............###.....###......###...###..###.....###........',
  '..###...........##...#########...........#######...............####..###.............###......###.###........',
  '..###...........##....#####................####..................##..#................##.......##.###........',
];

/** Rows of the headline bars. Above them the sihari's hook and the tippi; below, the letters. */
export const HEADLINE_ROWS = [6, 7];

/** Cells, inclusive at both ends, as [first, last]. */
type Span = [number, number];

/** A part of a letter: the lit cells inside these columns and rows. */
interface Box {
  cols: Span;
  rows: Span;
}

export interface TitleLetter {
  /** Its sign, for reading the table. */
  sign: string;
  boxes: Box[];
}

export interface TitleWord {
  /** Its columns, headline and all. */
  cols: Span;
  /** In writing order. */
  letters: TitleLetter[];
}

const BODY: Span = [8, 17];
const ABOVE: Span = [0, 5];
const body = (sign: string, cols: Span): TitleLetter => ({ sign, boxes: [{ cols, rows: BODY }] });

/**
 * The three words and their letters, in writing order, as boxes on the grid.
 * The sihari is written first though it stands left of ਪ, and has two parts:
 * its hook above the headline and its stem below. The nukta is its own step,
 * after ਸ.
 */
export const TITLE_WORDS: TitleWord[] = [
  {
    cols: [0, 31],
    letters: [
      {
        sign: '\u0a3f',
        boxes: [
          { cols: [0, 9], rows: ABOVE },
          { cols: [0, 5], rows: BODY },
        ],
      },
      body('\u0a2a', [6, 17]),
      { sign: '\u0a70', boxes: [{ cols: [12, 21], rows: ABOVE }] },
      body('\u0a21', [18, 31]),
    ],
  },
  {
    cols: [32, 57],
    letters: [body('\u0a26', [32, 50]), body('\u0a3e', [51, 57])],
  },
  {
    cols: [58, 108],
    letters: [
      body('\u0a28', [58, 74]),
      body('\u0a15', [75, 88]),
      {
        sign: '\u0a38',
        boxes: [
          { cols: [89, 101], rows: [8, 15] },
          { cols: [97, 101], rows: [16, 17] },
        ],
      },
      { sign: '\u0a3c', boxes: [{ cols: [89, 96], rows: [16, 17] }] },
      body('\u0a3e', [102, 108]),
    ],
  },
];

/** A lit cell of the grid. */
export interface Cell {
  row: number;
  col: number;
}

const lit = ({ row, col }: Cell) => TITLE_ROWS[row]?.[col] === '#';
const inSpan = (v: number, [a, b]: Span) => v >= a && v <= b;

/** Every lit cell once, row by row from the top, each left to right. */
export const TITLE_LIT: Cell[] = TITLE_ROWS.flatMap((cells, row) =>
  [...cells].flatMap((ch, col) => (ch === '#' ? [{ row, col }] : [])),
);
/** How many cells the title has. */
export const TITLE_CELLS = TITLE_LIT.length;

/** The fade-in's length, seconds: shorter than the last move on every loop length. */
export const FADE_SECONDS = 1;

/** Share of the loop at which a zoom path's last move starts: its second-last waypoint. */
export function lastMoveAt(path: ZoomPath): number {
  const waypoints = GLIDE_ZOOM[path];
  return waypoints[waypoints.length - 2].at;
}

/** What decides whether the title shows: the camera folder's settings. */
export interface TitleSwitch {
  drift: boolean;
  move: DriftMove;
  zoomPath: ZoomPath;
  title: boolean;
}

/** Smoothstep: 0 to 1 over `t` in 0 to 1, flat at both ends and rising throughout. */
const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/**
 * The title's opacity at a turn of the loop (`loops × playhead + phase`): 0
 * before the last move starts, then eased up to 1 over `FADE_SECONDS`, held to
 * the loop's end. 0 throughout unless the glide is drifting with the title on.
 */
export function titleOpacityAt(
  { drift, move, zoomPath, title }: TitleSwitch,
  turn: number,
  loopSeconds: number,
): number {
  if (!drift || !title || move !== 'glide') return 0;
  const elapsed = (turn - Math.floor(turn) - lastMoveAt(zoomPath)) * loopSeconds;
  return elapsed <= 0 ? 0 : ease(elapsed / FADE_SECONDS);
}

/**
 * Share of the canvas's width the title aims for: 75% of the first 0.7. On the
 * 1080 canvas that rounds to 5-unit cells (5 device pixels at ratio 1, 10 at 2),
 * 545 units across, about 50% of the width.
 */
export const TITLE_WIDTH = 0.525;

/** Where the title sits on a canvas: its top left and the side of a cell, in canvas units. */
export interface TitleLayout {
  x: number;
  y: number;
  cell: number;
}

/**
 * Centred on the canvas, about `TITLE_WIDTH` of it across, each cell a whole number
 * of device pixels and every edge on one.
 */
export function titleLayout(width: number, height: number, pixelRatio: number): TitleLayout {
  const cols = TITLE_ROWS[0].length;
  const devicePixels = Math.max(1, Math.round((TITLE_WIDTH * width * pixelRatio) / cols));
  const cell = devicePixels / pixelRatio;
  const snap = (v: number) => Math.round(v * pixelRatio) / pixelRatio;
  return {
    x: snap((width - cols * cell) / 2),
    y: snap((height - TITLE_ROWS.length * cell) / 2),
    cell,
  };
}

/** What `drawTitle` uses of a canvas context. */
export type TitleContext = Pick<CanvasRenderingContext2D, 'fillRect' | 'globalAlpha'> & {
  fillStyle: unknown;
};

/**
 * The shadow's cells: each lit cell's square one cell down and to the right,
 * left out where a white cell covers it, so no pixel is filled twice and the
 * whole title fades as one opacity (a shadow under a part-clear white would
 * show through it). At full opacity it looks just as a shadow under every cell.
 */
const SHADOW: Cell[] = TITLE_LIT.map(({ row, col }) => ({ row: row + 1, col: col + 1 })).filter(
  (cell) => !lit(cell),
);

/**
 * Draws the whole phrase at `opacity`, fixed to the screen: white squares,
 * hard-edged, each over a square of the darkest colour (Black Stallion) one
 * cell down and to the right, so white reads over pale fields. Nothing at 0.
 */
export function drawTitle(context: TitleContext, layout: TitleLayout, opacity: number): void {
  if (opacity <= 0) return;
  const { x, y, cell } = layout;
  const alpha = context.globalAlpha;
  context.globalAlpha = alpha * Math.min(1, opacity);
  for (const [colour, cells] of [
    [overlayPalette.shadow, SHADOW],
    ['#FFFFFF', TITLE_LIT],
  ] as const) {
    context.fillStyle = colour;
    cells.forEach(({ row, col }) => context.fillRect(x + col * cell, y + row * cell, cell, cell));
  }
  context.globalAlpha = alpha;
}

/** Whether a cell is inside a letter's boxes. */
export const inLetter = ({ boxes }: TitleLetter, { row, col }: Cell) =>
  boxes.some((box) => inSpan(col, box.cols) && inSpan(row, box.rows));
