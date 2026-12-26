import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { cuspPalette } from '../../colors/cusphanger';
import city from './streets.json';

// After Kazuo Nakamura's Topological Series. Most of Toronto follows one grid, so its straight
// streets are the grid here, and only streets that leave it are drawn. Each is a real crescent,
// ravine road or ramp, simplified to a few circular arcs. Streets keep their true positions
// and relative sizes. The strip on the right is the same streets pulled straight, one after
// another, with a rung wherever one arc meets the next.
//
// Streets © OpenStreetMap contributors (ODbL), via Overture Maps. See scripts/toronto-streets.py.

/** Seeds of the versions worth keeping. */
const saved = {
  hook: '29',
  arch: '30',
  tangle: '31',
  moon: '32',
};

const config = {
  /** Set to a seed, such as `saved.hook`, to redraw that version. Empty draws a new one. */
  seed: '',
  columns: 31,
  rows: 27,
  /** Everything below is in grid cells. */
  marginTop: 1,
  marginLeft: 1.8,
  /** Dark band between the grid and the strip, and the strip itself. */
  gap: 1.6,
  strip: 1.3,
  /** Clear cells between the streets and the edge of the grid. */
  clear: 3,
  /** Width of a street. */
  band: 1.25,
  gridLine: 0.055,
  streetLine: 0.13,
  /** Shortest arc worth drawing. */
  shortest: 2.2,
  /** Most streets on one grid. */
  streets: 3,
};

type Vec2 = [number, number];
type Arc = { from: Vec2; to: Vec2; bulge: number };
type Street = { name: string; arcs: Arc[]; box: Box };
type Box = { x0: number; y0: number; x1: number; y1: number };

const seed = config.seed || Random.getRandomSeed();
Random.setSeed(seed);

const palette = cuspPalette({ count: 2 });

/** Angle an arc sweeps, positive for clockwise. */
const sweep = ({ bulge }: Arc) => 4 * Math.atan(bulge);
const chord = ({ from, to }: Arc) => Math.hypot(to[0] - from[0], to[1] - from[1]);
const isStraight = (arc: Arc) => Math.abs(arc.bulge) < 0.02;

function circle(arc: Arc): { centre: Vec2; radius: number; start: number } {
  const { from, to, bulge } = arc;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const k = (bulge * bulge - 1) / (4 * bulge);
  const centre: Vec2 = [(from[0] + to[0]) / 2 + dy * k, (from[1] + to[1]) / 2 - dx * k];
  return {
    centre,
    radius: (chord(arc) * (1 + bulge * bulge)) / (4 * Math.abs(bulge)),
    start: Math.atan2(from[1] - centre[1], from[0] - centre[0]),
  };
}

const lengthOf = (arc: Arc) =>
  isStraight(arc) ? chord(arc) : circle(arc).radius * Math.abs(sweep(arc));

/** `steps` + 1 points spread evenly along the arc. */
function resample(arc: Arc, steps: number): Vec2[] {
  const at = Array.from({ length: steps + 1 }, (_, i) => i / steps);
  const { from, to } = arc;
  if (isStraight(arc)) {
    return at.map((t) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
  }
  const { centre, radius, start } = circle(arc);
  return at.map((t) => {
    const a = start + sweep(arc) * t;
    return [centre[0] + radius * Math.cos(a), centre[1] + radius * Math.sin(a)];
  });
}

/** Direction of travel at the start or end of the arc. */
function direction(arc: Arc, end: 'from' | 'to'): number {
  const along = Math.atan2(arc.to[1] - arc.from[1], arc.to[0] - arc.from[0]);
  return along + (end === 'from' ? -1 : 1) * (isStraight(arc) ? 0 : sweep(arc) / 2);
}

/** The arc with a length cut off each end. */
function trim(arc: Arc, before: number, after: number): Arc {
  const length = lengthOf(arc);
  const steps = 200;
  const points = resample(arc, steps);
  const from = points[Math.round((before / length) * steps)];
  const to = points[steps - Math.round((after / length) * steps)];
  const kept = 1 - (before + after) / length;
  return { from, to, bulge: Math.tan(Math.atan(arc.bulge) * kept) };
}

/**
 * Where a street has a corner, its bands would overlap. Cutting both back until only their
 * inner corners touch leaves the open wedge that Nakamura's joints have.
 */
function openJoints(arcs: Arc[]): Arc[] {
  const cutBetween = (a: Arc, b: Arc) => {
    // Zero for the loose ends of a street, unless it loops back to where it began.
    if (Math.hypot(b.from[0] - a.to[0], b.from[1] - a.to[1]) > 0.1) return 0;
    const turn = direction(b, 'from') - direction(a, 'to');
    const corner = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    const cut = (config.band / 2) * Math.tan(Math.min(corner, 2) / 2);
    return Math.min(cut, lengthOf(a) / 3, lengthOf(b) / 3);
  };
  return arcs.map((arc, i) => {
    const before = arcs[(i - 1 + arcs.length) % arcs.length];
    const after = arcs[(i + 1) % arcs.length];
    return trim(arc, cutBetween(before, arc), cutBetween(arc, after));
  });
}

function boxOf(points: Vec2[]): Box {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function parse([name, ...numbers]: (string | number)[]): Street {
  const n = numbers as number[];
  const arcs: Arc[] = [];
  for (let i = 0; i + 4 < n.length; i += 3) {
    arcs.push({ from: [n[i], n[i + 1]], bulge: n[i + 2], to: [n[i + 3], n[i + 4]] });
  }
  return { name: String(name), arcs, box: boxOf(arcs.flatMap((arc) => resample(arc, 12))) };
}

const all = city.streets.map(parse);

/** Room for the streets, in cells. */
const field = { w: config.columns - 2 * config.clear, h: config.rows - 2 * config.clear };
const span = ({ x0, y0, x1, y1 }: Box) => Math.max((x1 - x0) / field.w, (y1 - y0) / field.h);
const join = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0),
  y0: Math.min(a.y0, b.y0),
  x1: Math.max(a.x1, b.x1),
  y1: Math.max(a.y1, b.y1),
});

/** How much of `arc` runs within `reach` of `others`, 0 to 1. */
function crowding(arc: Arc, others: Arc[], reach: number): number {
  const near = others.flatMap((other) => resample(other, 40));
  const points = resample(arc, 20);
  const close = points.filter(([x, y]) => near.some(([a, b]) => Math.hypot(a - x, b - y) < reach));
  return close.length / points.length;
}

/** One street that turns a long way, and curving streets around it that are not much smaller. */
function choose(): Street[] {
  const first = Random.pick(
    all.filter(
      ({ arcs }) =>
        arcs.length > 1 && arcs.length < 5 && arcs.some((arc) => Math.abs(sweep(arc)) > 2.4),
    ),
  );
  const count = Random.rangeFloor(1, config.streets + 1);
  const chosen = [first];
  let box = first.box;
  const middle = ({ box: b }: Street): Vec2 => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const [mx, my] = middle(first);
  const away = (street: Street) => {
    const [x, y] = middle(street);
    return Math.hypot(x - mx, y - my);
  };
  const limit = span(first.box) * 1.9;
  for (const street of [...all].sort((a, b) => away(a) - away(b)).slice(1, 40)) {
    if (chosen.length === count) break;
    if (street.arcs.length > 4 || span(street.box) < span(first.box) * 0.4) continue;
    if (span(join(box, street.box)) > limit) continue;
    chosen.push(street);
    box = join(box, street.box);
  }
  return chosen;
}

/** Scales the streets to fill the field, in cells. */
function layOut(streets: Street[]): Arc[][] {
  const { x0, y0, x1, y1 } = streets.map(({ box }) => box).reduce(join);
  const scale = 1 / span({ x0, y0, x1, y1 });
  const move = ([x, y]: Vec2): Vec2 => [
    config.columns / 2 + (x - (x0 + x1) / 2) * scale,
    config.rows / 2 + (y - (y0 + y1) / 2) * scale,
  ];
  return streets.map(({ arcs }) =>
    arcs.map(({ from, to, bulge }) => ({ from: move(from), to: move(to), bulge })),
  );
}

/** Whether the arcs are long enough to read as shapes, and the streets keep clear of each other. */
const isClear = (laidOut: Arc[][]) =>
  laidOut.flat().every((arc) => lengthOf(arc) > config.shortest) &&
  laidOut.every((arcs, i) =>
    arcs.every((arc) => crowding(arc, laidOut.slice(0, i).flat(), config.band * 1.2) < 0.25),
  );

let streets = choose();
while (!isClear(layOut(streets))) streets = choose();
const arcs = layOut(streets).flatMap(openJoints);
console.log('seed:', seed, streets.map(({ name }) => name).join(', '));

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  function line([x0, y0]: Vec2, [x1, y1]: Vec2) {
    context.moveTo(x0, y0);
    context.lineTo(x1, y1);
  }

  /** Outlines the band around an arc. Where the arc is too tight for its width, the inside
   * edge shrinks to the centre and the band becomes a circle with a wedge missing. */
  function band(arc: Arc) {
    const half = config.band / 2;
    context.beginPath();
    if (isStraight(arc)) {
      const { from, to } = arc;
      const nx = (-(to[1] - from[1]) / chord(arc)) * half;
      const ny = ((to[0] - from[0]) / chord(arc)) * half;
      context.moveTo(from[0] + nx, from[1] + ny);
      context.lineTo(to[0] + nx, to[1] + ny);
      context.lineTo(to[0] - nx, to[1] - ny);
      context.lineTo(from[0] - nx, from[1] - ny);
    } else {
      const { centre, radius, start } = circle(arc);
      const end = start + sweep(arc);
      const clockwise = arc.bulge > 0;
      context.arc(...centre, radius + half, start, end, !clockwise);
      context.arc(...centre, Math.max(0, radius - half), end, start, clockwise);
    }
    context.closePath();
    context.stroke();
  }

  wrap.render = ({ width, height }: SketchProps) => {
    const { columns, rows, marginTop, marginLeft, gap, strip } = config;
    context.fillStyle = palette.bg.css;
    context.fillRect(0, 0, width, height);

    const cell = height / (rows + 2 * marginTop);
    context.save();
    context.scale(cell, cell);
    context.translate((width / cell - columns - marginLeft - gap - strip - marginTop / 2) / 2, 0);
    context.translate(marginLeft, marginTop);
    context.lineJoin = 'round';
    context.lineCap = 'square';

    context.strokeStyle = palette.tiers.mid[0].css;
    context.lineWidth = config.gridLine;
    context.beginPath();
    for (let x = 0; x <= columns; x++) line([x, 0], [x, rows]);
    for (let y = 0; y <= rows; y++) line([0, y], [columns, y]);
    context.stroke();

    context.strokeStyle = palette.tiers.high[1].css;
    context.lineWidth = config.streetLine;
    arcs.forEach(band);

    const left = columns + gap;
    const lengths = arcs.map(lengthOf);
    const total = lengths.reduce((sum, length) => sum + length, 0);
    context.beginPath();
    context.rect(left, 0, strip, rows);
    let y = 0;
    for (const length of lengths.slice(0, -1)) {
      y += (length / total) * rows;
      line([left, y], [left + strip, y]);
    }
    context.stroke();
    context.restore();
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1350, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
