/**
 * A wall that is drawn on one band at a time, and the plans that decide what comes next. Each plan
 * is a generator: abandoning one means never asking it for another band.
 *
 * It knows nothing of ssam or the DOM, so it can run on any 2d canvas.
 */

export type Vec2 = [number, number];

/** A stretch of one colour, laid along its points. */
export interface Piece {
  points: Vec2[];
  colour: string;
  width: number;
  /** Nothing is painted outside this polygon. */
  clip?: Vec2[];
}

/** One broken band: its pieces are laid one after another. */
export type Band = Piece[];

export type Plan = Iterator<Band>;

export interface Dice {
  range(min: number, max: number): number;
  shuffle<T>(list: T[]): T[];
}

/** The six colours Varun gave Wall Drawing 1113 in also-solving-sol, 2020. */
export const COLOURS = ['#F6D602', '#FB6007', '#E4120C', '#6E60C0', '#1DAE41', '#0D7CE7'];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: Vec2, b: Vec2, t: number): Vec2 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
const distance = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Even breaks, each nudged, so no two bands break in the same places. */
const breaks = (count: number, nudge: number, dice: Dice) =>
  Array.from({ length: count + 1 }, (_, i) =>
    i === 0 || i === count ? i / count : i / count + dice.range(-nudge, nudge),
  );

/**
 * Wall Drawing 1113, "On a wall, a triangle within a rectangle, each with broken bands of color",
 * as also-solving-sol solved it: 38 upright bands, then 24 along each side of the triangle, and
 * every band broken into all six colours.
 */
export function* solution1113(width: number, height: number, dice: Dice): Plan {
  const broken = (a: Vec2, b: Vec2, thickness: number, clip?: Vec2[]): Band => {
    const at = breaks(COLOURS.length, 0.1, dice);
    return dice.shuffle(COLOURS).map((colour, i) => ({
      points: [mix(a, b, at[i]), mix(a, b, at[i + 1])],
      colour,
      width: thickness + 0.6,
      clip,
    }));
  };

  const upright = 38;
  const pitch = width / upright;
  for (let i = 0; i < upright; i++) {
    const x = (i + 0.5) * pitch;
    yield broken([x, 0], [x, height], pitch);
  }

  const alongside = 24;
  const corners: Vec2[] = [
    [0, height],
    [width / 2, 0],
    [width, height],
  ];
  const centre: Vec2 = [width / 2, (height * 2) / 3];
  for (let side = 0; side < 3; side++) {
    const a = corners[side];
    const b = corners[(side + 1) % 3];
    const length = distance(a, b);
    // Points into the triangle, whose corners go clockwise.
    const inward: Vec2 = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const depth = (centre[0] - a[0]) * inward[0] + (centre[1] - a[1]) * inward[1];
    const thickness = depth / alongside;
    for (let i = 0; i < alongside; i++) {
      const off = (i + 0.5) * thickness;
      const move = ([x, y]: Vec2): Vec2 => [x + inward[0] * off, y + inward[1] * off];
      yield broken(move(a), move(b), thickness, [a, b, centre]);
    }
  }
}

/** The hand's own line: evenly spaced points, with the tremble of the sensor taken out. */
export function steady(points: Vec2[], step: number): Vec2[] {
  let line = points;
  for (let pass = 0; pass < 3 && line.length > 2; pass++) {
    line = line.map((p, i) =>
      i === 0 || i === line.length - 1 ? p : mix(p, mix(line[i - 1], line[i + 1], 0.5), 0.5),
    );
  }
  return evenly(line, step);
}

function evenly(line: Vec2[], step: number): Vec2[] {
  const even: Vec2[] = [line[0]];
  let left = step;
  for (let i = 1; i < line.length; i++) {
    let from = line[i - 1];
    let length = distance(from, line[i]);
    while (length >= left) {
      from = mix(from, line[i], left / length);
      even.push(from);
      length -= left;
      left = step;
    }
    left -= length;
  }
  return even;
}

/** Every point at one distance from a line, as unbroken runs. A single point gives a circle. */
export function contour(line: Vec2[], off: number, step: number): Vec2[][] {
  const last = line.length - 1;
  const headings = line.map((_, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(last, i + 1)]];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  const around: Vec2[] = [];
  const put = (i: number, angle: number) =>
    around.push([line[i][0] + Math.cos(angle) * off, line[i][1] + Math.sin(angle) * off]);
  /** Turns about a point. Outer corners open up with distance, and need filling in. */
  const turn = (i: number, from: number, by: number) => {
    const count = Math.max(1, Math.ceil((Math.abs(by) * off) / step));
    for (let k = 0; k <= count; k++) put(i, from + (by * k) / count);
  };
  const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

  const quarter = Math.PI / 2;
  for (let i = 0; i < last; i++)
    turn(i, headings[i] - quarter, wrap(headings[i + 1] - headings[i]));
  turn(last, headings[last] - quarter, Math.PI);
  for (let i = last; i > 0; i--)
    turn(i, headings[i] + quarter, wrap(headings[i - 1] - headings[i]));
  turn(0, headings[0] + quarter, Math.PI);

  // Whatever has come too close to another part of the line belongs to a nearer band.
  const near = (off - step * 0.35) ** 2;
  const runs: Vec2[][] = [];
  let run: Vec2[] = [];
  for (const p of around) {
    if (line.some(([x, y]) => (x - p[0]) ** 2 + (y - p[1]) ** 2 < near)) continue;
    if (run.length > 0 && distance(run[run.length - 1], p) > step * 5) {
      runs.push(run);
      run = [];
    }
    run.push(p);
  }
  if (run.length > 1) runs.push(run);
  return runs.filter((r) => r.length > 1);
}

/** A loop starts wherever it likes, or the bands of a circle would all break at the top. */
function unseamed(run: Vec2[], gap: number, dice: Dice): Vec2[] {
  if (distance(run[0], run[run.length - 1]) > gap) return run;
  const from = Math.floor(dice.range(0, run.length));
  return [...run.slice(from), ...run.slice(0, from + 1)];
}

export interface Whim {
  /** What the hand drew. */
  line: Vec2[];
  /** Thickness of a band. */
  thickness: number;
  colours: string[];
  /** How often a stretch is left out, so that the abandoned plans show. */
  holes: number;
}

/** Broken bands that follow the hand's line instead of the wall, each one further out. */
export function* following(
  { line, thickness, colours, holes }: Whim,
  [width, height]: Vec2,
  dice: Dice,
): Plan {
  const step = Math.max(6, thickness / 4);
  const hand = steady(line, step);
  const inside = ([x, y]: Vec2) =>
    x > -thickness && y > -thickness && x < width + thickness && y < height + thickness;

  for (let k = 0; ; k++) {
    const band: Band = [];
    let previous = '';
    let room = false;
    for (const whole of contour(hand, (k + 0.5) * thickness, step)) {
      // Points bunch up on the inside of a bend, and would make short, hooked pieces there.
      const run = evenly(unseamed(whole, step * 5, dice), step);
      for (let i = 0; i < run.length - 1; ) {
        const count = Math.max(2, Math.round((thickness * dice.range(2, 11)) / step));
        const points = run.slice(i, i + count + 1).filter(inside);
        i += count;
        if (points.length < 2) continue;
        room = true;
        const colour = dice.shuffle(colours.filter((c) => c !== previous))[0];
        previous = colour;
        // The first band is the hand's own, and stays whole.
        if (k > 0 && dice.range(0, 1) < holes) continue;
        band.push({ points, colour, width: thickness + 0.6 });
      }
    }
    // The wall has run out.
    if (!room) return;
    yield band;
  }
}

/** Paints a band as far as it has got, and takes it up again from there. */
export function createWall(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
) {
  let plan: Plan | undefined;
  let band: Band = [];
  let piece = 0;
  /** The point reached on the current piece, and how far on from it. */
  let at = 0;
  let along = 0;

  const paint = ({ points, colour, width, clip }: Piece, path: Vec2[]) => {
    context.save();
    if (clip) {
      context.beginPath();
      clip.forEach(([x, y]) => context.lineTo(x, y));
      context.clip();
    }
    context.strokeStyle = colour;
    context.lineWidth = width;
    context.lineCap = 'butt';
    context.lineJoin = points.length > 2 ? 'round' : 'miter';
    context.beginPath();
    // A point on top of the last one would round off the end of the piece.
    path.forEach((p, i) => (i === 0 || distance(path[i - 1], p) > 0.01) && context.lineTo(...p));
    context.stroke();
    context.restore();
  };

  return {
    /** Drops the plan in the middle of whatever it was doing. */
    begin(next?: Plan) {
      plan = next;
      band = [];
      piece = at = along = 0;
    },
    /** Whether there is a plan and it has more to do. */
    get working() {
      return plan !== undefined;
    },
    /** Lays this much more of the plan, measured along the bands. */
    lay(length: number) {
      while (plan && length > 0) {
        if (piece >= band.length) {
          const next = plan.next();
          if (next.done) return this.begin();
          band = next.value;
          piece = at = along = 0;
          continue;
        }
        const current = band[piece];
        const { points } = current;
        const from = mix(points[at], points[at + 1], along);
        // Starts a little early: ends that only just meet leave a hairline.
        const path: Vec2[] = [at > 0 ? points[at - 1] : points[0], from];
        while (length > 0 && at < points.length - 1) {
          const whole = distance(points[at], points[at + 1]);
          const left = whole * (1 - along);
          if (left > length) {
            along += length / whole;
            length = 0;
            path.push(mix(points[at], points[at + 1], along));
          } else {
            length -= left;
            at++;
            along = 0;
            path.push(points[at]);
          }
        }
        paint(current, path);
        if (at >= points.length - 1) {
          piece++;
          at = along = 0;
        }
      }
    },
  };
}
