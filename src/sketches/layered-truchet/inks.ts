import Random from 'canvas-sketch-util/random';
import { differenceEuclidean, wcagContrast } from 'culori';
import { randomPalette } from '../../colors';

/** Fewer colours than this and lanes that slide past each other keep matching. */
export const FEWEST = 4;
/** Every ink has to be this much lighter than the black outlines, or they vanish into it. */
const ON_BLACK = 2;
/** A colour that matches the ground would eat into the shape. */
export const ON_GROUND = 1.1;
/** How far apart two inks have to be, in OKLab. */
const APART = 0.1;

const distance = differenceEuclidean('oklab');

const clear = (palette: string[]) =>
  palette
    .filter((ink) => wcagContrast(ink, '#000000') >= ON_BLACK)
    .reduce<string[]>((kept, ink) => (kept.every((other) => distance(other, ink) >= APART) ? [...kept, ink] : kept), []);

/**
 * A palette drawn by seed from the sketchbook's collections, without the colours that are too dark
 * for the outlines or too close to another. Palettes left with too few are drawn again. The ground
 * never changes which palette a seed gives.
 */
export function randomInks(seed: number, ground: string): string[] {
  const on = (inks: string[], under: string) => inks.filter((ink) => wcagContrast(ink, under) > ON_GROUND);
  Random.setSeed(seed);
  let inks: string[];
  do inks = clear(randomPalette());
  while (on(inks, '#ffffff').length < FEWEST);
  return on(inks, ground);
}
