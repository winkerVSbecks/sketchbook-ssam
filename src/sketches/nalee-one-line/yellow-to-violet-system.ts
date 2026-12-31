/**
 * The rule behind yellow-to-violet: one closed band of parallel lines over a square grid.
 *
 * Every line is one third yellow, one third blue and one third red, in that order round the loop.
 * The lines are the same, only shifted: each starts its turn `CELLS / (3 * lines)` squares after
 * the one before. So a stretch never holds more than two colours, and exactly one line changes
 * between a stretch and the next.
 */
export type Cell = [number, number];
export type Ink = 'yellow' | 'blue' | 'red';

export const GRID = 12;
export const CELLS = GRID * GRID;
export const INKS: Ink[] = ['yellow', 'blue', 'red'];

/** Seeded chance (mulberry32), so a seed is the same picture in every browser. */
export function chance(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const touching = ([ax, ay]: Cell, [bx, by]: Cell) => Math.abs(ax - bx) + Math.abs(ay - by) === 1;

/**
 * A closed loop through every square, by chance alone. It starts as a plain back-and-forth and
 * is then rewired: an end grabs a random neighbour, and the piece between them turns around
 * ("backbite"). After enough of that, the first time the two ends meet, the loop is shut.
 * The square nearest the middle comes first: that is where the yellow goes.
 */
export function closedLoop(seed: number): Cell[] {
  const random = chance(seed);
  let path: Cell[] = Array.from({ length: CELLS }, (_, i) => {
    const y = Math.floor(i / GRID);
    return [y % 2 ? GRID - 1 - (i % GRID) : i % GRID, y];
  });

  for (let i = 0; i < CELLS * 40 || !touching(path[0], path[CELLS - 1]); i++) {
    if (random() < 0.5) path.reverse();
    const end = path[CELLS - 1];
    const options: number[] = [];
    for (let j = 0; j < CELLS - 2; j++) if (touching(path[j], end)) options.push(j);
    const grab = options[Math.floor(random() * options.length)];
    path = [...path.slice(0, grab + 1), ...path.slice(grab + 1).reverse()];
  }

  const middle = path.findIndex(([x, y]) => x === GRID / 2 && y === GRID / 2);
  return [...path.slice(middle), ...path.slice(0, middle)];
}

/**
 * The order in which the lines take their turn: always the one farthest from those already
 * changed (the bits of its number, reversed), so the two colours stay evenly mixed.
 */
export function turnOrder(lines: number): number[] {
  const bits = Math.round(Math.log2(lines));
  return Array.from({ length: lines }, (_, line) => {
    let rank = 0;
    for (let b = 0; b < bits; b++) if (line & (1 << b)) rank |= 1 << (bits - 1 - b);
    return rank;
  });
}

/** Squares from one line's turn to the next. */
export const stretch = (lines: number) => CELLS / (3 * lines);

/**
 * Where a line leaves yellow, in squares round the loop. Always on the edge between two squares,
 * where the band runs straight, so no line changes colour on a corner.
 */
export const turnsAt = (rank: number, lines: number) => rank * stretch(lines) + 1.5;

/** The ink of a line at a place on the loop. Square 0 is in the solid yellow. */
export function inkAt(at: number, rank: number, lines: number): Ink {
  const past = (((at - turnsAt(rank, lines)) % CELLS) + CELLS) % CELLS;
  return INKS[(Math.floor(past / (CELLS / 3)) + 1) % 3];
}
