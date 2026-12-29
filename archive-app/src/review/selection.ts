/**
 * Selecting several renders on the contact sheet, and starring them: the rules, without the DOM.
 * Names are filenames; every function returns a new set and leaves the ones it is given alone.
 */

export type Names = ReadonlySet<string>;
export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };

/** The rectangle between two corners, whichever way it was dragged. */
export const boxBetween = (a: Point, b: Point): Box => ({
  left: Math.min(a.x, b.x),
  top: Math.min(a.y, b.y),
  right: Math.max(a.x, b.x),
  bottom: Math.max(a.y, b.y),
});

/** The indexes of the cells a rectangle touches, edges included. */
export function touchedCells(cells: readonly Box[], box: Box): number[] {
  const touched: number[] = [];
  cells.forEach((cell, i) => {
    const across = cell.left <= box.right && cell.right >= box.left;
    const down = cell.top <= box.bottom && cell.bottom >= box.top;
    if (across && down) touched.push(i);
  });
  return touched;
}

/** How far to scroll in one frame: nothing until `edge` px from an end, then faster beyond it. */
export function edgeScroll(y: number, height: number, edge: number, max: number): number {
  const into = y < edge ? y - edge : y > height - edge ? y - (height - edge) : 0;
  return Math.max(-1, Math.min(1, into / edge)) * max;
}

export const withNames = (selected: Names, names: Iterable<string>): Set<string> =>
  new Set([...selected, ...names]);

export function withToggled(selected: Names, name: string): Set<string> {
  const next = new Set(selected);
  if (!next.delete(name)) next.add(name);
  return next;
}

/** A run being extended from the keyboard: `result` is `base` plus everything `from`…`to`. */
export type Run = { base: Names; from: string; to: string; result: Names };

/**
 * Moves the end of a run to `to`, so going back gives up what going on took. The run starts afresh
 * at the current render once either it or the selection has changed some other way.
 */
export function extendRun(
  order: readonly string[],
  run: Run | null,
  selected: Names,
  current: string,
  to: string,
): Run {
  const going = run !== null && run.to === current && run.result === selected;
  const { base, from } = going ? run : { base: selected, from: current };
  const [a, b] = [order.indexOf(from), order.indexOf(to)].sort((x, y) => x - y) as [number, number];
  return { base, from, to, result: withNames(base, order.slice(a, b + 1)) };
}

/** Whether starring these stars them all (any is unstarred) or unstars them all. */
export const shouldStar = (names: Iterable<string>, keepers: Names): boolean =>
  [...names].some((name) => !keepers.has(name));

/** One star action, over one render or many, that the server has not answered yet. */
export type StarChange = { names: readonly string[]; kept: boolean };

/**
 * The stars to show: those saved, then every waiting change in order. A change that fails is
 * dropped from the list, which takes back exactly what it did and nothing a later one did.
 */
export function starred(saved: Names, waiting: readonly StarChange[]): Set<string> {
  const next = new Set(saved);
  for (const { names, kept } of waiting) {
    for (const name of names) {
      if (kept) next.add(name);
      else next.delete(name);
    }
  }
  return next;
}
