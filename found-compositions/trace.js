/** Step 4: turn a region map into clean shapes that share every border exactly. */
import { oklabToHex } from './flatten.js';

const WIDTH = 1280;
const HEIGHT = 720;
/** Shapes run this far past the frame, so no sliver of it can show. */
const BLEED = 8;

const TOLERANCE = 3;
/** Points this near a corner may sit further out, so corners softened by enlarging come back sharp. */
const CORNER_SLACK = 14;
const SMOOTH_RADIUS = 4;
const CORNER_REACH = 12;
const CORNER_TURN = 0.4;
const BREAK_SPACING = 16;
const MAX_BREAKS = 90;
const CURVE_BREAKS = 40;
/** An edge shorter than this is the mark of a ragged border. */
const SHORT_EDGE = 40;
/** A border with more than about one edge per this length is fussy. */
const FUSSY_LENGTH = 220;
/** How far either side a fussy border is averaged, tried in turn until it is calm. */
const CALMING = [10, 24, 60, 120];
const SNAP = Math.sin((2 * Math.PI) / 180);
const SNAP_AREA_CHANGE = 0.05;

/** What each kind of edge costs. Lines are cheapest, so they win wherever they fit. */
const LINE_COST = 1;
const ARC_COST = 1.7;
const CURVE_COST = 2.6;
const ERROR_COST = 0.3;
const MISFIT_COST = 6;
const MIN_RADIUS = 10;
const MAX_RADIUS = 3000;
/** An arc that bows less than this is a line. */
const MIN_BOW = 3;

const NEIGHBOUR_LENGTH = 8;
const OUTSIDE = -1;
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

const round = (v) => Math.round(v * 100) / 100 + 0;

// ---------------------------------------------------------------- borders

/** Walks the lattice between pixels into chains that run from junction to junction. */
function findChains({ ids, width, height }) {
  const pixel = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x);
  const idAt = (p) => (p < 0 ? OUTSIDE : ids[p]);
  // The pixels to the left and right of the lattice edge leaving (x, y) in direction d.
  const left = (x, y, d) =>
    d === 0
      ? pixel(x, y - 1)
      : d === 1
        ? pixel(x, y)
        : d === 2
          ? pixel(x - 1, y)
          : pixel(x - 1, y - 1);
  const right = (x, y, d) =>
    d === 0
      ? pixel(x, y)
      : d === 1
        ? pixel(x - 1, y)
        : d === 2
          ? pixel(x - 1, y - 1)
          : pixel(x, y - 1);
  const isBorder = (x, y, d) => idAt(left(x, y, d)) !== idAt(right(x, y, d));

  const line = width + 1;
  const across = new Uint8Array(line * (height + 1));
  const down = new Uint8Array(line * (height + 1));
  const degree = new Uint8Array(line * (height + 1));
  for (let y = 0; y <= height; y++) {
    for (let x = 0; x <= width; x++) {
      const at = y * line + x;
      if (x < width && isBorder(x, y, 0)) {
        across[at] = 1;
        degree[at]++;
        degree[at + 1]++;
      }
      if (y < height && isBorder(x, y, 1)) {
        down[at] = 1;
        degree[at]++;
        degree[at + line]++;
      }
    }
  }
  const slot = (x, y, d) => {
    if (d === 0) return [across, y * line + x];
    if (d === 1) return [down, y * line + x];
    if (d === 2) return [across, y * line + x - 1];
    return [down, (y - 1) * line + x];
  };
  const open = (x, y, d) => {
    if ((d === 0 && x === width) || (d === 1 && y === height)) return false;
    if ((d === 2 && x === 0) || (d === 3 && y === 0)) return false;
    const [edges, i] = slot(x, y, d);
    return edges[i] === 1;
  };
  const take = (x, y, d) => {
    const [edges, i] = slot(x, y, d);
    edges[i] = 0;
  };

  const exists = (x, y, d) => {
    if ((d === 0 && x === width) || (d === 1 && y === height)) return false;
    if ((d === 2 && x === 0) || (d === 3 && y === 0)) return false;
    return isBorder(x, y, d);
  };
  const turnLeft = (x, y, d) => [(d + 3) % 4, d, (d + 1) % 4].find((way) => exists(x, y, way));

  const chains = [];
  const walk = (x, y, d) => {
    const start = y * line + x;
    const chain = {
      left: idAt(left(x, y, d)),
      right: idAt(right(x, y, d)),
      start,
      firstWay: d,
      points: [[x, y]],
      turns: [],
    };
    for (;;) {
      take(x, y, d);
      chain.points.push([x + DX[d] / 2, y + DY[d] / 2]);
      x += DX[d];
      y += DY[d];
      const at = y * line + x;
      if (degree[at] > 2 || at === start) break;
      if ((x === 0 || x === width) && (y === 0 || y === height)) chain.turns.push([x, y]);
      d = [d, (d + 1) % 4, (d + 3) % 4].find((next) => open(x, y, next));
    }
    chain.end = y * line + x;
    // At each end, the way a region's outline carries on: as far left as it can,
    // which keeps the region on its left.
    chain.nextWay = turnLeft(x, y, d);
    chain.previousWay = turnLeft(start % line, (start / line) | 0, (chain.firstWay + 2) % 4);
    chain.lastWay = (d + 2) % 4;
    chain.points.push([x, y]);
    chain.closed = chain.end === start && degree[start] === 2;
    chains.push(chain);
  };
  for (const junctions of [true, false]) {
    for (let y = 0; y <= height; y++) {
      for (let x = 0; x <= width; x++) {
        if (junctions !== degree[y * line + x] > 2) continue;
        for (let d = 0; d < 4; d++) if (open(x, y, d)) walk(x, y, d);
      }
    }
  }
  const scale = ([x, y]) => [(x * WIDTH) / width, (y * HEIGHT) / height];
  for (const c of chains) {
    c.length = c.points.length - 2;
    c.points = c.points.map(scale);
    c.turns = c.turns.map(scale);
  }
  return chains;
}

// ---------------------------------------------------------------- fitting

/** Averages out the pixel staircase. The two ends stay put unless the chain is a loop. */
function smooth(points, closed, radius) {
  const n = points.length;
  if (n < radius * 2 + 2) return points;
  let out = points;
  for (let pass = 0; pass < 2; pass++) {
    const src = out;
    out = src.map((p, i) => {
      const reach = closed ? radius : Math.min(radius, i, n - 1 - i);
      if (reach === 0) return p;
      let x = 0;
      let y = 0;
      for (let k = -reach; k <= reach; k++) {
        const q = src[closed ? (i + k + n) % n : i + k];
        x += q[0];
        y += q[1];
      }
      return [x / (reach * 2 + 1), y / (reach * 2 + 1)];
    });
  }
  return out;
}

const turnAt = (points, i, closed, reach) => {
  const n = points.length;
  const at = (k) => (closed ? points[(k + n) % n] : points[k]);
  if (!closed && (i < reach || i >= n - reach)) return 0;
  const [ax, ay] = at(i - reach);
  const [bx, by] = points[i];
  const [cx, cy] = at(i + reach);
  const a = Math.atan2(by - ay, bx - ax);
  const b = Math.atan2(cy - by, cx - bx);
  return Math.abs(((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
};

function corners(points, closed, reach) {
  const turns = points.map((_, i) => turnAt(points, i, closed, reach));
  const found = [];
  for (let i = 0; i < turns.length; i++) {
    if (turns[i] < CORNER_TURN) continue;
    let top = true;
    for (let k = -reach; k <= reach && top; k++) {
      const j = closed ? (i + k + turns.length) % turns.length : i + k;
      if (turns[j] > turns[i] || (turns[j] === turns[i] && k < 0)) top = false;
    }
    if (top) found.push(i);
  }
  return found.map((i) => ({ i, turn: turns[i] }));
}

/** Running sums that give the best line or circle through any stretch of points at once. */
function momentsOf(points) {
  const sums = Array.from({ length: 9 }, () => new Float64Array(points.length + 1));
  const [ox, oy] = points[0];
  points.forEach(([px, py], i) => {
    const x = px - ox;
    const y = py - oy;
    const z = x * x + y * y;
    [x, y, x * x, y * y, x * y, z, x * z, y * z, 1].forEach((v, k) => {
      sums[k][i + 1] = sums[k][i] + v;
    });
  });
  const out = new Float64Array(sums.length);
  // Reuses one array: read it before asking for the next stretch.
  const over = (i, j) => {
    for (let k = 0; k < out.length; k++) out[k] = sums[k][j + 1] - sums[k][i];
    return out;
  };
  return { ox, oy, over };
}

function lineOver(moments, i, j) {
  const [sx, sy, sxx, syy, sxy, , , , n] = moments.over(i, j);
  const x = sx / n;
  const y = sy / n;
  const angle = 0.5 * Math.atan2(2 * (sxy / n - x * y), sxx / n - x * x - (syy / n - y * y));
  return {
    kind: 'line',
    x: x + moments.ox,
    y: y + moments.oy,
    dx: Math.cos(angle),
    dy: Math.sin(angle),
  };
}

function circleOver(moments, i, j) {
  const [sx, sy, sxx, syy, sxy, sz, sxz, syz, n] = moments.over(i, j);
  const a = sxx - (sx * sx) / n;
  const b = sxy - (sx * sy) / n;
  const c = syy - (sy * sy) / n;
  const p = (sxz - (sx * sz) / n) / 2;
  const q = (syz - (sy * sz) / n) / 2;
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-6) return null;
  const x = (p * c - q * b) / det;
  const y = (a * q - b * p) / det;
  const r = Math.sqrt(Math.max(0, sz / n - (2 * (x * sx + y * sy)) / n + x * x + y * y));
  if (!(r >= MIN_RADIUS && r <= MAX_RADIUS)) return null;
  return { kind: 'arc', x: x + moments.ox, y: y + moments.oy, r };
}

const distanceTo = (fit, [x, y]) =>
  fit.kind === 'line'
    ? Math.abs((x - fit.x) * fit.dy - (y - fit.y) * fit.dx)
    : Math.abs(Math.hypot(x - fit.x, y - fit.y) - fit.r);

/**
 * How well a stretch follows a line or circle: null when any point strays too far.
 * `soft` holds the ends that are corners or junctions, where points may stray further.
 */
function errorOf(fit, points, i, j, density, soft) {
  const slack = Math.min(CORNER_SLACK * density, (j - i) * 0.2);
  const step = Math.max(1, Math.floor((j - i) / 48));
  let sum = 0;
  let count = 0;
  for (let k = i; k <= j; k += step) {
    const d = distanceTo(fit, points[k]);
    const nearEnd = (k - i < slack && soft.has(i)) || (j - k < slack && soft.has(j));
    if (d > (nearEnd ? CORNER_SLACK / 2 : TOLERANCE)) return null;
    if (nearEnd) continue;
    sum += d * d;
    count++;
  }
  return count ? sum / count : 0;
}

/** One cubic through a stretch, keeping its end directions. Null when it strays too far. */
function curveOver(points, i, j) {
  if (j - i < 8) return null;
  const a = points[i];
  const b = points[j];
  const reach = Math.max(3, Math.min(14, Math.floor((j - i) / 4)));
  const unit = (p, q) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  };
  const ta = unit(a, points[i + reach]);
  const tb = unit(b, points[j - reach]);
  const step = Math.max(1, Math.floor((j - i) / 40));
  const picked = [];
  for (let k = i; k <= j; k += step) picked.push(points[k]);
  const along = [0];
  for (let k = 1; k < picked.length; k++) {
    along.push(
      along[k - 1] + Math.hypot(picked[k][0] - picked[k - 1][0], picked[k][1] - picked[k - 1][1]),
    );
  }
  const whole = along.at(-1) || 1;
  const ts = along.map((l) => l / whole);
  let fit = null;
  for (let round = 0; round < 4; round++) {
    let [aa, ab, bb, ax, bx] = [0, 0, 0, 0, 0];
    picked.forEach((p, k) => {
      const t = ts[k];
      const u = 1 - t;
      const [b0, b1, b2, b3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      const rx = p[0] - (b0 + b1) * a[0] - (b2 + b3) * b[0];
      const ry = p[1] - (b0 + b1) * a[1] - (b2 + b3) * b[1];
      aa += b1 * b1;
      bb += b2 * b2;
      ab += b1 * b2 * (ta[0] * tb[0] + ta[1] * tb[1]);
      ax += b1 * (rx * ta[0] + ry * ta[1]);
      bx += b2 * (rx * tb[0] + ry * tb[1]);
    });
    const det = aa * bb - ab * ab;
    let la = det ? (ax * bb - bx * ab) / det : 0;
    let lb = det ? (aa * bx - ab * ax) / det : 0;
    if (!(la > whole * 0.02 && lb > whole * 0.02 && la < whole * 2 && lb < whole * 2))
      la = lb = whole / 3;
    const c1 = [a[0] + ta[0] * la, a[1] + ta[1] * la];
    const c2 = [b[0] + tb[0] * lb, b[1] + tb[1] * lb];
    let worst = 0;
    let sum = 0;
    // Written out in x and y: this is the busiest loop in the tracer.
    for (let k = 0; k < picked.length; k++) {
      const t = ts[k];
      const u = 1 - t;
      const [b0, b1, b2, b3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
      const ox = b0 * a[0] + b1 * c1[0] + b2 * c2[0] + b3 * b[0] - picked[k][0];
      const oy = b0 * a[1] + b1 * c1[1] + b2 * c2[1] + b3 * b[1] - picked[k][1];
      const [d0, d1, d2] = [3 * u * u, 6 * u * t, 3 * t * t];
      const sx = d0 * (c1[0] - a[0]) + d1 * (c2[0] - c1[0]) + d2 * (b[0] - c2[0]);
      const sy = d0 * (c1[1] - a[1]) + d1 * (c2[1] - c1[1]) + d2 * (b[1] - c2[1]);
      const off = ox * ox + oy * oy;
      if (off > worst) worst = off;
      sum += off;
      const slope = sx * sx + sy * sy;
      if (slope) ts[k] = Math.min(1, Math.max(0, t - (ox * sx + oy * sy) / slope));
    }
    worst = Math.sqrt(worst);
    if (!fit || worst < fit.worst)
      fit = { kind: 'curve', a, b, c1, c2, worst, error: sum / picked.length };
    // Later rounds only polish: a curve this far out will not come back.
    if (worst > TOLERANCE * 4) return null;
  }
  return fit.worst <= TOLERANCE ? fit : null;
}

/** The cheapest way to split a chain into lines, arcs and, if allowed, curves. */
function split(points, breaks, withCurves, density, soft) {
  const moments = momentsOf(points);
  const best = breaks.map(() => ({ cost: Infinity }));
  best[0] = { cost: 0 };
  for (let e = 1; e < breaks.length; e++) {
    for (let s = e - 1; s >= 0; s--) {
      if (best[s].cost + LINE_COST >= best[e].cost) continue;
      const i = breaks[s];
      const j = breaks[e];
      const offer = (cost, fit) => {
        const all = best[s].cost + cost;
        if (all < best[e].cost) best[e] = { cost: all, from: s, fit };
      };
      const line = lineOver(moments, i, j);
      const straight = errorOf(line, points, i, j, density, soft);
      if (straight !== null) offer(LINE_COST + straight * ERROR_COST, line);
      else if (s === e - 1) offer(MISFIT_COST, { ...line, misfit: true });
      if (best[s].cost + ARC_COST >= best[e].cost || j - i < 12) continue;
      const circle = circleOver(moments, i, j);
      const curved = circle && errorOf(circle, points, i, j, density, soft);
      if (circle && curved !== null) {
        const mid = points[(i + j) >> 1];
        const chord = { kind: 'line', x: points[i][0], y: points[i][1] };
        const l = Math.hypot(points[j][0] - chord.x, points[j][1] - chord.y) || 1;
        chord.dx = (points[j][0] - chord.x) / l;
        chord.dy = (points[j][1] - chord.y) / l;
        if (l < 1.5 || distanceTo(chord, mid) >= MIN_BOW) {
          offer(ARC_COST + curved * ERROR_COST, circle);
          continue;
        }
      }
      if (!withCurves || best[s].cost + CURVE_COST >= best[e].cost) continue;
      const curve = curveOver(points, i, j);
      if (curve) offer(CURVE_COST + curve.error * ERROR_COST, curve);
    }
  }
  const pieces = [];
  for (let e = breaks.length - 1; e > 0; e = best[e].from) {
    pieces.unshift({ ...best[e].fit, i: breaks[best[e].from], j: breaks[e] });
  }
  const misfits = pieces.filter((p) => p.misfit).length;
  return { pieces, misfits };
}

const lengthOf = (points) => {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return length;
};

/** Fits one border. Returns the pieces and, between them, the points where they meet. */
function fitChain(chain, density) {
  const reach = Math.max(4, Math.round(CORNER_REACH * density));
  let points = smooth(chain.points, chain.closed, Math.max(2, Math.round(SMOOTH_RADIUS * density)));
  if (chain.closed) {
    points = points.slice(0, -1);
    const whole = circleOver(momentsOf(points), 0, points.length - 1);
    if (whole && points.every((p) => distanceTo(whole, p) <= TOLERANCE)) {
      const half = points.length >> 1;
      return {
        pieces: [
          { ...whole, i: 0, j: half },
          { ...whole, i: half, j: points.length },
        ],
        points: [...points, points[0]],
      };
    }
    const sharpest =
      corners(points, true, reach).sort((a, b) => b.turn - a.turn || a.i - b.i)[0]?.i ?? 0;
    points = [...points.slice(sharpest), ...points.slice(0, sharpest), points[sharpest]];
  }
  const last = points.length - 1;
  const fit = (radius, withCurves) => {
    const calmer = radius ? smooth(points, false, radius) : points;
    const soft = new Set([0, last, ...corners(calmer, false, reach).map((c) => c.i)]);
    const gap = Math.max(BREAK_SPACING * density, last / (withCurves ? CURVE_BREAKS : MAX_BREAKS));
    const marks = new Set(soft);
    for (let k = gap; k < last - gap / 2; k += gap) marks.add(Math.round(k));
    const breaks = [...marks].sort((a, b) => a - b);
    return { ...split(calmer, breaks, withCurves, density, soft), points: calmer };
  };
  let result = fit(0, false);
  // Many corners are fine when long, exact edges join them. That is a shape, not a ragged border.
  const long = result.pieces.every((p) => p.j - p.i >= SHORT_EDGE * density);
  const crisp = result.misfits === 0 && long;
  const allowed = () => 3 + lengthOf(result.points) / FUSSY_LENGTH;
  // Curves cannot rescue a very ragged edge, and trying them is slow: go straight to smoothing.
  if (result.pieces.length > 3 && (crisp || result.pieces.length <= allowed() * 3))
    result = fit(0, true);
  // A ragged edge is smoothed until it can be drawn with a few calm strokes.
  for (const radius of CALMING) {
    // Length after smoothing: a zigzag is far longer than the edge it follows.
    if (crisp || result.pieces.length <= allowed()) break;
    result = fit(Math.round(radius * density), true);
  }
  points = result.points;
  for (const p of result.pieces) p.span = (p.j - p.i) / density;
  return { pieces: result.pieces, points };
}

// ---------------------------------------------------------------- joining

/** The point nearest to every edge that meets here, held lightly to where it was found. */
function meet(origin, fits, limit) {
  let [aa, ab, bb, p, q] = [0.02, 0, 0.02, 0.02 * origin[0], 0.02 * origin[1]];
  for (const fit of fits) {
    let nx;
    let ny;
    let c;
    if (fit.kind === 'line') {
      [nx, ny] = [-fit.dy, fit.dx];
      c = nx * fit.x + ny * fit.y;
    } else if (fit.kind === 'arc') {
      const l = Math.hypot(origin[0] - fit.x, origin[1] - fit.y) || 1;
      [nx, ny] = [(origin[0] - fit.x) / l, (origin[1] - fit.y) / l];
      c = nx * fit.x + ny * fit.y + fit.r;
    } else {
      continue;
    }
    const w = fit.weight ?? 1;
    aa += w * nx * nx;
    ab += w * nx * ny;
    bb += w * ny * ny;
    p += w * nx * c;
    q += w * ny * c;
  }
  const det = aa * bb - ab * ab;
  let x = (p * bb - q * ab) / det;
  let y = (aa * q - ab * p) / det;
  // The light hold would leave upright and level lines a hair off true.
  for (const fit of fits) {
    if (fit.axis === 'x') x = fit.x;
    if (fit.axis === 'y') y = fit.y;
  }
  return Math.hypot(x - origin[0], y - origin[1]) <= limit ? [x, y] : origin;
}

const FRAME = {
  left: { kind: 'line', x: 0, y: 0, dx: 0, dy: 1, weight: 1e4 },
  right: { kind: 'line', x: WIDTH, y: 0, dx: 0, dy: 1, weight: 1e4 },
  top: { kind: 'line', x: 0, y: 0, dx: 1, dy: 0, weight: 1e4 },
  bottom: { kind: 'line', x: 0, y: HEIGHT, dx: 1, dy: 0, weight: 1e4 },
};
const sideOf = ([x, y]) =>
  x < 0.01
    ? 'left'
    : x > WIDTH - 0.01
      ? 'right'
      : y < 0.01
        ? 'top'
        : y > HEIGHT - 0.01
          ? 'bottom'
          : null;

/** Straightens nearly level and upright lines, and gives lines that carry on from each other one position. */
function snapLines(borders) {
  const snapped = [];
  for (const border of borders) {
    border.pieces.forEach((piece, k) => {
      if (piece.kind !== 'line') return;
      if (Math.abs(piece.dx) < SNAP) Object.assign(piece, { dx: 0, dy: 1, axis: 'x' });
      else if (Math.abs(piece.dy) < SNAP) Object.assign(piece, { dx: 1, dy: 0, axis: 'y' });
      else return;
      const n = border.pieces.length;
      const ends = [k === 0 ? border.chain.start : null, k === n - 1 ? border.chain.end : null];
      snapped.push({ piece, ends, length: piece.j - piece.i });
    });
  }
  const group = snapped.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  snapped.forEach((a, i) => {
    snapped.forEach((b, j) => {
      if (j <= i || a.piece.axis !== b.piece.axis) return;
      if (Math.abs(a.piece[a.piece.axis] - b.piece[a.piece.axis]) > TOLERANCE * 1.5) return;
      if (a.ends.some((e) => e !== null && b.ends.includes(e))) group[find(j)] = find(i);
    });
  });
  const totals = new Map();
  snapped.forEach((s, i) => {
    const t = totals.get(find(i)) ?? { sum: 0, length: 0 };
    t.sum += s.piece[s.piece.axis] * s.length;
    t.length += s.length;
    totals.set(find(i), t);
  });
  snapped.forEach((s, i) => {
    const t = totals.get(find(i));
    s.piece[s.piece.axis] = t.sum / t.length;
  });
}

/** Turns fitted pieces into edges with final end points. */
function placeEdges(borders, snap) {
  const placed = borders.map((b) => ({ ...b, pieces: b.pieces.map((p) => ({ ...p })) }));
  if (snap) snapLines(placed);

  const nodes = new Map();
  for (const { chain, pieces, points } of placed) {
    const join = (key, point, fit) => {
      if (!nodes.has(key)) nodes.set(key, { point, fits: [], limit: CORNER_SLACK });
      const node = nodes.get(key);
      node.fits.push(fit);
      // A line that was turned upright moves its ends by more than a corner would.
      if (fit.axis) node.limit = Math.max(node.limit, 4 + fit.span * SNAP);
    };
    join(chain.start, points[0], pieces[0]);
    join(chain.end, points.at(-1), pieces.at(-1));
  }
  const ends = new Map();
  for (const [key, node] of nodes) {
    const side = sideOf(node.point);
    const fits = side ? [...node.fits, FRAME[side]] : node.fits;
    ends.set(key, meet(node.point, fits, node.limit));
  }

  return placed.map(({ chain, pieces, points }) => {
    const stops = [ends.get(chain.start)];
    for (let k = 1; k < pieces.length; k++) {
      const both = [pieces[k - 1], pieces[k]];
      const limit = Math.max(CORNER_SLACK, ...both.map((f) => (f.axis ? 4 + f.span * SNAP : 0)));
      stops.push(meet(points[pieces[k].i], both, limit));
    }
    stops.push(ends.get(chain.end));
    const edges = pieces.map((piece, k) =>
      edgeOf(piece, stops[k].map(round), stops[k + 1].map(round), points),
    );
    return { chain, edges };
  });
}

function edgeOf(piece, from, to, points) {
  const edge = { kind: piece.kind, from, to, onFrame: false };
  const straight = Math.hypot(to[0] - from[0], to[1] - from[1]);
  edge.length = straight;
  if (piece.kind === 'curve') {
    const move = (c, was, now) => [round(c[0] + now[0] - was[0]), round(c[1] + now[1] - was[1])];
    edge.c1 = move(piece.c1, piece.a, from);
    edge.c2 = move(piece.c2, piece.b, to);
    edge.length = piece.span;
  }
  if (piece.kind === 'arc') {
    const mid = points[(piece.i + piece.j) >> 1];
    const side = (to[0] - from[0]) * (mid[1] - from[1]) - (to[1] - from[1]) * (mid[0] - from[0]);
    const angle = ([x, y]) => Math.atan2(y - piece.y, x - piece.x);
    edge.sweep = side < 0 ? 1 : 0;
    let turn = (angle(to) - angle(from)) * (edge.sweep ? 1 : -1);
    if (turn <= 0) turn += Math.PI * 2;
    edge.large = turn > Math.PI ? 1 : 0;
    edge.r = round(Math.max(piece.r, straight / 2));
    edge.centre = [round(piece.x), round(piece.y)];
    edge.length = turn * piece.r;
  }
  return edge;
}

const reversed = (e) => ({
  ...e,
  from: e.to,
  to: e.from,
  ...(e.kind === 'arc' && { sweep: e.sweep ? 0 : 1 }),
  ...(e.kind === 'curve' && { c1: e.c2, c2: e.c1 }),
});

const write = (e) => {
  if (e.kind === 'arc') return `A${e.r} ${e.r} 0 ${e.large} ${e.sweep} ${e.to[0]} ${e.to[1]}`;
  if (e.kind === 'curve')
    return `C${e.c1[0]} ${e.c1[1]} ${e.c2[0]} ${e.c2[1]} ${e.to[0]} ${e.to[1]}`;
  return `L${e.to[0]} ${e.to[1]}`;
};
const pathOf = (edges) => `M${edges[0].from[0]} ${edges[0].from[1]}${edges.map(write).join('')}`;

/** Where an edge that reaches the frame carries on to, beyond it. */
function beyond(edge, atEnd) {
  const point = atEnd ? edge.to : edge.from;
  const side = sideOf(point);
  if (!side) return null;
  const back = atEnd ? edge.from : edge.to;
  let dx = point[0] - back[0];
  let dy = point[1] - back[1];
  if (edge.kind === 'arc') {
    const [rx, ry] = [point[0] - edge.centre[0], point[1] - edge.centre[1]];
    const forward = (edge.sweep === 1) === atEnd ? 1 : -1;
    [dx, dy] = [-ry * forward, rx * forward];
  } else if (edge.kind === 'curve') {
    const c = atEnd ? edge.c2 : edge.c1;
    [dx, dy] = [point[0] - c[0], point[1] - c[1]];
  }
  const level = side === 'left' || side === 'right';
  const out = side === 'left' || side === 'top' ? -BLEED : BLEED;
  const along = level ? dx : dy;
  const drift = level ? dy : dx;
  // A border that only grazes the frame leaves it square on.
  const lean = Math.sign(along) === Math.sign(out) ? drift / along : 0;
  const shift = Math.abs(lean) < 3 ? lean * out : 0;
  return level
    ? [point[0] + out, round(point[1] + shift)]
    : [round(point[0] + shift), point[1] + out];
}

// ---------------------------------------------------------------- shapes

const areaOf = (loops) => {
  let sum = 0;
  for (const loop of loops) {
    for (const e of loop) {
      sum += e.from[0] * e.to[1] - e.to[0] * e.from[1];
      if (e.kind === 'arc') {
        const turn = e.length / e.r;
        sum += (e.sweep ? 1 : -1) * e.r * e.r * (turn - Math.sin(turn));
      }
    }
  }
  return Math.abs(sum) / 2;
};

const line = (from, to, onFrame) => ({
  kind: 'line',
  from,
  to,
  length: Math.hypot(to[0] - from[0], to[1] - from[1]),
  onFrame,
});

function assemble(map, chains, fitted, snap) {
  const interior = placeEdges(fitted, snap);
  const outer = new Map();
  for (const { chain, edges } of interior) {
    const start = beyond(edges[0], false);
    const end = beyond(edges.at(-1), true);
    if (start) {
      outer.set(chain.start, start);
      if (edges[0].kind === 'line') edges[0] = line(start, edges[0].to, false);
      else edges.unshift(line(start, edges[0].from, true));
    }
    if (end) {
      outer.set(chain.end, end);
      const last = edges.at(-1);
      if (last.kind === 'line') edges[edges.length - 1] = line(last.from, end, false);
      else edges.push(line(last.to, end, true));
    }
  }

  const corner = ([x, y]) => [x < 1 ? -BLEED : WIDTH + BLEED, y < 1 ? -BLEED : HEIGHT + BLEED];
  const frame = chains
    .filter((c) => c.left === OUTSIDE || c.right === OUTSIDE)
    .map((chain) => {
      const inner = chain.turns.map(corner);
      const turns = chain.closed ? [corner(chain.points[0]), ...inner] : inner;
      const stops = chain.closed
        ? [...turns, turns[0]]
        : [
            outer.get(chain.start) ?? chain.points[0],
            ...turns,
            outer.get(chain.end) ?? chain.points.at(-1),
          ];
      return { chain, edges: stops.slice(1).map((to, k) => line(stops[k], to, true)) };
    });

  // Every chain borders two regions: once walked forwards, once backwards.
  const starts = new Map();
  const halves = [];
  for (const { chain, edges } of [...interior, ...frame]) {
    const forward = {
      id: chain.left,
      edges,
      key: `${chain.start}:${chain.firstWay}`,
      next: `${chain.end}:${chain.nextWay}`,
    };
    const backward = {
      id: chain.right,
      edges: edges.map(reversed).reverse(),
      key: `${chain.end}:${chain.lastWay}`,
      next: `${chain.start}:${chain.previousWay}`,
    };
    for (const half of [forward, backward]) {
      if (half.id === OUTSIDE) continue;
      halves.push(half);
      starts.set(half.key, half);
    }
  }
  const loops = map.regions.map(() => []);
  const used = new Set();
  for (const first of halves) {
    if (used.has(first)) continue;
    const loop = [];
    for (let half = first; half && !used.has(half); half = starts.get(half.next)) {
      used.add(half);
      loop.push(...half.edges);
    }
    loops[first.id].push(loop);
  }
  return { loops, interior };
}

/** Which sides of the frame a region reaches. A few stray pixels do not count. */
function touchesOf({ ids, width, height }, id) {
  const count = { top: 0, right: 0, bottom: 0, left: 0 };
  for (let x = 0; x < width; x++) {
    if (ids[x] === id) count.top++;
    if (ids[(height - 1) * width + x] === id) count.bottom++;
  }
  for (let y = 0; y < height; y++) {
    if (ids[y * width] === id) count.left++;
    if (ids[y * width + width - 1] === id) count.right++;
  }
  const span = { top: width, right: height, bottom: width, left: height };
  return Object.keys(count).filter((side) => count[side] > span[side] * 0.01);
}

/** Each region's centre, as shares of the frame's width and height. */
function centresOf({ ids, regions, width, height }) {
  const sums = regions.map(() => [0, 0]);
  for (let i = 0; i < ids.length; i++) {
    sums[ids[i]][0] += (i % width) + 0.5;
    sums[ids[i]][1] += Math.floor(i / width) + 0.5;
  }
  return regions.map((r) => [sums[r.id][0] / r.area / width, sums[r.id][1] / r.area / height]);
}

/** Traces a map of a few regions into shapes, largest first, in 1280 x 720 space. */
export function traceShapes(map) {
  const chains = findChains(map);
  const density = map.width / WIDTH;
  const fitted = chains
    .filter((c) => c.left !== OUTSIDE && c.right !== OUTSIDE)
    .map((chain) => ({ chain, ...fitChain(chain, density) }));

  const total = map.width * map.height;
  const wrong = ({ loops }) =>
    map.regions.some((r) => {
      const share = areaOf(loops[r.id]) / (WIDTH * HEIGHT);
      // The bleed adds up to 3% round a shape that fills the frame.
      return (
        Math.abs(share - r.area / total) > Math.max(0.03, r.area / total) * SNAP_AREA_CHANGE * 2
      );
    });
  let result = assemble(map, chains, fitted, true);
  if (wrong(result)) result = assemble(map, chains, fitted, false);

  const order = [...map.regions].sort((a, b) => b.area - a.area || a.id - b.id);
  const rank = new Map(order.map((r, k) => [r.id, k]));
  const shared = order.map(() => new Map());
  const borders = result.interior.map(({ chain, edges }) => {
    const pair = [rank.get(chain.left), rank.get(chain.right)];
    const length = (chain.length * WIDTH) / map.width;
    for (const [a, b] of [pair, [...pair].reverse()]) {
      shared[a].set(b, (shared[a].get(b) ?? 0) + length);
    }
    return { path: pathOf(edges), shapes: pair.sort((a, b) => a - b) };
  });
  const centres = centresOf(map);
  const shapes = order.map((region, k) => ({
    path: result.loops[region.id].map((loop) => `${pathOf(loop)}Z`).join(''),
    area: region.area / total,
    centre: centres[region.id],
    touches: touchesOf(map, region.id),
    neighbours: [...shared[k]]
      .filter(([, length]) => length >= NEIGHBOUR_LENGTH)
      .map(([j]) => j)
      .sort((a, b) => a - b),
    sourceColour: oklabToHex(region.colour),
    edges: result.loops[region.id].flat(),
  }));
  return { shapes, borders };
}

/** Whether the shapes can take this many colours with no two neighbours alike. */
export function isColourable(neighbours, colours) {
  const picked = [];
  const place = (k) => {
    if (k === neighbours.length) return true;
    for (let c = 0; c < colours; c++) {
      if (neighbours[k].some((n) => picked[n] === c)) continue;
      picked[k] = c;
      if (place(k + 1)) return true;
      picked[k] = undefined;
    }
    return false;
  };
  return place(0);
}
