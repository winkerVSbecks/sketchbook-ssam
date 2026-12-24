/**
 * Fills traced shapes from the palettes in taste.js, draws them and names them.
 *
 * @typedef {import('./detect.js').Shape} Shape
 * @typedef {import('./detect.js').Border} Border
 * @typedef {{ shapes: Shape[], borders: Border[] }} Traced
 * @typedef {{ palette: string[], fills: string[] }} Painting  fills run parallel to shapes
 */
import { rgbToOklab } from './flatten.js';
import { CSS_COLOURS, FORMS, PALETTES } from './taste.js';

// ---------------------------------------------------------------- colour

/** A source with no colour stronger than this is greyscale, and matches on lightness alone. */
const GREY = 0.03;
/** A strip this wide under each border closes the seam that antialiasing would leave. */
const SEAM = 2;

function labOf(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return rgbToOklab(r, g, b);
}

/** Every way to use all the colours with no two neighbours alike, as colour indexes. */
function arrangements(shapes, colours) {
  const found = [];
  const picks = [];
  const next = () => {
    const i = picks.length;
    if (i === shapes.length) {
      if (new Set(picks).size === colours) found.push([...picks]);
      return;
    }
    for (let c = 0; c < colours; c++) {
      if (shapes[i].neighbours.some((n) => n < i && picks[n] === c)) continue;
      picks.push(c);
      next();
      picks.pop();
    }
  };
  next();
  return found;
}

/** Spreads values over 0 to 1, so light and dark compare by order and not by amount. */
function stretch(values) {
  const low = Math.min(...values);
  const range = Math.max(...values) - low;
  return values.map((v) => (range ? (v - low) / range : 0.5));
}

/** How far a set of fills is from the source, weighted by area. */
export function paletteDistance(parts, fills) {
  const grey = parts.every(({ lab }) => Math.hypot(lab[1], lab[2]) < GREY);
  return parts.reduce((sum, { area, lab }, i) => {
    const [L, a, b] = [0, 1, 2].map((c) => lab[c] - fills[i][c]);
    return sum + area * (grey ? Math.abs(L) : Math.hypot(L, a, b));
  }, 0);
}

/**
 * Every palette that can fill the shapes, closest to the source first.
 * @param {Traced} composition
 * @returns {Painting[]}
 */
export function rankPaintings({ shapes }) {
  const parts = shapes.map((s) => ({ area: s.area, lab: labOf(s.sourceColour) }));
  const light = stretch(parts.map((p) => p.lab[0]));
  const ways = { 2: arrangements(shapes, 2), 3: arrangements(shapes, 3) };

  return PALETTES.flatMap((palette, order) => {
    const labs = palette.map((name) => labOf(CSS_COLOURS[name].hex));
    const lightness = stretch(labs.map((lab) => lab[0]));
    let best = null;
    let least = Infinity;
    for (const way of ways[palette.length]) {
      const cost = way.reduce(
        (sum, c, i) => sum + parts[i].area * (light[i] - lightness[c]) ** 2,
        0,
      );
      if (cost < least) [best, least] = [way, cost];
    }
    if (!best) return [];
    const distance = paletteDistance(
      parts,
      best.map((c) => labs[c]),
    );
    return [{ palette, fills: best.map((c) => palette[c]), distance, order }];
  })
    .sort((a, b) => a.distance - b.distance || a.order - b.order)
    .map(({ palette, fills }) => ({ palette, fills }));
}

// ---------------------------------------------------------------- drawing

/**
 * @param {Traced} composition
 * @param {Painting} painting
 * @param {{ width?: number, height?: number, visible?: number }} [options]
 *   visible: how many shapes are filled, smallest first
 */
export function toSVG({ shapes, borders }, { fills }, options = {}) {
  const { width = 1280, height = 720, visible = shapes.length } = options;
  const first = shapes.length - visible;
  const parts = [];
  if (first <= 0) parts.push(`<rect width="1280" height="720" fill="${fills[0]}"/>`);
  for (let i = Math.max(0, first); i < shapes.length; i++) {
    parts.push(`<path d="${shapes[i].path}" fill="${fills[i]}"/>`);
    // A shape runs a hair under its smaller neighbours, which are drawn over it.
    for (const border of borders) {
      if (Math.min(...border.shapes) !== i) continue;
      parts.push(
        `<path d="${border.path}" fill="none" stroke="${fills[i]}" stroke-width="${SEAM}"/>`,
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="${width}" height="${height}">${parts.join('')}</svg>`;
}

// ---------------------------------------------------------------- naming

/** How closely a circle's arcs must agree, as a share of its radius. */
const ROUND = 0.04;
const CURVE_SHARE = 0.25;
const DIAGONAL_SHARE = 0.3;
const STRAIGHT_SHARE = 0.75;
/** A diagonal is at least this many degrees off level and off upright. */
const OFF_AXIS = 10;
const BAND_THICKNESS = 0.35;
const OPPOSITE = [
  ['left', 'right'],
  ['top', 'bottom'],
];

const lengthOf = (edges) => edges.reduce((sum, e) => sum + e.length, 0);

function isCircle({ edges }) {
  if (!edges.every((e) => e.kind === 'arc')) return false;
  const [{ r, centre }] = edges;
  return edges.every(
    (e) =>
      Math.abs(e.r - r) <= r * ROUND &&
      Math.hypot(e.centre[0] - centre[0], e.centre[1] - centre[1]) <= r * ROUND,
  );
}

function isDiagonal({ kind, from, to }) {
  if (kind !== 'line') return false;
  const dx = Math.abs(to[0] - from[0]);
  const dy = Math.abs(to[1] - from[1]);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return angle >= OFF_AXIS && angle <= 90 - OFF_AXIS;
}

/** The key in FORMS of the first form that fits a shape. */
function kindOf(shape) {
  if (isCircle(shape)) return 'disc';
  const edges = shape.edges.filter((e) => !e.onFrame);
  const whole = lengthOf(edges) || 1;
  const share = (test) => lengthOf(edges.filter(test)) / whole;
  if (share((e) => e.kind === 'arc') >= CURVE_SHARE) return 'curve';
  if (share(isDiagonal) >= DIAGONAL_SHARE) return 'diagonal';
  const { touches, area } = shape;
  const spans = OPPOSITE.some((sides) => sides.every((side) => touches.includes(side)));
  // Across a whole side, share of the area is thickness.
  if (spans && area < BAND_THICKNESS) return 'band';
  if (touches.length === 2 && !spans) return 'corner';
  return share((e) => e.kind === 'line') >= STRAIGHT_SHARE ? 'panel' : 'form';
}

/** @param {Shape} shape */
export const formOf = (shape) => FORMS[kindOf(shape)];

/**
 * The main form and its colour, then the other colours from largest to smallest.
 * @param {Traced} composition
 * @param {Painting} painting
 */
export function titleOf({ shapes }, { fills }) {
  const rows = Object.keys(FORMS);
  const kinds = shapes.map(kindOf);
  // The largest shape is the background, which never names the piece.
  let main = 1;
  for (let i = 2; i < shapes.length; i++) {
    if (rows.indexOf(kinds[i]) < rows.indexOf(kinds[main])) main = i;
  }
  const discs = kinds.filter((kind, i) => i > 0 && kind === 'disc').length;
  const form = FORMS[discs >= 3 ? 'discs' : kinds[main]];

  const areas = new Map();
  shapes.forEach((s, i) => areas.set(fills[i], (areas.get(fills[i]) ?? 0) + s.area));
  areas.delete(fills[main]);
  const others = [...areas].sort((a, b) => b[1] - a[1]).map(([name]) => CSS_COLOURS[name].words);
  return `${CSS_COLOURS[fills[main]].words} ${form} with ${others.join(' and ')}`;
}

const NUMERALS = [
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

function numeral(n) {
  let out = '';
  for (const [value, letters] of NUMERALS) {
    for (; n >= value; n -= value) out += letters;
  }
  return out;
}

/** Numbers repeated titles. The same key always gets the same name back. */
export function createNamer() {
  const names = new Map();
  const counts = new Map();
  return (key, title) => {
    if (!names.has(key)) {
      const count = (counts.get(title) ?? 0) + 1;
      counts.set(title, count);
      names.set(key, count === 1 ? title : `${title} ${numeral(count)}`);
    }
    return names.get(key);
  };
}

export const fileNameOf = (title) => title.toLowerCase().replaceAll(' ', '-');
