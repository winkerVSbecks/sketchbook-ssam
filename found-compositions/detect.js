/**
 * Pixels in, compositions out. No DOM, so it runs in a worker and in Node.
 *
 * @typedef {{ data: Uint8ClampedArray, width: number, height: number }} Pixels
 * @typedef {{ x: number, y: number, w: number, h: number }} Frame  in source image pixels
 * @typedef {'few' | 'clean' | 'crop' | 'imbalance' | 'hard' | 'tension'} Measure
 * @typedef {{ frame: Frame, score: number, parts: Record<Measure, number>, shapes: string }} Candidate
 * @typedef {{ kind: 'line' | 'arc' | 'curve', from: number[], to: number[], length: number, onFrame: boolean, r?: number, sweep?: 0 | 1, large?: 0 | 1, centre?: number[], c1?: number[], c2?: number[] }} Edge
 * @typedef {{ path: string, area: number, centre: number[], touches: string[], neighbours: number[], sourceColour: string, edges: Edge[] }} Shape  paths are in 1280 x 720 space
 * @typedef {{ path: string, shapes: number[] }} Border
 * @typedef {{ frame: Frame, score: number, firstScore: number, parts: Record<Measure, number>, shapes: Shape[], borders: Border[] }} Composition
 * @typedef {{ compositions: Composition[], candidates: Candidate[], searched: Frame[], reason: 'none' | null, timings: Record<string, number>, map?: object }} Result
 */
import { flatten, resize, toLab, workingCopy } from './flatten.js';
import { buildRegions, mergeRegions } from './regions.js';
import { borderSteps, overlap, scoreFrames, scoreShapes, shortlist } from './score.js';
import { MIN_SCORE, WEIGHTS } from './taste.js';
import { isColourable, traceShapes } from './trace.js';

const CANDIDATES = 20;
/** Frames traced and scored again. */
const SHORTLIST = 12;
const KEPT = 5;

/** Frames are traced at half the size of the 1280 x 720 space their shapes are drawn in. */
const TRACE_WIDTH = 640;
const TRACE_HEIGHT = 360;
const MAX_SHAPES = 5;
const COLOURS = 3;
/** The smallest shape worth keeping, as a share of the frame. */
const MIN_SHAPE = 0.012;
/** Shapes thinner than this many of the frame's 360 rows are lines, not shapes. */
const MIN_THICKNESS = 7;
/** Working pixels either side of a border that are decided again from the source. */
const BAND = 2;
/** How much better another region must match before a border pixel changes sides. */
const STAY = 0.02;

const clock = () => {
  let last = performance.now();
  const timings = {};
  const mark = (name) => {
    const now = performance.now();
    timings[name] = (timings[name] ?? 0) + now - last;
    last = now;
  };
  return { timings, mark };
};

/** Marks working pixels within BAND of a border, where the exact edge is still open. */
function borderBand({ ids, width, height }) {
  const band = new Uint8Array(ids.length);
  const mark = (x, y) => {
    for (let v = Math.max(0, y - BAND + 1); v <= Math.min(height - 1, y + BAND); v++) {
      for (let u = Math.max(0, x - BAND + 1); u <= Math.min(width - 1, x + BAND); u++) {
        band[v * width + u] = 1;
      }
    }
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (x < width - 1 && ids[i] !== ids[i + 1]) mark(x, y);
      if (y < height - 1 && ids[i] !== ids[i + width]) mark(x, y);
    }
  }
  return band;
}

/**
 * Carries the regions of the working copy into an enlarged frame. Inside a
 * region nothing changes; along its borders each source pixel goes to whichever
 * neighbouring region it looks most like, so edges are as sharp as the source.
 */
function refine(map, band, scale, frame, lab) {
  const { ids, regions, textMask, melted, width, height } = map;
  const labels = new Int32Array(TRACE_WIDTH * TRACE_HEIGHT);
  const step = (frame.w * scale) / TRACE_WIDTH;
  const near = new Uint8Array(labels.length);
  for (let y = 0, i = 0; y < TRACE_HEIGHT; y++) {
    const sy = Math.min(height - 1, Math.floor(frame.y * scale + (y + 0.5) * step));
    for (let x = 0; x < TRACE_WIDTH; x++, i++) {
      const sx = Math.min(width - 1, Math.floor(frame.x * scale + (x + 0.5) * step));
      const p = sy * width + sx;
      const own = ids[p];
      labels[i] = own;
      if (!band[p]) continue;
      near[i] = 1;
      // Lettering and dither are not the colour of the region they belong to.
      if (textMask[p] || melted[p]) continue;
      let least = Infinity;
      let seen = -1;
      for (let v = Math.max(0, sy - BAND); v <= Math.min(height - 1, sy + BAND); v++) {
        for (let u = Math.max(0, sx - BAND); u <= Math.min(width - 1, sx + BAND); u++) {
          const id = ids[v * width + u];
          if (id === seen) continue;
          seen = id;
          const c = regions[id].colour;
          const off = Math.hypot(lab[i * 3] - c[0], lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]);
          const cost = off + (id === own ? 0 : STAY);
          if (cost < least || (cost === least && id < labels[i])) {
            least = cost;
            labels[i] = id;
          }
        }
      }
    }
  }
  return majority(labels, near);
}

/** Whether every label within two pixels is the same. */
function isSettled(labels, x, y) {
  const own = labels[y * TRACE_WIDTH + x];
  for (let v = Math.max(0, y - 2); v <= Math.min(TRACE_HEIGHT - 1, y + 2); v++) {
    for (let u = Math.max(0, x - 2); u <= Math.min(TRACE_WIDTH - 1, x + 2); u++) {
      if (labels[v * TRACE_WIDTH + u] !== own) return false;
    }
  }
  return true;
}

/** Each pixel near a border takes the commonest label around it, which clears stray pixels. */
function majority(labels, near) {
  const out = labels.slice();
  const votes = new Map();
  for (let i = 0; i < labels.length; i++) {
    if (!near[i]) continue;
    const x = i % TRACE_WIDTH;
    const y = (i / TRACE_WIDTH) | 0;
    let top = labels[i];
    if (isSettled(labels, x, y)) continue;
    votes.clear();
    for (let v = Math.max(0, y - 2); v <= Math.min(TRACE_HEIGHT - 1, y + 2); v++) {
      for (let u = Math.max(0, x - 2); u <= Math.min(TRACE_WIDTH - 1, x + 2); u++) {
        const id = labels[v * TRACE_WIDTH + u];
        votes.set(id, (votes.get(id) ?? 0) + 1);
      }
    }
    for (const [id, n] of votes) if (n > votes.get(top)) top = id;
    out[i] = top;
  }
  return out;
}

function compose(pixels, candidate, map, band, scale, weights) {
  const { frame } = candidate;
  const lab = toLab(resize(pixels, frame, TRACE_WIDTH, TRACE_HEIGHT));
  const labels = refine(map, band, scale, frame, lab);
  const palette = map.regions.map((r) => r.colour);
  const flat = { labels, palette, lab, width: TRACE_WIDTH, height: TRACE_HEIGHT };
  // An enlarged edge is spread over about as many pixels as the frame was enlarged by.
  const reach = Math.max(2, Math.ceil((TRACE_WIDTH / frame.w) * 1.5));
  for (let most = MAX_SHAPES; most >= 2; most--) {
    const merged = mergeRegions(flat, {
      maxRegions: most,
      reach,
      speck: MIN_SHAPE,
      thin: MIN_THICKNESS,
    });
    if (merged.regions.length < 2) return null;
    const traceable = { ...merged, lab, width: TRACE_WIDTH, height: TRACE_HEIGHT };
    const { shapes, borders } = traceShapes(traceable);
    if (
      !isColourable(
        shapes.map((s) => s.neighbours),
        COLOURS,
      )
    )
      continue;
    const { mean } = borderSteps(traceable, reach);
    const scored = scoreShapes(shapes, mean, merged.forced, weights);
    return { frame, ...scored, firstScore: candidate.score, shapes, borders };
  }
  return null;
}

function search(pixels, smoothing, { debug, weights, onSearched }, { timings, mark }) {
  const { pixels: working, scale } = workingCopy(pixels);
  mark('scale');
  const flat = flatten(working, { smoothing });
  mark('flatten');
  const map = { ...buildRegions(flat), melted: flat.melted };
  mark('regions');
  const { ranked, searched } = scoreFrames(map, scale, weights);
  const candidates = shortlist(ranked, CANDIDATES);
  mark('score');
  onSearched?.(searched);

  const band = borderBand(map);
  const traced = candidates
    .slice(0, SHORTLIST)
    .map((c) => compose(pixels, c, map, band, scale, weights))
    .filter((c) => c !== null && c.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
  const compositions = [];
  for (const c of traced) {
    if (compositions.length === KEPT) break;
    if (compositions.every((k) => overlap(k.frame, c.frame) <= 0.3)) compositions.push(c);
  }
  mark('trace');
  return { compositions, candidates, searched, timings, ...(debug && { map, scale }) };
}

/**
 * @param {Pixels} pixels
 * @param {{ debug?: boolean, weights?: Record<Measure, number>, onSearched?: (frames: Frame[]) => void }} [options]
 * @returns {Result}
 */
export function detect(pixels, options = {}) {
  const settings = { debug: false, weights: WEIGHTS, ...options };
  const time = clock();
  let result = search(pixels, 1, settings, time);
  // A busy photo gets one more try with twice the smoothing.
  if (result.compositions.length === 0) result = search(pixels, 2, settings, time);
  return { ...result, reason: result.compositions.length ? null : 'none' };
}
