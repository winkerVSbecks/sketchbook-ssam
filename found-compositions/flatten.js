/** Step 1: scale an image, smooth it and reduce it to a dozen OKLab colours. */

const WORKING_SIDE = 1600;

const TEXTURE_BLOCK = 16;
/** A pixel this much lighter or darker than its neighbours counts as an extreme. */
const TEXTURE_STEP = 0.08;
/** A block is split into 8 px cells. In dither every cell holds extremes; text has blank gaps. */
const TEXTURE_CELL = 8;
const TEXTURE_CELL_MIN = 0.03;
const TEXTURE_SIGMA = 3;

const SMOOTH_PASSES = 2;
const SMOOTH_COLOUR = 0.05;
const SMOOTH_SPACE = [1, 0.8, 0.45];

const SAMPLE_STEP = 4;
const SEED_MIN_DISTANCE = 0.02;
/** Pixels on a slope steeper than this are edge blends, and get no say in the colours. */
const FLAT_STEP = 0.03;
const FLAT_MIN_SHARE = 0.05;
const ITERATIONS = 8;

const LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function rgbToOklab(r, g, b) {
  const R = LINEAR[r];
  const G = LINEAR[g];
  const B = LINEAR[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const hex = linear.map((c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${hex.join('')}`;
}

/** Which source pixels feed each output pixel, and how much. Averages down, blends up. */
function kernel(start, span, out, limit) {
  const step = span / out;
  const reach = Math.max(1, step);
  const taps = Math.ceil(reach) + 2;
  const from = new Int32Array(out);
  const weights = new Float32Array(out * taps);
  for (let i = 0; i < out; i++) {
    const centre = start + (i + 0.5) * step;
    const first = Math.floor(centre - reach / 2 - 0.5);
    from[i] = first;
    let sum = 0;
    for (let t = 0; t < taps; t++) {
      const p = first + t;
      const w =
        step > 1
          ? Math.max(0, Math.min(p + 1, centre + reach / 2) - Math.max(p, centre - reach / 2))
          : Math.max(0, 1 - Math.abs(p + 0.5 - centre));
      weights[i * taps + t] = w;
      sum += w;
    }
    for (let t = 0; t < taps; t++) weights[i * taps + t] /= sum;
  }
  const at = (p) => Math.min(limit - 1, Math.max(0, p));
  return { taps, from, weights, at };
}

/** Cuts `frame` out of an image and scales it. Transparency lands on white. */
export function resize(pixels, frame, width, height) {
  const { data } = pixels;
  const across = kernel(frame.x, frame.w, width, pixels.width);
  const down = kernel(frame.y, frame.h, height, pixels.height);
  const top = down.at(down.from[0]);
  const bottom = down.at(down.from[height - 1] + down.taps - 1);
  const rows = new Float32Array((bottom - top + 1) * width * 3);

  for (let y = top; y <= bottom; y++) {
    const line = y * pixels.width;
    let o = (y - top) * width * 3;
    for (let x = 0; x < width; x++, o += 3) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let t = 0; t < across.taps; t++) {
        const w = across.weights[x * across.taps + t];
        if (w === 0) continue;
        const p = (line + across.at(across.from[x] + t)) * 4;
        const alpha = data[p + 3];
        if (alpha === 255) {
          r += w * data[p];
          g += w * data[p + 1];
          b += w * data[p + 2];
        } else {
          const k = alpha / 255;
          const white = 255 * (1 - k);
          r += w * (data[p] * k + white);
          g += w * (data[p + 1] * k + white);
          b += w * (data[p + 2] * k + white);
        }
      }
      rows[o] = r;
      rows[o + 1] = g;
      rows[o + 2] = b;
    }
  }

  const out = new Uint8ClampedArray(width * height * 4);
  const sum = new Float32Array(width * 3);
  for (let y = 0; y < height; y++) {
    sum.fill(0);
    for (let t = 0; t < down.taps; t++) {
      const w = down.weights[y * down.taps + t];
      if (w === 0) continue;
      const line = (down.at(down.from[y] + t) - top) * width * 3;
      for (let i = 0; i < sum.length; i++) sum[i] += w * rows[line + i];
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      out[o] = sum[x * 3];
      out[o + 1] = sum[x * 3 + 1];
      out[o + 2] = sum[x * 3 + 2];
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

export function workingCopy(pixels) {
  const scale = Math.min(1, WORKING_SIDE / Math.max(pixels.width, pixels.height));
  const width = Math.max(1, Math.round(pixels.width * scale));
  const height = Math.max(1, Math.round(pixels.height * scale));
  const whole = { x: 0, y: 0, w: pixels.width, h: pixels.height };
  return { pixels: resize(pixels, whole, width, height), scale };
}

export function toLab({ data, width, height }) {
  const lab = new Float32Array(width * height * 3);
  let last = -1;
  for (let i = 0, p = 0, o = 0; i < width * height; i++, p += 4, o += 3) {
    const key = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
    if (key === last) {
      lab[o] = lab[o - 3];
      lab[o + 1] = lab[o - 2];
      lab[o + 2] = lab[o - 1];
      continue;
    }
    last = key;
    const c = rgbToOklab(data[p], data[p + 1], data[p + 2]);
    lab[o] = c[0];
    lab[o + 1] = c[1];
    lab[o + 2] = c[2];
  }
  return lab;
}

/**
 * 1 for each 16 px block inside dither or pattern, 0 elsewhere. Pattern has
 * light/dark extremes in every cell of a 48 px square. Text never does: the
 * space between its lines leaves some cells empty.
 */
export function textureOf(lab, width, height) {
  const cols = Math.ceil(width / TEXTURE_CELL);
  const rows = Math.ceil(height / TEXTURE_CELL);
  const hits = new Float32Array(cols * rows);
  const seen = new Float32Array(cols * rows);
  const line = width * 3;
  const extreme = (p, q) =>
    (p > TEXTURE_STEP && q > TEXTURE_STEP) || (p < -TEXTURE_STEP && q < -TEXTURE_STEP);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 3;
      const cell = ((y / TEXTURE_CELL) | 0) * cols + ((x / TEXTURE_CELL) | 0);
      const l = lab[i];
      seen[cell]++;
      if (
        extreme(l - lab[i - 3], l - lab[i + 3]) ||
        extreme(l - lab[i - line], l - lab[i + line])
      ) {
        hits[cell]++;
      }
    }
  }

  const bCols = Math.ceil(width / TEXTURE_BLOCK);
  const bRows = Math.ceil(height / TEXTURE_BLOCK);
  const full = new Uint8Array(bCols * bRows).fill(1);
  for (let c = 0; c < hits.length; c++) {
    if (seen[c] === 0 || hits[c] / seen[c] >= TEXTURE_CELL_MIN) continue;
    full[(((c / cols) | 0) >> 1) * bCols + ((c % cols) >> 1)] = 0;
  }

  const out = new Float32Array(full.length);
  for (let r = 0; r + 2 < bRows; r++) {
    for (let c = 0; c + 2 < bCols; c++) {
      let all = 1;
      for (let j = 0; j < 9; j++) all &= full[(r + ((j / 3) | 0)) * bCols + c + (j % 3)];
      if (!all) continue;
      for (let j = 0; j < 9; j++) out[(r + ((j / 3) | 0)) * bCols + c + (j % 3)] = 1;
    }
  }
  return out;
}

/** One running-mean pass along rows (`step` 3) or columns (`step` width * 3). */
function boxBlur(src, lines, length, lineStep, step, radius) {
  const out = new Float32Array(src.length);
  const size = radius * 2 + 1;
  for (let line = 0; line < lines; line++) {
    for (let c = 0; c < 3; c++) {
      const base = line * lineStep + c;
      const at = (i) => src[base + Math.min(length - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        out[base + i * step] = sum / size;
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
  }
  return out;
}

/** Blurs only the dithered or patterned blocks, fading out across block borders. */
function meltTexture(lab, width, height, smoothing) {
  const share = textureOf(lab, width, height);
  let textured = 0;
  for (let i = 0; i < share.length; i++) if (share[i]) textured++;
  const melted = new Uint8Array(width * height);
  if (textured === 0) return { lab, texture: 0, melted };

  const radius = Math.max(1, Math.round(TEXTURE_SIGMA * smoothing));
  let soft = lab;
  for (let pass = 0; pass < 3; pass++) {
    soft = boxBlur(soft, height, width, width * 3, 3, radius);
    soft = boxBlur(soft, width, height, 3, width * 3, radius);
  }

  const cols = Math.ceil(width / TEXTURE_BLOCK);
  const rows = Math.ceil(height / TEXTURE_BLOCK);
  // One block further out, so pattern running up to an edge is melted all the way to it.
  const grown = share.map((_, i) => {
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let v = Math.max(0, r - 1); v <= Math.min(rows - 1, r + 1); v++) {
      for (let u = Math.max(0, c - 1); u <= Math.min(cols - 1, c + 1); u++) {
        if (share[v * cols + u]) return 1;
      }
    }
    return 0;
  });
  const mask = (c, r) => {
    const i = Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c));
    return grown[i];
  };
  const out = new Float32Array(lab.length);
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / TEXTURE_BLOCK - 0.5;
    const r = Math.floor(v);
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / TEXTURE_BLOCK - 0.5;
      const c = Math.floor(u);
      const upper = mask(c, r) * (1 - u + c) + mask(c + 1, r) * (u - c);
      const lower = mask(c, r + 1) * (1 - u + c) + mask(c + 1, r + 1) * (u - c);
      const k = upper * (1 - v + r) + lower * (v - r);
      const i = (y * width + x) * 3;
      melted[y * width + x] = k > 0.5 ? 1 : 0;
      for (let j = i; j < i + 3; j++) out[j] = lab[j] + (soft[j] - lab[j]) * k;
    }
  }
  return { lab: out, texture: textured / share.length, melted };
}

/** Bilateral filter along one axis. Neighbours of a different colour barely count. */
function bilateral(src, width, height, step, colour) {
  const out = new Float32Array(src.length);
  const range = 1 / (colour * colour);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const position = step === 3 ? x : y;
      const length = step === 3 ? width : height;
      const L = src[i];
      const a = src[i + 1];
      const b = src[i + 2];
      let sum = 1;
      let sL = L;
      let sa = a;
      let sb = b;
      for (let k = 1; k <= 2; k++) {
        for (let side = -1; side <= 1; side += 2) {
          const q = position + side * k;
          if (q < 0 || q >= length) continue;
          const j = i + side * k * step;
          const dL = src[j] - L;
          const da = src[j + 1] - a;
          const db = src[j + 2] - b;
          const d = (dL * dL + da * da + db * db) * range;
          const w = SMOOTH_SPACE[k] / (1 + d * d);
          sum += w;
          sL += w * src[j];
          sa += w * src[j + 1];
          sb += w * src[j + 2];
        }
      }
      out[i] = sL / sum;
      out[i + 1] = sa / sum;
      out[i + 2] = sb / sum;
    }
  }
  return out;
}

function nearest(palette, L, a, b) {
  let best = 0;
  let least = Infinity;
  for (let k = 0; k < palette.length; k++) {
    const c = palette[k];
    const d = (c[0] - L) ** 2 + (c[1] - a) ** 2 + (c[2] - b) ** 2;
    if (d < least) {
      least = d;
      best = k;
    }
  }
  return best;
}

/** Every fourth pixel, leaving out edge blends unless the image is nearly all edges. */
function samples(lab, width, height) {
  const all = [];
  const flat = [];
  const step = (i, j) =>
    Math.abs(lab[i] - lab[j]) +
    Math.abs(lab[i + 1] - lab[j + 1]) +
    Math.abs(lab[i + 2] - lab[j + 2]);
  for (let p = 0; p < width * height; p += SAMPLE_STEP) {
    const i = p * 3;
    all.push(i);
    const x = p % width;
    const y = (p / width) | 0;
    if (
      (x === 0 || step(i, i - 3) < FLAT_STEP) &&
      (x === width - 1 || step(i, i + 3) < FLAT_STEP) &&
      (y === 0 || step(i, i - width * 3) < FLAT_STEP) &&
      (y === height - 1 || step(i, i + width * 3) < FLAT_STEP)
    ) {
      flat.push(i);
    }
  }
  return flat.length >= all.length * FLAT_MIN_SHARE ? flat : all;
}

/** K-means seeded by farthest distance, so the same image always gives the same colours. */
function quantise(lab, width, height, colours) {
  const picked = samples(lab, width, height);
  const count = picked.length;
  const at = (s) => picked[s];
  const mean = [0, 0, 0];
  for (let s = 0; s < count; s++) for (let c = 0; c < 3; c++) mean[c] += lab[at(s) + c] / count;

  const gap = new Float32Array(count).fill(Infinity);
  const measure = (c) => {
    for (let s = 0; s < count; s++) {
      const i = at(s);
      const d = (lab[i] - c[0]) ** 2 + (lab[i + 1] - c[1]) ** 2 + (lab[i + 2] - c[2]) ** 2;
      if (d < gap[s]) gap[s] = d;
    }
  };
  const pick = (better) => {
    let best = 0;
    for (let s = 1; s < count; s++) if (better(gap[s], gap[best])) best = s;
    return best;
  };
  const colourAt = (s) => [lab[at(s)], lab[at(s) + 1], lab[at(s) + 2]];

  measure(mean);
  let palette = [colourAt(pick((a, b) => a < b))];
  gap.fill(Infinity);
  while (palette.length < colours) {
    measure(palette[palette.length - 1]);
    const far = pick((a, b) => a > b);
    if (gap[far] < SEED_MIN_DISTANCE ** 2) break;
    palette.push(colourAt(far));
  }

  for (let round = 0; round < ITERATIONS; round++) {
    const sums = palette.map(() => [0, 0, 0, 0]);
    for (let s = 0; s < count; s++) {
      const i = at(s);
      const sum = sums[nearest(palette, lab[i], lab[i + 1], lab[i + 2])];
      sum[0] += lab[i];
      sum[1] += lab[i + 1];
      sum[2] += lab[i + 2];
      sum[3]++;
    }
    palette = palette.map((c, k) => {
      const [L, a, b, n] = sums[k];
      return n ? [L / n, a / n, b / n] : c;
    });
  }
  return palette;
}

/**
 * `lab` in the result has texture melted but edges untouched, so later steps
 * can still measure how sharp an edge was in the source.
 */
export function flatten(pixels, { smoothing = 1, colours = 12 } = {}) {
  const { width, height } = pixels;
  const { lab, texture, melted } = meltTexture(toLab(pixels), width, height, smoothing);
  let smooth = lab;
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    smooth = bilateral(smooth, width, height, 3, SMOOTH_COLOUR * smoothing);
    smooth = bilateral(smooth, width, height, width * 3, SMOOTH_COLOUR * smoothing);
  }
  const palette = quantise(smooth, width, height, colours);
  const labels = new Uint8Array(width * height);
  for (let i = 0; i < labels.length; i++) {
    labels[i] = nearest(palette, smooth[i * 3], smooth[i * 3 + 1], smooth[i * 3 + 2]);
  }
  return { lab, labels, palette, width, height, texture, melted };
}
