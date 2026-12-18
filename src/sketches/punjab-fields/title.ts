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
 *
 * The camera folder's `title style` sets the same phrase in a font by default
 * (`DEFAULT_TITLE_STYLE`; `pixel` switches back to these cells). The font
 * style (`drawFontTitle`) is canvas text, so the browser shapes the Gurmukhi, bold
 * white from `TITLE_FONT`, smooth and anti-aliased, the same width, centre,
 * timing, fade and shadow as the pixel letters. It uses whichever of those
 * fonts the machine has, so unlike the pixel letters it can look different on
 * another device or in a headless export.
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

/** The two ways to letter the title: the baked pixel cells, or a font the browser shapes. */
export type TitleStyle = 'pixel' | 'font';
export const TITLE_STYLES: TitleStyle[] = ['pixel', 'font'];
/** The style a fresh load opens in: the font; `pixel` stays one choice away. */
export const DEFAULT_TITLE_STYLE: TitleStyle = 'font';

/** The `font` style's stack, first found wins; bold, as the pixel cells were taken from. */
export const TITLE_FONT =
  "'Gurmukhi Sangam MN', 'Gurmukhi MN', 'Mukta Mahee', 'Noto Sans Gurmukhi', sans-serif";
/** The font size the phrase is measured at before it is scaled to width, canvas units. */
const MEASURE_SIZE = 100;
/** Clear space round the ink on the scratch canvas, canvas units, for anti-aliasing. */
const SCRATCH_MARGIN = 2;

/** What `drawFontTitle` uses of the scratch canvas's context. */
export type FontScratchContext = Pick<
  CanvasRenderingContext2D,
  | 'measureText'
  | 'fillText'
  | 'clearRect'
  | 'setTransform'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
  | 'shadowColor'
  | 'shadowOffsetX'
  | 'shadowOffsetY'
  | 'shadowBlur'
> & { fillStyle: unknown };

/**
 * A small canvas, off the page, the phrase is set on at full opacity before it
 * is laid on the picture: see `drawFontTitle`.
 */
export interface TitleScratch {
  canvas: CanvasImageSource & { width: number; height: number };
  context: FontScratchContext;
}

/** What `drawFontTitle` uses of the picture's context. */
export type FontTitleContext = Pick<CanvasRenderingContext2D, 'drawImage' | 'globalAlpha'>;

/** Where the `font` style sets the phrase: the font, and the point `fillText` is given. */
export interface FontTitlePlacement {
  font: string;
  x: number;
  y: number;
  /** The ink's box, shadow and a margin included, on whole device pixels: canvas units. */
  box: { x: number; y: number; width: number; height: number };
}

/**
 * Sizes the phrase so its ink is as wide as the pixel title (`layout`'s cells
 * across) and centres its ink on the pixel title's centre. Measured with the
 * font the browser has picked, so any fallback is sized the same way.
 */
export function fontTitlePlacement(
  context: Pick<FontScratchContext, 'measureText' | 'font'>,
  layout: TitleLayout,
  pixelRatio: number,
): FontTitlePlacement {
  const cols = TITLE_ROWS[0].length;
  const wide = cols * layout.cell;
  const cx = layout.x + wide / 2;
  const cy = layout.y + (TITLE_ROWS.length * layout.cell) / 2;
  const inkWidth = (m: TextMetrics) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  context.font = `bold ${MEASURE_SIZE}px ${TITLE_FONT}`;
  const size = (MEASURE_SIZE * wide) / inkWidth(context.measureText(TITLE_TEXT));
  const font = `bold ${size}px ${TITLE_FONT}`;
  context.font = font;
  const m = context.measureText(TITLE_TEXT);
  // Left-aligned on the alphabetic baseline: the ink runs from x - left to
  // x + right and from y - ascent to y + descent.
  const x = cx - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
  const y = cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  const down = (v: number) => Math.floor(v * pixelRatio) / pixelRatio;
  const up = (v: number) => Math.ceil(v * pixelRatio) / pixelRatio;
  const left = down(x - m.actualBoundingBoxLeft - SCRATCH_MARGIN);
  const top = down(y - m.actualBoundingBoxAscent - SCRATCH_MARGIN);
  const right = up(x + m.actualBoundingBoxRight + layout.cell + SCRATCH_MARGIN);
  const bottom = up(y + m.actualBoundingBoxDescent + layout.cell + SCRATCH_MARGIN);
  return { font, x, y, box: { x: left, y: top, width: right - left, height: bottom - top } };
}

/**
 * Draws the phrase in the font at `opacity`, fixed to the screen: white over a
 * hard Black Stallion shadow (no blur) one pixel-title cell down and to the
 * right. Both are set at full opacity on `scratch`, the shadow only where the
 * white leaves it uncovered, and that is laid on the picture at `opacity`, so
 * the shadow never shows through a part-clear white. Measured and set again
 * each frame, so it rebuilds nothing; nothing at 0.
 */
export function drawFontTitle(
  context: FontTitleContext,
  scratch: TitleScratch,
  layout: TitleLayout,
  pixelRatio: number,
  opacity: number,
): void {
  if (opacity <= 0) return;
  const s = scratch.context;
  const { font, x, y, box } = fontTitlePlacement(s, layout, pixelRatio);
  const w = Math.round(box.width * pixelRatio);
  const h = Math.round(box.height * pixelRatio);
  // Resizing a canvas clears it and resets its state; only when it must.
  if (scratch.canvas.width !== w) scratch.canvas.width = w;
  if (scratch.canvas.height !== h) scratch.canvas.height = h;
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, w, h);
  s.setTransform(pixelRatio, 0, 0, pixelRatio, -box.x * pixelRatio, -box.y * pixelRatio);
  s.font = font;
  s.textAlign = 'left';
  s.textBaseline = 'alphabetic';
  s.fillStyle = '#FFFFFF';
  // The shadow's offset is in device pixels, outside the transform.
  s.shadowColor = overlayPalette.shadow;
  s.shadowOffsetX = layout.cell * pixelRatio;
  s.shadowOffsetY = layout.cell * pixelRatio;
  s.shadowBlur = 0;
  s.fillText(TITLE_TEXT, x, y);
  const alpha = context.globalAlpha;
  context.globalAlpha = alpha * Math.min(1, opacity);
  context.drawImage(scratch.canvas, box.x, box.y, box.width, box.height);
  context.globalAlpha = alpha;
}

/** Whether a cell is inside a letter's boxes. */
export const inLetter = ({ boxes }: TitleLetter, { row, col }: Cell) =>
  boxes.some((box) => inSpan(col, box.cols) && inSpan(row, box.rows));
