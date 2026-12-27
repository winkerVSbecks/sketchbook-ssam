import { contour, solveEddies, solveStream } from '../src/sketches/wind/stream';
import type { Raster } from '../src/sketches/wind/stream';

// Smoke test for the lines of wind in src/sketches/wind/stream.ts, on a small square of air.

let failed = false;
function check(name: string, ok: boolean) {
  console.log(`${ok ? 'ok' : 'FAIL'}  ${name}`);
  if (!ok) failed = true;
}

const raster: Raster = { count: 81, step: 2, start: 0 };
const { count, step } = raster;
const levels = Array.from({ length: 21 }, (_, i) => (i - 10) * 6 + 3);
const near = (a: number, b: number, off: number) => Math.abs(a - b) < off;

const angle = 0.4;
const open = solveStream(raster, angle, {});
const straight = levels.flatMap((level) => contour(open, raster, level));
check(
  'open air blows straight, the way it is told',
  straight.length > 10 &&
    straight.every((line) => {
      const [[ax, ay], [bx, by]] = [line[0], line[line.length - 1]];
      return near(Math.tan(Math.atan2(by - ay, bx - ax)), Math.tan(angle), 0.01);
    }),
);

const isWall = (i: number) => {
  const [column, row] = [i % count, Math.floor(i / count)];
  return column > 30 && column < 50 && row > 25 && row < 50;
};
const inWall = ([x, y]: [number, number]) =>
  x > 31 * step && x < 49 * step && y > 26 * step && y < 49 * step;
const around = solveStream(raster, 0, { isWall });
const split = levels.flatMap((level) => contour(around, raster, level));
check(
  'the wall has a height of 0',
  around.every((value, i) => !isWall(i) || near(value, 0, 1e-9)),
);
check(
  'no line enters the wall',
  split.every((line) => !line.some(inWall)),
);
check(
  'every line goes from edge to edge',
  split.every((line) =>
    [line[0], line[line.length - 1]].every((end) =>
      end.some((v) => near(v, 0, 1e-6) || near(v, (count - 1) * step, 1e-6)),
    ),
  ),
);
// Beside the wall, the wind that was in its way has to pass as well.
const speedAt = (row: number) => around[(row + 1) * count + 40] - around[row * count + 40];
check('lines crowd beside the wall', speedAt(24) > step * 1.2 && speedAt(51) > step * 1.2);

const eddy = solveEddies(raster, { isWall: (i) => !isWall(i), spinAt: () => 0.1 });
const loops = contour(eddy, raster, Math.max(...eddy) / 2);
check(
  'air caught in a block goes round it',
  loops.length === 1 &&
    loops[0][0].every((v, i) => near(v, loops[0][loops[0].length - 1][i], 1e-9)),
);

if (failed) process.exit(1);
