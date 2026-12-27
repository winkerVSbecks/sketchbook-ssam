import type { Vec2 } from './field';

// Turns streets into solid city blocks: whatever is left of a square once the streets are cut out.

export type Road = { points: Vec2[]; width: number };

type BlockOptions = {
  size: number;
  /** Kept clear on every side. */
  margin: number;
  ink: string;
  /** Whether to keep a block, asked once for each. */
  keep: () => boolean;
};

/** Layer pixels per unit. */
export const DETAIL = 2;
/** Blocks smaller than this, in square units, are only slivers between two streets. */
const SMALLEST = 300;
/** A piece with more of the square than this is open ground or lake, not a block. */
const LARGEST = 0.12;

/** A transparent layer, `DETAIL` times the size, with the kept blocks on it. */
export function cutBlocks(roads: Road[], { size, margin, ink, keep }: BlockOptions) {
  const side = size * DETAIL;
  const layer = new OffscreenCanvas(side, side);
  const context = layer.getContext('2d', { colorSpace: 'display-p3' })!;
  context.scale(DETAIL, DETAIL);
  context.fillStyle = ink;
  context.fillRect(margin, margin, size - margin * 2, size - margin * 2);
  context.globalCompositeOperation = 'destination-out';
  context.lineJoin = 'round';
  context.lineCap = 'round';
  roads.forEach(({ points, width }) => {
    context.lineWidth = width;
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x, y));
    context.stroke();
  });

  const image = context.getImageData(0, 0, side, side);
  const { data } = image;
  const seen = new Uint8Array(side * side);
  const isNew = (i: number) => i >= 0 && i < seen.length && !seen[i] && data[i * 4 + 3] > 0;
  const smallest = SMALLEST * DETAIL ** 2;
  const largest = LARGEST * ((size - margin * 2) * DETAIL) ** 2;
  for (let i = 0; i < seen.length; i++) {
    if (!isNew(i)) continue;
    // Spread from this pixel to all that touch it.
    const block = [i];
    seen[i] = 1;
    for (let j = 0; j < block.length; j++) {
      const at = block[j];
      for (const next of [at - 1, at + 1, at - side, at + side]) {
        if (!isNew(next)) continue;
        seen[next] = 1;
        block.push(next);
      }
    }
    const isBlock = block.length >= smallest && block.length <= largest;
    if (!isBlock || !keep()) block.forEach((at) => (data[at * 4 + 3] = 0));
  }
  context.putImageData(image, 0, 0);
  return layer;
}
