import wind from './wind.json';

// The wind over Toronto, hour by hour, at any place on the canvas. See scripts/toronto-wind.py.

export type Vec2 = [number, number];

const days = wind.days as Record<string, number[][]>;
const HOUR = 3600;

export const dates = Object.keys(days).sort().reverse();

/**
 * The wind on one day as canvas units an hour, at true scale: `metres` is how much of the city one
 * unit covers, and the middle of the canvas is the middle of the city.
 */
export function createWind(date: string, size: number, metres: number) {
  const hours = days[date];
  const { step, count } = wind;
  const middle = (count - 1) / 2;
  const scale = HOUR / 10 / metres;
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

  /** One hour's samples, blended between the four around a place. */
  function sample(samples: number[], column: number, row: number): Vec2 {
    const [c, r] = [Math.min(count - 2, Math.floor(column)), Math.min(count - 2, Math.floor(row))];
    const [fx, fy] = [column - c, row - r];
    const at = (dc: number, dr: number, axis: number) =>
      samples[((r + dr) * count + c + dc) * 2 + axis];
    const blend = (axis: number) =>
      (at(0, 0, axis) * (1 - fx) + at(1, 0, axis) * fx) * (1 - fy) +
      (at(0, 1, axis) * (1 - fx) + at(1, 1, axis) * fx) * fy;
    return [blend(0), blend(1)];
  }

  return ([x, y]: Vec2, hour: number): Vec2 => {
    const column = clamp(((x - size / 2) * metres) / step + middle, count - 1);
    const row = clamp(((y - size / 2) * metres) / step + middle, count - 1);
    const h = Math.min(hours.length - 2, Math.floor(hour));
    const t = Math.min(1, hour - h);
    const [now, next] = [sample(hours[h], column, row), sample(hours[h + 1], column, row)];
    return [0, 1].map((i) => (now[i] * (1 - t) + next[i] * t) * scale) as Vec2;
  };
}
