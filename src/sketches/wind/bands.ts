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
/** Shortest piece of street worth laying, in units. */
const SHORTEST_STREET = 6;

export type BandOptions = {
  size: number;
  /** Clear space around every band. */
  gap: number;
  /** Clear space a band needs where it starts. More than `gap` lets it squeeze by others later. */
  apart?: number;
  /** Also draw where the air came from, so that a band runs through its start. */
  upwind?: boolean;
  /** Ground outside the frame. */
  margin: number;
  /** Whether a band may cover a place. Everywhere inside the frame, by default. */
  isOpen?: (at: Vec2) => boolean;
  /** Clear space beside places that aren't open. As beside a band, by default. */
  edge?: number;
  /** The wind at a place and an hour, in units an hour. */
  wind: (at: Vec2, hour: number) => Vec2;
};

export function createBands(options: BandOptions) {
  const { size, gap, margin, wind, apart = gap, upwind = false, isOpen, edge } = options;
  const side = Math.ceil(size * DETAIL);
  const taken = new Uint8Array(side * side);
  const closed = edge === undefined ? taken : new Uint8Array(side * side);
  if (isOpen) {
    for (let i = 0; i < closed.length; i++) {
      if (!isOpen([(i % side) / DETAIL, Math.floor(i / side) / DETAIL])) closed[i] = 1;
    }
  }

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

  /** As `across`, but only until a place fails the test. This runs too often to list the places. */
  function isAll(
    { at, angle }: Step,
    half: number,
    ahead: number,
    test: (x: number, y: number) => boolean,
  ) {
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const count = Math.max(1, Math.ceil(half * 2 * DETAIL));
    for (let i = 0; i <= count; i++) {
      const offset = -half + (i / count) * half * 2;
      if (!test(at[0] + dx * ahead - dy * offset, at[1] + dy * ahead + dx * offset)) return false;
    }
    return true;
  }

  const isOpenAt = (x: number, y: number) =>
    !closed[Math.floor(y * DETAIL) * side + Math.floor(x * DETAIL)];

  const hasRoom = (step: Step, half: number, ahead: number) =>
    isAll(step, half + gap, ahead, isFree);

  /** Whether closed ground is far enough off, `way` a step's direction or against it. */
  const isClear = (step: Step, half: number, way: 1 | -1) =>
    edge === undefined || isAll(step, half + edge, edge * way, isOpenAt);

  type Trip = {
    from: Vec2;
    width: number;
    hours: number;
    startHour: number;
    /** 1 to go with the wind, -1 to go back to where it came from. */
    way: 1 | -1;
    /** The band's path the other way, which it must not meet either. */
    behind?: Step[];
  };

  /** Follows the wind from a place, until its hours are up or it has no more room. */
  function follow({ from, width, hours, startHour, way, behind = [] }: Trip): Step[] {
    const half = width / 2;
    const steps: Step[] = [];
    const reach = width + gap;
    const recent = Math.ceil((reach * 1.6) / STRIDE);
    /** Whether a place is too near a path, between two of its steps. */
    const meets = ([x, y]: Vec2, path: Step[], first: number, end: number) => {
      for (let i = first; i < end;) {
        const [px, py] = path[i].at;
        const spare = Math.hypot(px - x, py - y) - (reach + STRIDE);
        if (spare < 0) return true;
        // Each step comes at most a stride closer, so the ones before that can't be too near.
        i += Math.max(1, Math.floor(spare / STRIDE));
      }
      return false;
    };
    let at = from;
    let hour = startHour;
    while (Math.abs(hour - startHour) < hours) {
      const [vx, vy] = wind(at, hour).map((v) => v * way);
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
      }
      if (!hasRoom(step, half, gap) || !isClear(step, half, 1)) break;
      // Its own path, once it has had room to come round.
      const count = steps.length;
      if (meets(at, steps, 0, count - recent)) break;
      if (meets(at, behind, Math.max(0, recent - count), behind.length)) break;
      steps.push(step);
      at = [at[0] + (vx / speed) * STRIDE, at[1] + (vy / speed) * STRIDE];
      hour += (way * STRIDE) / speed;
    }
    return steps;
  }

  /** Lets the wind carry a band from a place, if there is room to start there. */
  function grow(from: Vec2, width: number, hours: number, startHour: number): Band | undefined {
    const [vx, vy] = wind(from, startHour);
    const start: Step = { at: from, angle: Math.atan2(vy, vx), hour: startHour };
    for (let back = -apart; back < 0; back += STRIDE) {
      if (!hasRoom(start, width / 2 + apart - gap, back)) return;
    }
    if (!isClear(start, width / 2, -1)) return;
    const trip = { from, width, hours, startHour };
    const ahead = follow({ ...trip, way: 1 });
    if (!upwind || !ahead.length) return { width, steps: ahead };
    const behind = follow({ ...trip, way: -1, behind: ahead })
      .slice(1)
      .reverse()
      .map((step) => ({ ...step, angle: step.angle + Math.PI }));
    return { width, steps: [...behind, ...ahead] };
  }

  /** Takes the ground a band covers. */
  function lay({ width, steps }: Band) {
    for (const step of steps) {
      for (const [x, y] of across(step, width / 2, 0)) {
        taken[Math.floor(y * DETAIL) * side + Math.floor(x * DETAIL)] = 1;
      }
    }
  }

  /** Lays bands along a street, broken wherever something, or the street itself, is in the way. */
  function layStreet(points: Vec2[], width: number, shortest: number): Band[] {
    const bands: Band[] = [];
    // The latest steps are too close to the end of the street for it to steer clear of them.
    const recent = Math.ceil(((width + gap) * 1.6) / STRIDE);
    const enough = Math.max(shortest, (width + gap) / 2) / STRIDE;
    let steps: Step[] = [];
    let done = 0;
    const layUpTo = (end: number) => {
      if (steps.length < enough || end <= done) return;
      lay({ width, steps: steps.slice(done, end) });
      done = end;
    };
    const finish = () => {
      layUpTo(steps.length);
      if (steps.length >= enough) bands.push({ width, steps });
      steps = [];
      done = 0;
    };
    points.slice(1).forEach(([bx, by], i) => {
      const [ax, ay] = points[i];
      const count = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / STRIDE));
      const angle = Math.atan2(by - ay, bx - ax);
      for (let j = 0; j < count; j++) {
        const at: Vec2 = [ax + ((bx - ax) * j) / count, ay + ((by - ay) * j) / count];
        const step: Step = { at, angle, hour: 0 };
        const starts = steps.length > 0 || hasRoom(step, width / 2, -gap);
        if (starts && hasRoom(step, width / 2, gap)) {
          steps.push(step);
          layUpTo(steps.length - recent);
        } else if (steps.length) finish();
      }
    });
    finish();
    return bands;
  }

  return { grow, lay, layStreet };
}

/** The bands that start on one grid: its spacing in units, and the widths to pick from. */
export type Pass = { spacing: number; widths: number[] };

export type Street = { points: Vec2[]; width: number };

export type FillOptions = BandOptions & {
  /** Laid before any band sets off, in this order. */
  streets?: Street[];
  /** Coarse grids first. A finer one fills the ground that is left. */
  passes: Pass[];
  /** Shortest band to lay, in units. Each grid is gone over once for every length. */
  lengths: number[];
  startHour: number;
  /** Most hours the wind carries a band. */
  hours: number;
  /** Start each band right beside one that is laid, for even gaps, before the grids fill the rest. */
  even?: boolean;
};

/** Units between the places along a band where another might start beside it. */
const BESIDE = 12;

/** Starts a band at every point of each grid that has room for one. The rest is up to the wind. */
export function fillWithBands(fill: FillOptions) {
  const { passes, lengths, startHour, hours, streets = [], even = false, ...options } = fill;
  const { size, margin } = options;
  const { grow, lay, layStreet } = createBands(options);
  const paved = streets.flatMap(({ points, width }) => layStreet(points, width, SHORTEST_STREET));
  const laid: Band[] = [];
  if (even) {
    const { gap, apart = gap } = options;
    const width = () => Random.pick(passes[0].widths) as number;
    const first = grow([size / 2, size / 2], width(), hours, startHour);
    if (first) {
      lay(first);
      laid.push(first);
    }
    for (const length of lengths) {
      // Goes on over the bands that are laid on the way.
      for (const beside of laid) {
        for (let i = 0; i < beside.steps.length; i += BESIDE / STRIDE) {
          const { at, angle } = beside.steps[i];
          for (const side of [1, -1]) {
            const next = width();
            // A little over, as the raster rounds places to its cells.
            const off = side * (beside.width / 2 + apart + next / 2 + 1 / DETAIL);
            const from: Vec2 = [at[0] - Math.sin(angle) * off, at[1] + Math.cos(angle) * off];
            const band = grow(from, next, hours, startHour);
            if (!band || band.steps.length * STRIDE < length) continue;
            lay(band);
            laid.push(band);
          }
        }
      }
    }
  }
  for (const { spacing, widths } of passes) {
    const count = Math.round((size - margin * 2) / spacing);
    const place = (i: number) => margin + (i + 0.5) * spacing;
    const points = Array.from({ length: count * count }, (_, i): Vec2 => [
      place(i % count),
      place(Math.floor(i / count)),
    ]);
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
  return { streets: paved, bands: laid };
}
