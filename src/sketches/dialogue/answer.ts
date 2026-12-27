import { section, shadowOn, turnAt, type Block, type Point } from './block';

// Who answers whom. The lamp is an upright tube in front of the row. Outward from it, every block
// turns by how much of the lamp it can see, and once turned it stands in the way of the next.

const SAMPLES = 24;

/** Twist for blocks standing at `xs`, with the lamp at `lamp`. `reach` is how far it carries. */
export function answer(xs: number[], lamp: Point, reach: number): number[] {
  const twists = xs.map(() => 0);
  const order = xs
    .map((_, i) => i)
    .sort((i, j) => Math.abs(xs[i] - lamp[0]) - Math.abs(xs[j] - lamp[0]));
  order.forEach((i, rank) => {
    const x = xs[i];
    const nearer = order.slice(0, rank).filter((j) => (xs[j] - lamp[0]) * (x - lamp[0]) > 0);
    let seen = 0;
    for (let k = 0; k < SAMPLES; k++) {
      const down = (k + 0.5) / SAMPLES;
      const dark = nearer
        .flatMap((j) => {
          const other = section(xs[j], turnAt(twists[j], down));
          const shadow = shadowOn(other, lamp, [x - 0.5, 0], [x + 0.5, 0]);
          return shadow ? [shadow] : [];
        })
        .sort((a, b) => a[0] - b[0]);
      let light = 1;
      let upTo = 0;
      for (const [from, to] of dark) {
        light -= Math.max(0, to - Math.max(from, upTo));
        upTo = Math.max(upTo, to);
      }
      seen += light / SAMPLES;
    }
    twists[i] = seen / (1 + ((x - lamp[0]) / reach) ** 2);
  });
  return twists;
}

/** Blocks have weight: the mean of their answers to the lamp's last few places. */
export function slowAnswer(xs: number[], lamps: Point[], reach: number): Block[] {
  const all = lamps.map((lamp) => answer(xs, lamp, reach));
  return xs.map((x, i) => ({ x, twist: all.reduce((sum, t) => sum + t[i], 0) / all.length }));
}
