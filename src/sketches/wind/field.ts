import wind from './wind.json';

// The wind over Toronto, hour by hour, at any place on the canvas. See scripts/toronto-wind.py.

export type Vec2 = [number, number];

const days = wind.days as Record<string, number[][]>;
const HOUR = 3600;

export const dates = Object.keys(days).sort().reverse();

export type View = {
  size: number;
  /** Metres of the city that one unit covers. */
  metres: number;
  /** What the middle of the canvas shows, in metres across and down from the middle of the city. */
  middle?: Vec2;
  /** Degrees anticlockwise from north of the direction that is up. */
  turn?: number;
};

/** The wind on one day as canvas units an hour, at the scale of the view. */
export function createWind(
  date: string,
  { size, metres, middle: [mx, my] = [0, 0], turn = 0 }: View,
) {
  const hours = days[date];
  const { step, count } = wind;
  const centre = (count - 1) / 2;
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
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
    const [across, down] = [(x - size / 2) * metres + mx, (y - size / 2) * metres + my];
    const column = clamp((across * cos + down * sin) / step + centre, count - 1);
    const row = clamp((down * cos - across * sin) / step + centre, count - 1);
    const h = clamp(Math.floor(hour), hours.length - 2);
    const t = clamp(hour - h, 1);
    const [now, next] = [sample(hours[h], column, row), sample(hours[h + 1], column, row)];
    const [east, south] = [0, 1].map((i) => (now[i] * (1 - t) + next[i] * t) * scale);
    return [east * cos - south * sin, south * cos + east * sin];
  };
}
