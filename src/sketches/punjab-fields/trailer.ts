/**
 * Trailer mode: a `TRAILER_SECONDS` loop whose last frame leads into its first
 * with no seam. The camera flies straight up the screen at one speed and one
 * zoom, and over one loop it travels exactly one period of land that repeats
 * along the flight.
 *
 * The land repeats because it is laid out that way. Its tiles are
 * `createFieldLayout` plans side by side with a road between them, as in
 * `land.ts`, but the rows of tiles repeat every `bandRows` rows, and each row
 * is shifted `TRAILER_STEP.x` cells against the one above it. One period is
 * then the lattice vector `bandRows × TRAILER_STEP`. Laid out this way, the
 * land at a point and one period on carry the same plan, plantings and fill seeds.
 *
 * `TRAILER_STEP` is the Pythagorean triple 261, 380, 461. With the lattice
 * tilted by `TRAILER_TILT` (atan 261 / 380, 34.48°, against the usual 35°) that
 * vector points straight down the screen and is a whole `TRAILER_HYPOT` cells
 * long, so a period is a whole number of canvas units (`periodUnits`). A row
 * of tiles is 377 cells deep and 380 with its road, as outside trailer mode, so
 * the land is the same kind: the same plots, roads and laneways, the same
 * T-junctions between rows.
 *
 * The sketch draws the band of `bandRows` rows at the origin
 * (`createTrailerLand`'s `tilesIn` gives only those) once per period that
 * shows, each copy moved down a whole number of periods (`bandCopies`). Each
 * copy's offset is a whole number of device pixels (`trailerFlight` rounds the
 * zoom so a period is one), so a copy drawn one period down is the same pixels
 * as the band one period up. So the frame one loop on, flown one period on,
 * is the first frame again, pixel for pixel.
 *
 * The period is as many rows as keep a frame from showing the same land twice
 * (`bandRowsFor`): one at zoom 1 in the square, more zoomed out and in the
 * tall reel. The speed is a period every 10 s, so it goes up with the period.
 * The land near the origin is the same whatever the period, since rows below
 * `bandRows` are not changed.
 *
 * Pure logic: nothing here draws.
 */
import type { Pt } from '../../ui';
import type { Coord } from '../nalee/types';
import { viewOrigin } from './format';
import type { View } from './gestures';
import { MAX_TILES, ROAD_WIDTH } from './land';
import type { Land, LandTile } from './land';
import { createFieldLayout } from './layout';
import type { FieldLayoutConfig, Way } from './layout';

/** One loop, in seconds: a video export in trailer mode records exactly this. */
export const TRAILER_SECONDS = 10;

/**
 * One row of tiles on: across the lattice and down it, in cells. `x² + y²` is
 * `TRAILER_HYPOT²`, so the period is a whole number of cells long.
 */
export const TRAILER_STEP: Coord = { x: 261, y: 380 };
export const TRAILER_HYPOT = 461;
/** The lattice's tilt in trailer mode, which sets `TRAILER_STEP` straight down the screen. */
export const TRAILER_TILT = Math.atan2(TRAILER_STEP.x, TRAILER_STEP.y);
/** A tile's depth in cells: a row less the road along its bottom. */
export const TRAILER_ROWS = TRAILER_STEP.y - ROAD_WIDTH;
/**
 * Room kept free, in canvas units, between a frame's height and a period, so
 * nothing as big as a tractor and its shadow shows at the top and again at
 * the bottom.
 */
export const REPEAT_MARGIN = 160;

/** A period's length down the screen, in canvas units, for `bandRows` rows of `cell` units a cell. */
export const periodUnits = (bandRows: number, cell: number) => bandRows * TRAILER_HYPOT * cell;

/**
 * The fewest rows in a period that keep the same land from showing twice in a
 * frame `frameHeight` canvas units high at `zoom`.
 */
export function bandRowsFor(frameHeight: number, zoom: number, cell: number): number {
  const shown = frameHeight / zoom + REPEAT_MARGIN;
  return Math.max(1, Math.ceil(shown / periodUnits(1, cell)));
}

export interface TrailerLandConfig extends Omit<FieldLayoutConfig, 'seed' | 'rows' | 'roadWidth'> {
  seed: string;
  /** Rows of tiles in one period. */
  bandRows: number;
  /** Canvas units a cell. */
  cell: number;
}

export interface TrailerLand extends Land {
  /** Rows of tiles in one period. */
  bandRows: number;
  /** One period on the lattice: `bandRows × TRAILER_STEP`. */
  period: Coord;
  /** One period down the screen, in canvas units. */
  periodUnits: number;
  /** The tile in any column and row, for the tests: `tilesIn` gives the band's only. */
  tileAt(column: number, row: number): LandTile;
}

/**
 * Land that repeats every `bandRows` rows of tiles. Row `r` holds the plans of
 * row `r mod bandRows`, shifted `r × TRAILER_STEP.x` cells along: so it is the
 * band's row moved on by whole periods. Each column has its own seed, so the
 * land does not repeat across the flight. The tile at the origin is the plan
 * of the bare seed, as in `land.ts`.
 */
export function createTrailerLand({
  seed,
  cols,
  bandRows,
  cell,
  ...options
}: TrailerLandConfig): TrailerLand {
  const rows = TRAILER_ROWS;
  const stepX = cols + ROAD_WIDTH;
  const stepY = TRAILER_STEP.y;
  const tiles = new Map<string, LandTile>();
  const bandRow = (row: number) => ((row % bandRows) + bandRows) % bandRows;

  const makeTile = (column: number, row: number): LandTile => {
    const plan = bandRow(row);
    const tileSeed = column === 0 && plan === 0 ? seed : `${seed}/${column},${plan}`;
    const layout = createFieldLayout({
      ...options,
      seed: tileSeed,
      cols,
      rows,
      roadWidth: ROAD_WIDTH,
    });
    const borders: Way[] = [
      { kind: 'road', along: 'y', x: cols, y: 0, w: ROAD_WIDTH, h: rows },
      { kind: 'road', along: 'x', x: 0, y: rows, w: stepX, h: ROAD_WIDTH },
    ];
    return {
      seed: tileSeed,
      x: column * stepX + row * TRAILER_STEP.x,
      y: row * stepY,
      layout: { ...layout, ways: [...layout.ways, ...borders] },
    };
  };

  const tileAt = (column: number, row: number): LandTile => {
    const key = `${column},${row}`;
    const tile = tiles.get(key) ?? makeTile(column, row);
    // Put back last, so the first is always the one unused for longest.
    tiles.delete(key);
    tiles.set(key, tile);
    if (tiles.size > MAX_TILES) tiles.delete([...tiles.keys()][0]);
    return tile;
  };

  return {
    bandRows,
    period: { x: bandRows * TRAILER_STEP.x, y: bandRows * TRAILER_STEP.y },
    periodUnits: periodUnits(bandRows, cell),
    tileAt,
    tilesIn: ({ x, y, w, h }) => {
      const found: LandTile[] = [];
      const top = Math.max(0, Math.floor(y / stepY));
      for (let row = top; row < bandRows && row * stepY < y + h; row++) {
        const shift = row * TRAILER_STEP.x;
        const first = Math.floor((x - shift) / stepX);
        for (let column = first; column * stepX + shift < x + w; column++) {
          found.push(tileAt(column, row));
        }
      }
      return found;
    },
  };
}

/**
 * Which copies of the band, each moved down `k` periods, reach into lattice
 * rows `top` to `bottom` (the frame's, at the band's own place), with `reach`
 * cells to spare for what overhangs a tile: plants, shadows, lines. Ascending.
 */
export function bandCopies(top: number, bottom: number, bandCells: number, reach: number): number[] {
  const first = Math.ceil((top - bandCells - reach) / bandCells);
  const last = Math.floor((bottom + reach) / bandCells);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
}

/** Where the trailer's camera is at a turn of its loop, and how it draws. */
export interface Flight {
  /** Where the land's origin falls on the frame, in whole device pixels. */
  origin: Pt;
  /** The zoom drawn: the view's, rounded so that a period is `step` units on the frame. */
  zoom: number;
  /** One period on the frame, in canvas units: a whole number. */
  step: number;
}

/**
 * The flight at `turn` loops from the start (any real number; each whole turn
 * is one period on): the middle of the frame goes straight up the screen at a
 * constant speed, over the user's own centre half-way through each loop, at
 * the user's zoom rounded so that a period is a whole number of canvas units
 * (a change of a part in a few thousand at most). With a whole-number pixel
 * ratio a period is then whole device pixels, and the snapped origin one loop
 * on is exactly one period lower.
 */
export function trailerFlight(
  view: View,
  frame: Pt,
  turn: number,
  period: number,
  pixelRatio: number,
): Flight {
  const step = Math.max(1, Math.round(view.zoom * period));
  const zoom = step / period;
  const start = viewOrigin({ pan: { x: view.pan.x, y: view.pan.y + period / 2 }, zoom }, frame);
  const snap = (v: number) => Math.round(v * pixelRatio) / pixelRatio;
  return { origin: { x: snap(start.x), y: snap(start.y + turn * step) }, zoom, step };
}

/**
 * The trailer's clock from the run's playhead (0 to 1 over `runSeconds`): how
 * many loops have gone by, unwrapped, so the camera keeps flying on.
 */
export const trailerTurn = (playhead: number, runSeconds: number) =>
  (playhead * runSeconds) / TRAILER_SECONDS;

/** The share of the current loop, 0 to 1: the mist's clock, and the tractors'. */
export const loopShare = (turn: number) => turn - Math.floor(turn);

/**
 * The title's opacity in trailer mode: on for the whole loop at full strength
 * if the title is on, whatever the glide's timing would say.
 */
export const trailerTitleOpacity = (title: boolean) => (title ? 1 : 0);

/**
 * What turning trailer mode on changes, kept to put back when it goes off:
 * every camera, drift, title and mist setting as it was. It turns the title on.
 */
export function enterTrailer<Camera extends { title: boolean }, Mist extends object>(
  camera: Camera,
  mist: Mist,
): { camera: Camera; mist: Mist } {
  const saved = { camera: { ...camera }, mist: { ...mist } };
  camera.title = true;
  return saved;
}

/** Puts back what `enterTrailer` saved. */
export function leaveTrailer<Camera extends object, Mist extends object>(
  camera: Camera,
  mist: Mist,
  saved: { camera: Camera; mist: Mist },
) {
  Object.assign(camera, saved.camera);
  Object.assign(mist, saved.mist);
}

/**
 * How the trailer flies. `slow` (the default) flies at the pace of the 60 s
 * glide over the ordinary land and loops by a dip through mist: near the end
 * of the loop the mist rises until the land is hidden, the camera cuts back to
 * the lead-in to the first frame under it, and the mist clears again before
 * the loop ends (`slowFrame`). `seamless` is the fast loop above: one period of
 * repeating land a loop, pixel for pixel, no dip.
 */
export type TrailerPace = 'slow' | 'seamless';
export const TRAILER_PACES: TrailerPace[] = ['slow', 'seamless'];
export const DEFAULT_PACE: TrailerPace = 'slow';

/** The glide whose pace `slow` keeps: its loop, at its default pan amount (1). */
export const GLIDE_PACE_SECONDS = 60;
/**
 * The glide's flight at `GLIDE_PACE_SECONDS`, in land units a second: at pan
 * amount 1 its middle flies the pan's whole span, from `PAN_REACH × LAND.y`
 * (`fields.ts`, 2 × 1080) below the centre to as far above, once a loop. On the
 * frame that is this times the zoom, in both formats (the land is laid out on
 * the square in each). The glide's zoom path changes its speed on the frame,
 * not on the land; `slow` keeps the land speed at the trailer's one zoom.
 */
export const SLOW_SPEED = (2 * 2 * 1080) / GLIDE_PACE_SECONDS;

/**
 * The slow loop's dip through mist, in seconds: the mist rises over
 * `DIP_RISE`, covers everything for `DIP_HOLD` with the cut half-way through,
 * and clears over `DIP_CLEAR`, done exactly as the loop ends, so its first
 * frame is clear land.
 */
export const DIP_RISE = 1;
export const DIP_HOLD = 0.25;
export const DIP_CLEAR = 1;
/** When the mist starts to rise. */
export const DIP_START = TRAILER_SECONDS - DIP_CLEAR - DIP_HOLD - DIP_RISE;
/** When the camera cuts back to the lead-in, under the full mist. */
export const DIP_CUT = DIP_START + DIP_RISE + DIP_HOLD / 2;
/** How far before the first frame the lead-in starts: the flight's time just after the cut. */
export const LEAD_IN = TRAILER_SECONDS - DIP_CUT;

/** Smoothstep: 0 to 1 over 0 to 1, flat at both ends. */
const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/**
 * How far the mist has risen over its usual self `seconds` into a loop (0 up
 * to `TRAILER_SECONDS`): 0 until `DIP_START`, eased up to 1 (every square
 * lit, solid) over the rise, 1 through the hold, eased back to 0 by the end.
 */
export function dipAt(seconds: number): number {
  const rise = ease((seconds - DIP_START) / DIP_RISE);
  const clear = ease((seconds - (TRAILER_SECONDS - DIP_CLEAR)) / DIP_CLEAR);
  return rise - clear;
}

/** A slow frame: the one picture's time along the flight, and the dip over it. */
export interface SlowFrame {
  /** Seconds along the flight: from `-LEAD_IN` (the lead-in, after the cut) up to `DIP_CUT`. */
  at: number;
  /** How far the mist has risen: 0 to 1 (`dipAt`). */
  dip: number;
}

/**
 * The slow frame at `turn` loops: one picture, the flight at its time in the
 * loop until the cut and after it the flight `TRAILER_SECONDS` earlier (the
 * lead-in to the loop's first frame), under the mist's dip. The flight keeps
 * its speed across the cut, and at the end of the loop it is at 0 again with
 * the mist cleared: the first frame.
 */
export function slowFrame(turn: number): SlowFrame {
  // To the nanosecond, so a clock a rounding error short of a loop is its start.
  const rounded = Math.round(loopShare(turn) * TRAILER_SECONDS * 1e9) / 1e9;
  const seconds = rounded < TRAILER_SECONDS ? rounded : 0;
  return {
    at: seconds < DIP_CUT ? seconds : seconds - TRAILER_SECONDS,
    dip: dipAt(seconds),
  };
}

/**
 * The slow flight's view `at` seconds along it: the middle goes straight up the
 * screen at `SLOW_SPEED`, over the user's own centre half-way through the loop,
 * at the user's zoom. Defined for any time, the lead-in before 0 included.
 */
export function slowView(view: View, at: number): View {
  return {
    pan: { x: view.pan.x, y: view.pan.y + SLOW_SPEED * (TRAILER_SECONDS / 2 - at) },
    zoom: view.zoom,
  };
}

/**
 * The flight's own clock, in seconds from the start of the lead-in: never
 * below 0, so the tractors (which start again when the run's playhead wraps)
 * and the mist's wind move on without a jump from the lead-in into the loop.
 * At the cut it jumps back a loop, under the full mist.
 */
export const slowClock = (at: number) => at + LEAD_IN;

/**
 * The time along the flight whose land to build `ahead` seconds after `at` in
 * the loop: past the cut that is the lead-in, which shows next.
 */
export function slowAhead(at: number, ahead: number): number {
  const next = at + ahead;
  return next < DIP_CUT ? next : next - TRAILER_SECONDS;
}
