/** Step 3: slide a 16:9 window over the region map and score what it frames. */
import { FEW_SHAPES, WEIGHTS } from './taste.js';

const ASPECT = 9 / 16;
const SIZES = 10;
const SMALLEST = 0.08;
const LARGEST = 0.6;
const MIN_SOURCE_WIDTH = 160;
const STEPS_PER_WINDOW = 8;

const COLS = 64;
const ROWS = 36;
const SAMPLES = COLS * ROWS;

const MAIN_SHARE = 0.03;
const MAX_MAIN = 6;
const MAX_SINGLE = 0.85;
const MAX_TEXT = 0.05;

/** A colour step this big across a border counts as fully sharp. */
const HARD_STEP = 0.25;
const OFF_CENTRE = 0.15;
/** Staircase corners allowed before a border reads as a diagonal or curve, and those needed. */
const STAIRS_FREE = 4;
const STAIRS_FULL = 7;
const SHOWN = 120;

const clamp = (v) => Math.min(1, Math.max(0, v));

export const total = (parts, weights = WEIGHTS) =>
  Object.keys(weights).reduce((sum, k) => sum + weights[k] * parts[k], 0);

export function windowSizes(width, height, sourceWidth) {
  const smallest = Math.max(SMALLEST, sourceWidth < 320 ? MIN_SOURCE_WIDTH / sourceWidth : 0);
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
function borderSteps({ ids, lab, width, height, regions }) {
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
        add(i, i + 1, i - Math.min(1, x), i + Math.min(2, width - 1 - x));
      }
      if (y < height - 1 && ids[i] !== ids[i + width]) {
        add(i, i + width, i - Math.min(1, y) * width, i + Math.min(2, height - 1 - y) * width);
      }
    }
  }
  for (let i = 0; i < sum.length; i++) if (count[i]) sum[i] /= count[i];
  return (a, b) => sum[Math.min(a, b) * n + Math.max(a, b)];
}

/**
 * Scores every window. `scale` is working pixels per source pixel; frames come
 * back in source pixels. `searched` is a sample of them in the order scored.
 */
export function scoreFrames(map, scale, weights = WEIGHTS) {
  const { ids, regions, textMask, width, height } = map;
  const stepAcross = borderSteps(map);
  const seen = new Int32Array(regions.length);
  const sumX = new Float64Array(regions.length);
  const sumY = new Float64Array(regions.length);
  const isMain = new Uint8Array(regions.length);
  const touched = new Int32Array(regions.length);
  const grid = new Int32Array(SAMPLES);
  const columns = new Int32Array(COLS);
  const ranked = [];
  let count = 0;

  const scoreAt = (x, y, w) => {
    const h = w * ASPECT;
    for (let c = 0; c < COLS; c++) {
      columns[c] = Math.min(width - 1, Math.floor(x + ((c + 0.5) / COLS) * w));
    }
    let kinds = 0;
    let text = 0;
    for (let r = 0, s = 0; r < ROWS; r++) {
      const line = Math.min(height - 1, Math.floor(y + ((r + 0.5) / ROWS) * h)) * width;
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
      parts = measure(largest, share, main, covered);
    }
    for (let k = 0; k < kinds; k++) {
      seen[touched[k]] = 0;
      isMain[touched[k]] = 0;
    }
    return parts;
  };

  const measure = (largest, share, main, covered) => {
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
    let stairs = 0;
    for (let r = 0, s = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++, s++) {
        const a = grid[s];
        if (!isMain[a]) continue;
        const right = c < COLS - 1 ? grid[s + 1] : a;
        const down = r < ROWS - 1 ? grid[s + COLS] : a;
        if (right !== a && isMain[right]) {
          steps += stepAcross(a, right);
          borders++;
        }
        if (down !== a && isMain[down]) {
          steps += stepAcross(a, down);
          borders++;
        }
        if (c === COLS - 1 || r === ROWS - 1) continue;
        const across = grid[s + COLS + 1];
        // One odd corner in a 2 x 2 block: the border turns here.
        if ((a !== right) !== (across !== down) && (a !== down) !== (across !== right)) stairs++;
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
      tension: clamp((stairs - STAIRS_FREE) / STAIRS_FULL),
    };
  };

  for (const w of windowSizes(width, height, width / scale)) {
    const h = w * ASPECT;
    const dx = w / STEPS_PER_WINDOW;
    const dy = h / STEPS_PER_WINDOW;
    for (let y = 0; y <= height - h + 1e-6; y += dy) {
      for (let x = 0; x <= width - w + 1e-6; x += dx) {
        count++;
        const parts = scoreAt(x, y, w);
        if (!parts) continue;
        const frame = { x: x / scale, y: y / scale, w: w / scale, h: h / scale };
        ranked.push({ frame, score: total(parts, weights), parts });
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

export function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

/** The best `n`, skipping any that overlap a better one by more than 30%. */
export function shortlist(ranked, n) {
  const kept = [];
  for (const candidate of ranked) {
    if (kept.length === n) break;
    if (kept.every((k) => overlap(k.frame, candidate.frame) <= 0.3)) kept.push(candidate);
  }
  return kept;
}
