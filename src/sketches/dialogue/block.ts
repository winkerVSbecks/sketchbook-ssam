// One block of Walter Leblanc's "Torsions" print, as varun.ca/writing/torsions drew it: the top
// stays put, the bottom turns by up to 180 degrees, and the twist climbs from the bottom as it
// goes. Every height is a turned rectangle, as in the row of circles under the print.

/** Across the page, and out of it towards the viewer. */
export type Point = [x: number, z: number];

export type Block = {
  /** Centre, in block widths. */
  x: number;
  /** 0 hangs flat, 1 is half a turn at the bottom. */
  twist: number;
};

/** How thick a block is for its width. */
export const THICK = 0.145;

/** The turn at a height: 0 at the top, `down` runs to 1 at the bottom. */
export const turnAt = (twist: number, down: number) => Math.PI * Math.max(0, down - (1 - twist));

/** The corners of the section: front left, front right, back right, back left. */
export function section(x: number, turn: number): [Point, Point, Point, Point] {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, v: number): Point => [x + u * c + v * s, -u * s + v * c];
  const [w, d] = [0.5, THICK / 2];
  return [at(-w, d), at(w, d), at(w, -d), at(-w, -d)];
}

export type Side = 'front' | 'back' | 'edge';

/** The sides the viewer can see at this turn, each from its left end to its right end. */
export function visible([fl, fr, br, bl]: Point[], turn: number): [Side, Point, Point][] {
  const seen: [Side, Point, Point][] = [];
  if (Math.sin(turn) > 1e-6) seen.push(['edge', bl, fl]);
  if (Math.cos(turn) > 1e-6) seen.push(['front', fl, fr]);
  else if (Math.cos(turn) < -1e-6) seen.push(['back', br, bl]);
  return seen;
}

/** Where a section's shadow falls on the line from `a` to `b`, as shares of that line. */
export function shadowOn(
  corners: Point[],
  [lx, lz]: Point,
  a: Point,
  b: Point,
): [number, number] | null {
  let [from, to] = [Infinity, -Infinity];
  const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
  const add = (share: number) => {
    from = Math.min(from, share);
    to = Math.max(to, share);
  };
  /** How far a point stands out from the line, on the lamp's side when it matches the lamp's sign. */
  const off = ([x, z]: Point) => (z - a[1]) * ex - (x - a[0]) * ez;
  const lamp = off([lx, lz]);
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % corners.length];
    const [here, next] = [off(p) / lamp, off(q) / lamp];
    // Only what stands between the lamp and the line casts a shadow on it.
    if (here >= 0 && here < 1) {
      const t = 1 / (1 - here);
      const [x, z] = [lx + (p[0] - lx) * t, lz + (p[1] - lz) * t];
      add(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez));
    }
    if (here * next < 0) {
      const t = here / (here - next);
      const [x, z] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      add(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez));
    }
  });
  [from, to] = [Math.max(0, from), Math.min(1, to)];
  return from < to ? [from, to] : null;
}

/**
 * Where a tube of light is at least `level` bright on the line from `a` to `b`, as shares of that
 * line. It is 1 straight under a tube one block away, and falls with distance and with slant.
 */
export function brightOn([lx, lz]: Point, a: Point, b: Point, level: number): [number, number] | null {
  const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(ex, ez);
  const [qx, qz] = [lx - a[0], lz - a[1]];
  const above = (qz * ex - qx * ez) / long;
  const half = above / level - above * above;
  if (above <= 0 || half <= 0) return null;
  const foot = (qx * ex + qz * ez) / long;
  const from = Math.max(0, (foot - Math.sqrt(half)) / long);
  const to = Math.min(1, (foot + Math.sqrt(half)) / long);
  return from < to ? [from, to] : null;
}
