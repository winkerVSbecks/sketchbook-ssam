/**
 * Pixels in, compositions out. No DOM, so it runs in a worker and in Node.
 *
 * @typedef {{ data: Uint8ClampedArray, width: number, height: number }} Pixels
 * @typedef {{ x: number, y: number, w: number, h: number }} Frame  source image pixels
 * @typedef {{ frame: Frame, score: number, parts: Record<string, number> }} Candidate
 */
import { flatten, workingCopy } from './flatten.js';
import { buildRegions } from './regions.js';
import { scoreFrames, shortlist } from './score.js';
import { WEIGHTS } from './taste.js';

const CANDIDATES = 20;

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

export function detect(pixels, { debug = false, weights = WEIGHTS, onSearched } = {}) {
  const { timings, mark } = clock();
  const { pixels: working, scale } = workingCopy(pixels);
  mark('scale');
  const flat = flatten(working);
  mark('flatten');
  const map = buildRegions(flat);
  mark('regions');
  const { ranked, searched } = scoreFrames(map, scale, weights);
  mark('score');
  onSearched?.(searched);
  const candidates = shortlist(ranked, CANDIDATES);
  return {
    compositions: [],
    candidates,
    searched,
    reason: candidates.length ? null : 'none',
    timings,
    ...(debug && { map }),
  };
}
