/**
 * The glide's title, ਪਿੰਡ ਦਾ ਨਕਸ਼ਾ (pind da naksha, map of the village), written
 * out in white pixel lettering when the last zoom move starts.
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
 * The cells come on one at a time in writing order (`writingOrder`): word by
 * word from the left, each word's headline left to right, then its letters in
 * the order they are written (in ਪਿੰਡ the sihari, ਪ, the tippi, ਡ), each letter
 * a column at a time from the left, top to bottom. It takes `WRITE_SECONDS`
 * from the start of the glide's last zoom move (read from `GLIDE_ZOOM`), less
 * on a loop too short for it, then holds to the loop's end; the loop's restart
 * clears it. All of it is read off the playhead, so exports match.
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
/** The lit cells in some columns and rows, a column at a time from the left, each top to bottom. */
const cellsIn = (cols: Span, rows: number[]): Cell[] => {
  const cells: Cell[] = [];
  for (let col = cols[0]; col <= cols[1]; col++) {
    rows.forEach((row) => lit({ row, col }) && cells.push({ row, col }));
  }
  return cells;
};
const rowsIn = ([a, b]: Span) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** Every lit cell once, in the order it is written. */
export function writingOrder(): Cell[] {
  return TITLE_WORDS.flatMap(({ cols, letters }) => [
    ...cellsIn(cols, HEADLINE_ROWS),
    ...letters.flatMap(({ boxes }) =>
      boxes
        .flatMap((box) => cellsIn(box.cols, rowsIn(box.rows)))
        .sort((a, b) => a.col - b.col || a.row - b.row),
    ),
  ]);
}

const ORDER = writingOrder();
/** How many cells the finished title has. */
export const TITLE_CELLS = ORDER.length;

/** The write-on's length, seconds, when the last move is long enough for it. */
export const WRITE_SECONDS = 6;
/** The least time the finished title holds before the loop ends, seconds. */
export const HOLD_SECONDS = 1;

/** Share of the loop at which a zoom path's last move starts: its second-last waypoint. */
export function lastMoveAt(path: ZoomPath): number {
  const waypoints = GLIDE_ZOOM[path];
  return waypoints[waypoints.length - 2].at;
}

/**
 * How long the write-on takes on a loop of `loopSeconds`: `WRITE_SECONDS`, or
 * on a loop too short for that (the 10 s loop's last move is 3.5 s) the last
 * move less `HOLD_SECONDS`.
 */
export function writeSeconds(path: ZoomPath, loopSeconds: number): number {
  const lastMove = (1 - lastMoveAt(path)) * loopSeconds;
  return Math.min(WRITE_SECONDS, lastMove - HOLD_SECONDS);
}

/** What decides whether the title shows: the camera folder's settings. */
export interface TitleSwitch {
  drift: boolean;
  move: DriftMove;
  zoomPath: ZoomPath;
  title: boolean;
}

/**
 * How many cells are lit at a turn of the loop (`loops × playhead + phase`):
 * none before the last move starts, then more each frame until all are lit
 * after `writeSeconds`, held to the loop's end. None at all unless the glide is
 * drifting with the title on.
 */
export function titleCellsAt(
  { drift, move, zoomPath, title }: TitleSwitch,
  turn: number,
  loopSeconds: number,
): number {
  if (!drift || !title || move !== 'glide') return 0;
  const elapsed = (turn - Math.floor(turn) - lastMoveAt(zoomPath)) * loopSeconds;
  if (elapsed <= 0) return 0;
  const share = elapsed / writeSeconds(zoomPath, loopSeconds);
  return Math.min(TITLE_CELLS, Math.floor(share * TITLE_CELLS + 1e-9));
}

/** Share of the canvas's width the title spans. */
export const TITLE_WIDTH = 0.7;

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
export type TitleContext = Pick<CanvasRenderingContext2D, 'fillRect'> & { fillStyle: unknown };

/**
 * Draws the first `count` cells in writing order, fixed to the screen: white
 * squares, hard-edged, each over a square of the darkest colour (Black
 * Stallion) one cell down and to the right, so white reads over pale fields.
 */
export function drawTitle(context: TitleContext, layout: TitleLayout, count: number): void {
  const cells = ORDER.slice(0, Math.max(0, count));
  if (cells.length === 0) return;
  const { x, y, cell } = layout;
  for (const [colour, offset] of [
    [overlayPalette.shadow, 1],
    ['#FFFFFF', 0],
  ] as const) {
    context.fillStyle = colour;
    cells.forEach(({ row, col }) =>
      context.fillRect(x + (col + offset) * cell, y + (row + offset) * cell, cell, cell),
    );
  }
}

/** Whether a cell is inside a letter's boxes. */
export const inLetter = ({ boxes }: TitleLetter, { row, col }: Cell) =>
  boxes.some((box) => inSpan(col, box.cols) && inSpan(row, box.rows));
