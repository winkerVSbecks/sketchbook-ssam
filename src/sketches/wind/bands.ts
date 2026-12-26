import Random from 'canvas-sketch-util/random';
import type { Vec2 } from './field';

// Bands that never touch. A raster remembers the ground every band covers. A new one grows from its
// start a small step at a time, and stops where its next step, with a gap around it, would reach
// ground that is taken, by another band or by itself.

/** One step of a band: where its middle is, which way it is heading, and the hour it got there. */
export type Step = { at: Vec2; angle: number; hour: number };
export type Band = { width: number; steps: Step[] };

/** Raster cells per unit. */
const DETAIL = 2;
/** Units between the steps of a band. */
export const STRIDE = 0.5;

export type BandOptions = {
  size: number;
  /** Clear space around every band. */
  gap: number;
  /** Ground outside the frame. */
  margin: number;
  /** The wind at a place and an hour, in units an hour. */
  wind: (at: Vec2, hour: number) => Vec2;
};

export function createBands({ size, gap, margin, wind }: BandOptions) {
  const side = Math.ceil(size * DETAIL);
  const taken = new Uint8Array(side * side);

  const isFree = (x: number, y: number) => {
    if (x < margin || y < margin || x > size - margin || y > size - margin) return false;
    return !taken[Math.floor(y * DETAIL) * side + Math.floor(x * DETAIL)];
  };

  /** Every place on a line across a band, `ahead` of a step. */
  function across({ at, angle }: Step, half: number, ahead: number): Vec2[] {
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const count = Math.max(1, Math.ceil(half * 2 * DETAIL));
    return Array.from({ length: count + 1 }, (_, i) => {
      const offset = -half + (i / count) * half * 2;
      return [at[0] + dx * ahead - dy * offset, at[1] + dy * ahead + dx * offset];
    });
  }

  const hasRoom = (step: Step, half: number, ahead: number) =>
    across(step, half + gap, ahead).every(([x, y]) => isFree(x, y));

  /** Lets the wind carry a band from a place, until its hours are up or it has no more room. */
  function grow(from: Vec2, width: number, hours: number, startHour: number): Band | undefined {
    const half = width / 2;
    const steps: Step[] = [];
    let at = from;
    let hour = startHour;
    while (hour < startHour + hours) {
      const [vx, vy] = wind(at, hour);
      const speed = Math.hypot(vx, vy);
      // Air this slow has stopped.
      if (speed < 2) break;
      const step: Step = { at, angle: Math.atan2(vy, vx), hour };
      const last = steps[steps.length - 1];
      if (last) {
        // A turn tighter than the band is wide would fold it over itself.
        const change = step.angle - last.angle;
        const turn = Math.abs(Math.atan2(Math.sin(change), Math.cos(change)));
        if (turn * (half + gap) > STRIDE) break;
      } else {
        for (let back = -gap; back < 0; back += STRIDE) if (!hasRoom(step, half, back)) return;
      }
      if (!hasRoom(step, half, gap)) break;
      // Its own path, once it has had room to come round.
      const reach = width + gap;
      const recent = Math.ceil((reach * 1.6) / STRIDE);
      const meetsItself = steps.some(
        ({ at: [x, y] }, i) =>
          i < steps.length - recent && Math.hypot(x - at[0], y - at[1]) < reach + STRIDE,
      );
      if (meetsItself) break;
      steps.push(step);
      at = [at[0] + (vx / speed) * STRIDE, at[1] + (vy / speed) * STRIDE];
      hour += STRIDE / speed;
    }
    return { width, steps };
  }

  /** Takes the ground a band covers. */
  function lay({ width, steps }: Band) {
    for (const step of steps) {
      for (const [x, y] of across(step, width / 2, 0)) {
        taken[Math.floor(y * DETAIL) * side + Math.floor(x * DETAIL)] = 1;
      }
    }
  }

  return { grow, lay };
}

/** The bands that start on one grid: its spacing in units, and the widths to pick from. */
export type Pass = { spacing: number; widths: number[] };

export type FillOptions = BandOptions & {
  /** Coarse grids first. A finer one fills the ground that is left. */
  passes: Pass[];
  /** Shortest band to lay, in units. Each grid is gone over once for every length. */
  lengths: number[];
  startHour: number;
  /** Most hours the wind carries a band. */
  hours: number;
};

/** Starts a band at every point of each grid that has room for one. The rest is up to the wind. */
export function fillWithBands({ passes, lengths, startHour, hours, ...options }: FillOptions) {
  const { size, margin } = options;
  const { grow, lay } = createBands(options);
  const laid: Band[] = [];
  for (const { spacing, widths } of passes) {
    const count = Math.round((size - margin * 2) / spacing);
    const place = (i: number) => margin + (i + 0.5) * spacing;
    const points = Array.from(
      { length: count * count },
      (_, i): Vec2 => [place(i % count), place(Math.floor(i / count))],
    );
    let waiting = (Random.shuffle(points) as Vec2[]).map((from) => ({
      from,
      width: Random.pick(widths) as number,
    }));
    // The long ones first, while there is still room for them.
    for (const length of lengths) {
      waiting = waiting.filter(({ from, width }) => {
        const band = grow(from, width, hours, startHour);
        if (!band) return false;
        if (band.steps.length * STRIDE < Math.max(length, width * 1.5)) return true;
        lay(band);
        laid.push(band);
        return false;
      });
    }
  }
  return laid;
}
