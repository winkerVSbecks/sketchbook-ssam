/** Step 3: slide a 16:9 window over the region map and score what it frames. */
import { FEW_SHAPES, WEIGHTS } from './taste.js';

const ASPECT = 9 / 16;
const SIZES = 10;
const SMALLEST = 0.08;
const LARGEST = 0.6;
const MIN_SOURCE_WIDTH = 160;
const STEPS_PER_WINDOW = 8;
/** Windows narrower than this, in working pixels, hold too little to trace. */
const MIN_WORKING_WIDTH = 40;
/** Tall images fit many more small windows: they move further each time to stay near this. */
const MAX_FRAMES = 40000;

const COLS = 64;
const ROWS = 36;
const SAMPLES = COLS * ROWS;

const MAIN_SHARE = 0.03;
const MAX_MAIN = 6;
const MAX_SINGLE = 0.85;
const MAX_TEXT = 0.05;

/** A colour step this big across a border counts as fully sharp. Black to white is 1. */
const HARD_STEP = 0.6;
const OFF_CENTRE = 0.15;
/** How far round a border pixel to look for its direction, in working pixels. */
const DIRECTION_REACH = 8;
/** Anything within 10 degrees of level or upright is straight. */
const SLANT = Math.sin((10 * Math.PI) / 180);
/** Square corners also lean, for about this many pixels in all, and do not count. */
const CORNERS = 3 * DIRECTION_REACH;
/** Slanted or curved border beyond that, in grid cells, for full tension: a quarter of the height. */
const SLANT_FULL = ROWS / 4;
const SHOWN = 120;

const clamp = (v) => Math.min(1, Math.max(0, v));

export const total = (parts, weights = WEIGHTS) =>
  Object.keys(weights).reduce((sum, k) => sum + weights[k] * parts[k], 0);

export function windowSizes(width, height, sourceWidth) {
  const smallest = Math.max(
    SMALLEST,
    MIN_WORKING_WIDTH / width,
    sourceWidth < 320 ? MIN_SOURCE_WIDTH / sourceWidth : 0,
  );
  if (smallest > 1) return [];
  const ratio = Math.max(1, LARGEST / smallest) ** (1 / (SIZES - 1));
  const sizes = Array.from({ length: SIZES }, (_, i) => smallest * ratio ** i * width);
  return sizes.filter((w, i) => w * ASPECT <= height && (i === 0 || w > sizes[i - 1]));
}

/** Largest shape: best at 40% to 70% of the frame, nothing below 20% or above 85%. */
const goodSize = (share) =>
  share < 0.4 ? clamp((share - 0.2) / 0.2) : share > 0.7 ? clamp((0.85 - share) / 0.15) : 1;

/** `dx`, `dy`: how far the largest shape's centre is from the frame's, as shares of its width. */
export const imbalance = (share, dx, dy) =>
  goodSize(share) / 2 + clamp(Math.hypot(dx, dy) / OFF_CENTRE) / 2;

/** Mean colour step across the border of every pair of regions. */
export function borderSteps({ ids, lab, width, height, regions }, reach = 1) {
  const n = regions.length;
  const sum = new Float32Array(n * n);
  const count = new Uint32Array(n * n);
  const add = (i, j, from, to) => {
    const a = Math.min(ids[i], ids[j]) * n + Math.max(ids[i], ids[j]);
    sum[a] += Math.hypot(
      lab[from * 3] - lab[to * 3],
      lab[from * 3 + 1] - lab[to * 3 + 1],
      lab[from * 3 + 2] - lab[to * 3 + 2],
    );
    count[a]++;
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (x < width - 1 && ids[i] !== ids[i + 1]) {
        add(i, i + 1, i - Math.min(reach, x), i + Math.min(reach + 1, width - 1 - x));
      }
      if (y < height - 1 && ids[i] !== ids[i + width]) {
        const from = i - Math.min(reach, y) * width;
        add(i, i + width, from, i + Math.min(reach + 1, height - 1 - y) * width);
      }
    }
  }
  let total = 0;
  let length = 0;
  for (let i = 0; i < sum.length; i++) {
    if (!count[i]) continue;
    total += sum[i];
    length += count[i];
    sum[i] /= count[i];
  }
  return {
    between: (a, b) => sum[Math.min(a, b) * n + Math.max(a, b)],
    mean: length ? total / length : 0,
  };
}

/**
 * Marks border pixels that slant or curve. The direction comes from the whole
 * neighbourhood of each pixel, so a ragged level edge still reads as level.
 */
function slantedBorders({ ids, width, height }) {
  const around = [];
  for (const radius of [0.4, 0.7, 1]) {
    for (let i = 0; i < 16; i++) {
      const angle = ((i + 0.5) / 16) * Math.PI * 2;
      around.push(Math.round(Math.cos(angle) * radius * DIRECTION_REACH));
      around.push(Math.round(Math.sin(angle) * radius * DIRECTION_REACH));
    }
  }
  const lean = (x, y, id) => {
    let vx = 0;
    let vy = 0;
    for (let k = 0; k < around.length; k += 2) {
      const px = Math.min(width - 1, Math.max(0, x + around[k]));
      const py = Math.min(height - 1, Math.max(0, y + around[k + 1]));
      if (ids[py * width + px] !== id) continue;
      vx += around[k];
      vy += around[k + 1];
    }
    return [vx, vy, Math.hypot(vx, vy)];
  };
  const slanted = new Uint8Array(ids.length);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const right = x < width - 1 && ids[i + 1] !== ids[i];
      const down = y < height - 1 && ids[i + width] !== ids[i];
      if (!right && !down) continue;
      const here = lean(x, y, ids[i]);
      const there = right ? lean(x + 1, y, ids[i + 1]) : lean(x, y + 1, ids[i + width]);
      const [vx, vy, size] = here[2] >= there[2] ? here : there;
      if (size > 0 && Math.min(Math.abs(vx), Math.abs(vy)) / size > SLANT) slanted[i] = 1;
    }
  }
  return slanted;
}

/**
 * Scores every window. `scale` is working pixels per source pixel; frames come
 * back in source pixels. `searched` is a sample of them in the order scored.
 */
export function scoreFrames(map, scale, weights = WEIGHTS) {
  const { ids, regions, textMask, width, height } = map;
  const { between: stepAcross } = borderSteps(map);
  const slanted = slantedBorders(map);
  const seen = new Int32Array(regions.length);
  const sumX = new Float64Array(regions.length);
  const sumY = new Float64Array(regions.length);
  const isMain = new Uint8Array(regions.length);
  const touched = new Int32Array(regions.length);
  const grid = new Int32Array(SAMPLES);
  const columns = new Int32Array(COLS);
  const lines = new Int32Array(ROWS);
  const ranked = [];
  let count = 0;
  let shapes = '';

  const scoreAt = (x, y, w) => {
    const h = w * ASPECT;
    for (let c = 0; c < COLS; c++) {
      columns[c] = Math.min(width - 1, Math.floor(x + ((c + 0.5) / COLS) * w));
    }
    let kinds = 0;
    let text = 0;
    for (let r = 0, s = 0; r < ROWS; r++) {
      const line = Math.min(height - 1, Math.floor(y + ((r + 0.5) / ROWS) * h)) * width;
      lines[r] = line;
      for (let c = 0; c < COLS; c++, s++) {
        const p = line + columns[c];
        const id = ids[p];
        text += textMask[p];
        grid[s] = id;
        if (seen[id]++ === 0) {
          touched[kinds++] = id;
          sumX[id] = 0;
          sumY[id] = 0;
        }
        sumX[id] += c;
        sumY[id] += r;
      }
    }

    let main = 0;
    let covered = 0;
    let largest = touched[0];
    for (let k = 0; k < kinds; k++) {
      const id = touched[k];
      if (seen[id] > seen[largest] || (seen[id] === seen[largest] && id < largest)) largest = id;
      if (seen[id] >= SAMPLES * MAIN_SHARE) {
        isMain[id] = 1;
        main++;
        covered += seen[id];
      }
    }
    const share = seen[largest] / SAMPLES;
    let parts = null;
    if (main >= 2 && main <= MAX_MAIN && share <= MAX_SINGLE && text <= SAMPLES * MAX_TEXT) {
      parts = measure(largest, share, main, covered, w / COLS);
      shapes = [...touched.subarray(0, kinds)]
        .filter((id) => isMain[id])
        .sort((a, b) => a - b)
        .join();
    }
    for (let k = 0; k < kinds; k++) {
      seen[touched[k]] = 0;
      isMain[touched[k]] = 0;
    }
    return parts;
  };

  /** Whether the border between two neighbouring samples slants or curves. */
  const slants = (from, to, step) => {
    for (let p = from; p < to; p += step) if (slanted[p]) return 1;
    return 0;
  };

  const measure = (largest, share, main, covered, cell) => {
    const cut = new Set();
    const rim = (s) => isMain[grid[s]] && grid[s] !== largest && cut.add(grid[s]);
    for (let c = 0; c < COLS; c++) {
      rim(c);
      rim(SAMPLES - COLS + c);
    }
    for (let r = 0; r < ROWS; r++) {
      rim(r * COLS);
      rim(r * COLS + COLS - 1);
    }

    let steps = 0;
    let borders = 0;
    let slanting = 0;
    for (let r = 0, s = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++, s++) {
        const a = grid[s];
        if (!isMain[a]) continue;
        const right = c < COLS - 1 ? grid[s + 1] : a;
        const down = r < ROWS - 1 ? grid[s + COLS] : a;
        if (right !== a && isMain[right]) {
          steps += stepAcross(a, right);
          slanting += slants(lines[r] + columns[c], lines[r] + columns[c + 1], 1);
          borders++;
        }
        if (down !== a && isMain[down]) {
          steps += stepAcross(a, down);
          slanting += slants(lines[r] + columns[c], lines[r + 1] + columns[c], width);
          borders++;
        }
      }
    }

    const dx = (sumX[largest] / seen[largest] + 0.5) / COLS - 0.5;
    const dy = ((sumY[largest] / seen[largest] + 0.5) / ROWS - 0.5) * ASPECT;
    return {
      few: FEW_SHAPES[main],
      clean: covered / SAMPLES,
      crop: Math.min(1, cut.size / 2),
      imbalance: imbalance(share, dx, dy),
      hard: borders ? clamp(steps / borders / HARD_STEP) : 0,
      tension: clamp((slanting - CORNERS / cell) / SLANT_FULL),
    };
  };

  // Largest first, so when two frames tie the one with more source pixels wins.
  const sizes = windowSizes(width, height, width / scale).reverse();
  const fits = sizes.reduce(
    (sum, w) =>
      sum +
      ((width - w) / (w / STEPS_PER_WINDOW) + 1) *
        ((height - w * ASPECT) / ((w * ASPECT) / STEPS_PER_WINDOW) + 1),
    0,
  );
  const stride = Math.max(1, Math.sqrt(fits / MAX_FRAMES));
  for (const w of sizes) {
    const h = w * ASPECT;
    const dx = (w / STEPS_PER_WINDOW) * stride;
    const dy = (h / STEPS_PER_WINDOW) * stride;
    for (let y = 0; y <= height - h + 1e-6; y += dy) {
      for (let x = 0; x <= width - w + 1e-6; x += dx) {
        count++;
        const parts = scoreAt(x, y, w);
        if (!parts) continue;
        const frame = { x: x / scale, y: y / scale, w: w / scale, h: h / scale };
        ranked.push({ frame, score: total(parts, weights), parts, shapes });
      }
    }
  }

  const every = Math.max(1, ranked.length / SHOWN);
  const searched = [];
  for (let i = 0; i < ranked.length && searched.length < SHOWN; i += every) {
    searched.push(ranked[Math.floor(i)].frame);
  }
  // Array.prototype.sort is stable, so equal scores keep the order they were scored in.
  ranked.sort((a, b) => b.score - a.score);
  return { ranked, searched, count };
}

/** Length of one curve or diagonal, in 1280 x 720 space, for full tension. */
const TENSE_LENGTH = 720 / 4;

/** Edges a composition can have before its outlines count as fussy. */
const CALM_EDGES = 14;

/** `hard` is the mean colour step across borders; `forced` the area merged past clear edges. */
export function scoreShapes(shapes, hard, forced, weights = WEIGHTS) {
  const [largest, ...rest] = shapes;
  const main = shapes.filter((s) => s.area >= MAIN_SHARE);
  const pull = (e) => {
    if (e.onFrame) return 0;
    if (e.kind === 'line') {
      const lean = Math.min(Math.abs(e.from[0] - e.to[0]), Math.abs(e.from[1] - e.to[1]));
      if (lean < SLANT * e.length) return 0;
    }
    return e.length / TENSE_LENGTH;
  };
  // Each border belongs to two shapes, so its edges are counted twice.
  const edges = shapes.reduce((n, s) => n + s.edges.filter((e) => !e.onFrame).length, 0) / 2;
  const calm = Math.min(1, CALM_EDGES / Math.max(1, edges));
  const parts = {
    few: FEW_SHAPES[shapes.length] ?? 0,
    clean: calm * clamp(main.reduce((sum, s) => sum + s.area, 0) - forced),
    crop: Math.min(1, rest.filter((s) => s.touches.length > 0).length / 2),
    imbalance: imbalance(largest.area, largest.centre[0] - 0.5, (largest.centre[1] - 0.5) * ASPECT),
    hard: clamp(hard / HARD_STEP),
    tension: clamp(Math.max(0, ...shapes.flatMap((s) => s.edges.map(pull)))),
  };
  return { score: total(parts, weights), parts };
}

export function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

/**
 * The best `n`, skipping any that overlap a better one by more than 30% or
 * frame exactly the same shapes.
 */
export function shortlist(ranked, n) {
  const kept = [];
  const framed = new Set();
  for (const candidate of ranked) {
    if (kept.length === n) break;
    if (candidate.shapes !== undefined && framed.has(candidate.shapes)) continue;
    if (kept.some((k) => overlap(k.frame, candidate.frame) > 0.3)) continue;
    kept.push(candidate);
    framed.add(candidate.shapes);
  }
  return kept;
}
