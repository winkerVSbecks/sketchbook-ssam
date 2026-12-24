/** Gets images in: from a file, a drop or a paste, to pixels the detector can read. */

/** Larger photos are scaled down to this many pixels, so the tab survives them. */
export const MAX_PIXELS = 24e6;

/** Hands out request ids, so an answer to an older request can be told apart and dropped. */
export function createLatest() {
  let current = 0;
  return {
    next: () => ++current,
    isCurrent: (id) => id === current,
  };
}

/** Throws when the browser cannot decode the file. */
export async function readImage(file) {
  const decoded = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (decoded.width * decoded.height)));
  const width = Math.max(1, Math.floor(decoded.width * scale));
  const height = Math.max(1, Math.floor(decoded.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // Transparency reads as paper, not as black.
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(decoded, 0, 0, width, height);
  decoded.close();
  const { data } = ctx.getImageData(0, 0, width, height);
  return { pixels: { data, width, height }, bitmap: await createImageBitmap(canvas) };
}

/** The first image in a drop or paste, or null. A file with no type is left for the decoder. */
export function fileFrom(event) {
  const files = [...((event.dataTransfer ?? event.clipboardData)?.files ?? [])];
  return files.find((f) => f.type.startsWith('image/')) ?? files.find((f) => !f.type) ?? null;
}
