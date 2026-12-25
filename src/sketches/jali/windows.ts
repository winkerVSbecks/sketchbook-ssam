/**
 * Window shapes for the jali sketches, all of them openings found in Mughal buildings.
 *
 * A shape is only an outline, in any units: x from the middle, y up from the foot. ./truchet and
 * ./screen turn it into a frame in canvas px, ./pointillist and ./pointillist-sun into a screen
 * in a room. `addWindowControls` gives each of them the same controls.
 *
 * Not a sketch: it exports no `sketch`, so the gallery and archive skip it.
 */
import { extrudedFrame } from '../differential-growth/window-frame';
import type { WindowFrame } from '../differential-growth/window-frame';

type Vec2 = [number, number];

/** Shapes by the name the panel gives them. */
export const windowShapes = {
  /** The arch these sketches started with. */
  pointed: 'pointed',
  /** Tight curves at the shoulders, then long flat ones to the point: gateways and tomb niches. */
  'four-centred': 'fourCentred',
  /** A four-centred arch cut into scallops, the signature of Shah Jahan's palaces. */
  cusped: 'cusped',
  /** The sides turn back on themselves and rise to a tip, like the outline of an onion dome. */
  ogee: 'ogee',
  /** The drooping eave of a Bengali hut, borrowed for pavilions such as the Naulakha. */
  bangla: 'bangla',
  /** The plain upright panel of most real jalis, as at Salim Chishti's tomb. */
  panel: 'panel',
} as const;

export type WindowShape = (typeof windowShapes)[keyof typeof windowShapes];

export interface WindowConfig {
  shape: WindowShape;
  /** Scallops round a cusped arch. An odd number, so that one of them holds the point. */
  cusps: number;
}

export const defaultWindow: WindowConfig = { shape: 'pointed', cusps: 9 };

/** Where the pointed arch leaves its sides, and what its curves pull towards, as shares of the height. */
interface PointedArch {
  spring: number;
  bend: number;
}

const POINTED: PointedArch = { spring: 0.6875, bend: 0.775 };

function bezier(a: Vec2, b: Vec2, c: Vec2, d: Vec2, steps = 48): Vec2[] {
  return Array.from({ length: steps + 1 }, (_, i): Vec2 => {
    const t = i / steps;
    const s = 1 - t;
    const [wa, wb, wc, wd] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
    return [
      wa * a[0] + wb * b[0] + wc * c[0] + wd * d[0],
      wa * a[1] + wb * b[1] + wc * c[1] + wd * d[1],
    ];
  });
}

const mirror = (half: Vec2[]): Vec2[] => half.map(([x, y]): Vec2 => [-x, y]).reverse();

// Each head below is its right half only, from the spring (y = 0) to the point (x = 0), for an
// opening that reaches `a` to each side.

/** A quarter-turn or so of a small circle, then a long shallow curve to the point. */
function fourCentred(a: number): Vec2[] {
  const r = a * 0.6;
  const turn = Math.PI / 4;
  const haunch = Array.from({ length: 17 }, (_, i): Vec2 => {
    const t = (i / 16) * turn;
    return [a - r + Math.cos(t) * r, Math.sin(t) * r];
  });
  const [x, y] = haunch[haunch.length - 1];
  // Leaves the circle in the direction it was going, so the two curves meet without a corner.
  const pull = x * 0.3;
  const rise: Vec2[] = bezier([x, y], [x - pull, y + pull], [x * 0.36, a * 0.88], [0, a * 1.04]);
  return [...haunch, ...rise.slice(1)];
}

// Tips stay blunt enough that a thick frame's outer edge meets close above them.
function ogee(a: number): Vec2[] {
  return bezier([a, 0], [a, a * 0.95], [a * 0.27, a * 0.82], [0, a * 1.26]);
}

function bangla(a: number): Vec2[] {
  return bezier([a, 0], [a * 0.8, a * 0.42], [a * 0.42, a * 0.62], [0, a * 0.62]);
}

/** Points spaced evenly along a line, `count` steps from end to end. */
function divide(line: Vec2[], count: number): Vec2[] {
  const lengths = line.slice(1).map(([x, y], i) => Math.hypot(x - line[i][0], y - line[i][1]));
  const total = lengths.reduce((sum, l) => sum + l, 0);
  return Array.from({ length: count + 1 }, (_, n): Vec2 => {
    let left = (n / count) * total;
    let i = 0;
    while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
    const t = Math.min(1, left / lengths[i]);
    const [[ax, ay], [bx, by]] = [line[i], line[i + 1]];
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  });
}

/** How far a scallop swells beyond the line between its two cusps, as a share of that line. */
const SWELL = 0.36;

/** The circular arc from p to q that swells out to the right of the way there. */
function scallop(p: Vec2, q: Vec2): Vec2[] {
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
  const chord = Math.hypot(dx, dy);
  const out = chord * SWELL;
  const radius = (chord * chord) / 4 / (2 * out) + out / 2;
  const [nx, ny] = [dy / chord, -dx / chord];
  const back = radius - out;
  const [cx, cy] = [(p[0] + q[0]) / 2 - nx * back, (p[1] + q[1]) / 2 - ny * back];
  const from = Math.atan2(p[1] - cy, p[0] - cx);
  const sweep = 2 * Math.asin(Math.min(1, chord / 2 / radius));
  return Array.from({ length: 17 }, (_, i): Vec2 => {
    const t = from + (i / 16) * sweep;
    return [cx + Math.cos(t) * radius, cy + Math.sin(t) * radius];
  });
}

function cusped(a: number, cusps: number): Vec2[] {
  const base = (reach: number) => {
    const half = fourCentred(reach);
    return divide([...half, ...mirror(half).slice(1)], cusps);
  };
  // Draw the line of cusps far enough in that the scallops swell out to the full width.
  const unit = base(1).slice(0, 2).flatMap((p, i, pair) => (i ? [] : scallop(p, pair[1])));
  const points = base(a / Math.max(...unit.map(([x]) => x)));
  const sides = points.slice(0, (cusps - 1) / 2);
  const last = points[sides.length];
  // The middle one is an ogee of its own, so the arch still comes to a point.
  const wide = last[0];
  const tip = bezier(
    last,
    [wide * 1.45, last[1] + wide * 0.75],
    [wide * 0.45, last[1] + wide * 0.8],
    [0, last[1] + wide * 1.45],
    24,
  );
  const scallops = sides.map((p, i) => scallop(p, points[i + 1]));
  // The first starts at its widest, so the side of the window runs straight up into it.
  const first = scallops[0];
  const widest = first.reduce((best, [x], i) => (x > first[best][0] ? i : best), 0);
  scallops[0] = [[a, first[widest][1]], ...first.slice(widest + 1)];
  return [...scallops.flat(), ...tip];
}

/**
 * The outline of an opening `w` wide and `h` tall, from its right foot over the top to its left
 * foot. Every shape fills the same box, so any of them can stand in for another.
 */
export function windowOutline(
  { shape, cusps }: WindowConfig,
  w: number,
  h: number,
  pointed: PointedArch = POINTED,
): Vec2[] {
  const a = w / 2;
  const corner: Vec2 = [a, h * pointed.bend];
  const heads: Record<WindowShape, () => Vec2[]> = {
    pointed: () => bezier([a, h * pointed.spring], corner, corner, [0, h]),
    fourCentred: () => fourCentred(a),
    cusped: () => cusped(a, cusps),
    ogee: () => ogee(a),
    bangla: () => bangla(a),
    panel: () => [[a, 0], [0, 0]],
  };
  const head = heads[shape]();
  // Stand the head on sides just tall enough for its point to reach the top.
  const lift = h - head[head.length - 1][1];
  const right: Vec2[] = [[a, 0], ...head.map(([x, y]): Vec2 => [x, y + lift])];
  return [...right, ...mirror(right).slice(1)];
}

export function outlinePath(points: Vec2[]): Path2D {
  const path = new Path2D();
  points.forEach(([x, y]) => path.lineTo(x, y));
  path.closePath();
  return path;
}

/** The window as a thick-edged frame with depth, in canvas px, where `./truchet` put its arch. */
export function jaliFrame(config: WindowConfig, width: number, height: number): WindowFrame {
  const [w, h] = [width * 0.5, height * 0.8];
  // Shifted left by half the depth, to sit centred.
  const x = width * 0.25 - width * 0.023;
  const y = height * 0.1;
  const outline = windowOutline(config, w, h).map(([px, py]): Vec2 => [x + w / 2 + px, y + h - py]);
  return extrudedFrame(outlinePath(outline), { x, y, w, h }, width);
}

/** The shape and its scallops on a panel. Scallops only show for the shape that has them. */
export function addWindowControls(pane: any, config: WindowConfig, onChange: () => void): void {
  const folder = pane.addFolder({ title: 'window' });
  const shape = folder.addBinding(config, 'shape', { options: windowShapes });
  const cusps = folder.addBinding(config, 'cusps', {
    options: { 5: 5, 7: 7, 9: 9, 11: 11, 13: 13 },
  });
  const showCusps = () => {
    cusps.hidden = config.shape !== 'cusped';
  };
  showCusps();
  shape.on('change', showCusps);
  folder.on('change', onChange);
}
