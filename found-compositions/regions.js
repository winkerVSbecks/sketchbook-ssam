/** Step 2: group flat colour into regions, drop the lettering, merge what is not clearly separate. */

/** Regions below this share of the image never survive. */
const SPECK = 0.0002;
/** Regions thinner than this many pixels count for less, so rules and hairlines merge away. */
const THIN = 12;
/** Merging stops at the first pair costlier than this: a clearly visible edge. */
const MERGE_STOP = 2e-5;

const GLYPH_MIN_HEIGHT = 6;
const GLYPH_MAX_WIDTH = 2.5;
const GLYPH_CONTRAST = 0.2;
/** Marks this close in colour can belong to one word. */
const GLYPH_ALIKE = 0.12;
const ROW_MIN = 3;
const ROW_HEIGHT_SPREAD = 0.35;
const ROW_BASELINE = 0.2;
const ROW_GAP = 1.5;
/** Glow: a region this small, this full of lettering, with an edge this soft. */
const GLOW_AREA = 0.15;
const GLOW_TEXT = 0.15;
const GLOW_STEP = 0.15;
const RECTANGLE_FILL = 0.92;
const ELLIPSE_MISS = 0.06;
/** Members this alike are a repeated shape, such as windows, not a word. */
const REPEAT_SPREAD = 0.1;

/** Joins touching pixels of one label. Ids run in the order regions are first met. */
function components(labels, width, height) {
  const parent = new Int32Array(labels.length);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const left = x > 0 && labels[i - 1] === labels[i];
      const up = y > 0 && labels[i - width] === labels[i];
      if (left) {
        const a = find(i - 1);
        if (up) {
          const b = find(i - width);
          parent[Math.max(a, b)] = Math.min(a, b);
          parent[i] = Math.min(a, b);
        } else {
          parent[i] = a;
        }
      } else {
        parent[i] = up ? find(i - width) : i;
      }
    }
  }
  const ids = new Int32Array(labels.length);
  let count = 0;
  for (let i = 0; i < labels.length; i++) {
    const root = find(i);
    ids[i] = root === i ? count++ : ids[root];
  }
  return { ids, count };
}

function measure(ids, count, width, height) {
  const boxes = Array.from({ length: count }, () => ({
    area: 0,
    x0: width,
    y0: height,
    x1: 0,
    y1: 0,
    first: -1,
  }));
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const b = boxes[ids[i]];
      if (b.first < 0) b.first = i;
      b.area++;
      if (x < b.x0) b.x0 = x;
      if (x >= b.x1) b.x1 = x + 1;
      if (y < b.y0) b.y0 = y;
      if (y >= b.y1) b.y1 = y + 1;
    }
  }
  return boxes;
}

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

function isEllipse(box, id, ids, width) {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  let miss = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inEllipse = ((x + 0.5) / w - 0.5) ** 2 + ((y + 0.5) / h - 0.5) ** 2 <= 0.25;
      if (inEllipse !== (ids[(box.y0 + y) * width + box.x0 + x] === id)) miss++;
    }
  }
  return miss / (w * h) < ELLIPSE_MISS;
}

/** Lightness just outside a mark, or null when the mark does not stand out on most sides. */
function surround(box, lightness, lab, isInk, width, height) {
  const pad = Math.max(2, Math.round((box.y1 - box.y0) * 0.08));
  const seen = [];
  const look = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (!isInk(p)) seen.push(lab[p * 3]);
  };
  for (let x = box.x0; x < box.x1; x++) {
    look(x, box.y0 - pad);
    look(x, box.y1 + pad - 1);
  }
  for (let y = box.y0; y < box.y1; y++) {
    look(box.x0 - pad, y);
    look(box.x1 + pad - 1, y);
  }
  const apart = seen.filter((L) => Math.abs(L - lightness) > GLYPH_CONTRAST);
  if (apart.length < seen.length * 0.7 || apart.length === 0) return null;
  return median(apart);
}

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= GLYPH_ALIKE;

/** Rows of three or more marks of one colour, alike in height, level at the foot or the head. */
function rows(marks) {
  const parent = marks.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  marks.sort((a, b) => a.x0 - b.x0 || a.first - b.first);
  for (let i = 0; i < marks.length; i++) {
    const a = marks[i];
    const ha = a.y1 - a.y0;
    for (let j = i + 1; j < marks.length; j++) {
      const b = marks[j];
      if (b.x0 - a.x1 > ha * ROW_GAP * 1.6) {
        if (b.x0 - a.x0 > ha * 6) break;
        continue;
      }
      const hb = b.y1 - b.y0;
      const h = Math.max(ha, hb);
      if (Math.abs(ha - hb) > h * ROW_HEIGHT_SPREAD) continue;
      const level = Math.min(Math.abs(a.y1 - b.y1), Math.abs(a.y0 - b.y0));
      if (level > h * ROW_BASELINE || !near(a.colour, b.colour)) continue;
      if (b.x0 - a.x1 > h * ROW_GAP || b.x0 < a.x0 + (a.x1 - a.x0) * 0.5) continue;
      parent[find(j)] = find(i);
    }
  }
  const groups = new Map();
  marks.forEach((m, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(m);
  });
  return [...groups.values()].filter((g) => g.length >= ROW_MIN);
}

const alike = (values) => {
  const mid = median(values);
  return values.every((v) => Math.abs(v - mid) <= mid * REPEAT_SPREAD);
};

function isRepeatedShape(row, ids, width) {
  if (
    alike(row.map((m) => m.x1 - m.x0)) &&
    alike(row.map((m) => m.y1 - m.y0)) &&
    alike(row.map((m) => m.area))
  ) {
    return true;
  }
  const fill = (m) => m.area / ((m.x1 - m.x0) * (m.y1 - m.y0));
  return (
    row.every((m) => fill(m) > RECTANGLE_FILL) || row.every((m) => isEllipse(m, m.id, ids, width))
  );
}

/** Ids of regions inside a row of letters and of its colour: letters that split in two. */
function fragments(row, regions) {
  const x0 = Math.min(...row.map((m) => m.x0));
  const x1 = Math.max(...row.map((m) => m.x1));
  const y0 = Math.min(...row.map((m) => m.y0));
  const y1 = Math.max(...row.map((m) => m.y1));
  const slack = (y1 - y0) * 0.1;
  const colour = [0, 1, 2].map((k) => median(row.map((m) => m.colour[k])));
  return regions
    .filter((r) => r.x0 >= x0 - slack * 7 && r.x1 <= x1 + slack * 7)
    .filter((r) => r.y0 >= y0 - slack && r.y1 <= y1 + slack && near(r.colour, colour))
    .map((r) => r.id);
}

/** Whether a region could be a letter, going by its box alone. */
function couldBeGlyph(box, height) {
  const h = box.y1 - box.y0;
  return h >= GLYPH_MIN_HEIGHT && h <= height * 0.9 && box.x1 - box.x0 <= h * GLYPH_MAX_WIDTH;
}

/**
 * Adds every pixel of likely lettering to `mask`, at any size. `halo` also takes
 * the soft pixels round each letter. Returns whether it found any.
 */
function markRows(marks, ids, lab, width, height, mask, halo, all = []) {
  let found = false;
  for (const row of rows(marks)) {
    const members = new Set(row.map((m) => m.id));
    const isInk = (p) => members.has(ids[p]);
    const ground = row.map((m) => surround(m, m.colour[0], lab, isInk, width, height));
    if (ground.filter((g) => g !== null).length < ROW_MIN) continue;
    if (isRepeatedShape(row, ids, width)) continue;
    row.forEach((m, i) => {
      found = true;
      const pad = Math.max(2, Math.round((m.y1 - m.y0) * 0.06));
      for (let y = Math.max(0, m.y0 - pad); y < Math.min(height, m.y1 + pad); y++) {
        for (let x = Math.max(0, m.x0 - pad); x < Math.min(width, m.x1 + pad); x++) {
          const p = y * width + x;
          const share = (lab[p * 3] - ground[i]) / (m.colour[0] - ground[i]);
          if (ids[p] === m.id || (halo && ground[i] !== null && share > 0.25)) mask[p] = 1;
        }
      }
    });
    const pieces = new Set(fragments(row, all));
    if (pieces.size > 0) for (let p = 0; p < ids.length; p++) if (pieces.has(ids[p])) mask[p] = 1;
  }
  return found;
}

/** Lettering in one flat colour, found before anything merges. */
function findText({ labels, palette, lab, width, height }) {
  const mask = new Uint8Array(labels.length);
  const { ids, count } = components(labels, width, height);
  const byLabel = palette.map(() => []);
  measure(ids, count, width, height).forEach((box, id) => {
    const label = labels[box.first];
    if (couldBeGlyph(box, height)) byLabel[label].push({ ...box, id, colour: palette[label] });
  });
  for (const marks of byLabel) markRows(marks, ids, lab, width, height, mask, true);
  return mask;
}

/** Masked pixels take the label of the nearest pixel outside the mask. */
function dissolve(flat, mask) {
  const { width, height, palette } = flat;
  const labels = flat.labels.slice();
  const lab = flat.lab.slice();
  const open = mask.slice();
  const queue = new Int32Array(labels.length);
  let tail = 0;
  for (let i = 0; i < labels.length; i++) {
    if (open[i]) continue;
    const x = i % width;
    if (
      (x > 0 && open[i - 1]) ||
      (x < width - 1 && open[i + 1]) ||
      (i >= width && open[i - width]) ||
      (i < labels.length - width && open[i + width])
    ) {
      queue[tail++] = i;
    }
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % width;
    const take = (j) => {
      if (!open[j]) return;
      open[j] = 0;
      labels[j] = labels[i];
      lab.set(palette[labels[i]], j * 3);
      queue[tail++] = j;
    };
    if (x > 0) take(i - 1);
    if (x < width - 1) take(i + 1);
    if (i >= width) take(i - width);
    if (i < labels.length - width) take(i + width);
  }
  return { ...flat, labels, lab };
}

/** Smallest first by cost, then by region ids, so equal costs always resolve the same way. */
class Heap {
  items = [];
  before(a, b) {
    return a.cost !== b.cost ? a.cost < b.cost : a.a !== b.a ? a.a < b.a : a.b < b.b;
  }
  push(item) {
    const { items } = this;
    let i = items.push(item) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!this.before(item, items[up])) break;
      items[i] = items[up];
      i = up;
    }
    items[i] = item;
  }
  pop() {
    const { items } = this;
    const top = items[0];
    const last = items.pop();
    if (items.length === 0) return top;
    let i = 0;
    for (;;) {
      let next = i * 2 + 1;
      if (next >= items.length) break;
      if (next + 1 < items.length && this.before(items[next + 1], items[next])) next++;
      if (!this.before(items[next], last)) break;
      items[i] = items[next];
      i = next;
    }
    items[i] = last;
    return top;
  }
}

/**
 * A border whose two sides differ by less than this in the source is no edge at
 * all, only the place where a gradient was cut into bands.
 */
const NO_EDGE = 0.012;

/**
 * Joins neighbours, cheapest pair first.
 *
 * @param options.maxRegions keep merging past clear edges until this few remain
 * @param options.reach pixels to look either side of a border for its colour step, so an
 *   enlarged, soft edge still reads as one step
 * @param options.speck regions below this share of the image never survive
 * @param options.thin nor do regions thinner than this many pixels
 */
export function mergeRegions(flat, { maxRegions = 0, reach = 2, speck = SPECK, thin = 0 } = {}) {
  const { labels, palette, lab, width, height } = flat;
  const { ids, count } = components(labels, width, height);
  const total = labels.length;
  const nodes = Array.from({ length: count }, () => ({
    area: 0,
    colour: [0, 0, 0],
    rim: 0,
    touching: new Map(),
    alive: true,
    offeredAt: 0,
  }));

  // `drift` is the signed change from the lower-numbered region to the higher:
  // grain cancels out of it, and a real edge does not.
  const meet = (a, b, from, to) => {
    const link = nodes[a].touching.get(b) ?? { length: 0, step: 0, drift: [0, 0, 0] };
    const sign = a < b ? 1 : -1;
    const change = [0, 1, 2].map((c) => lab[to * 3 + c] - lab[from * 3 + c]);
    link.length++;
    link.step += Math.hypot(...change);
    for (let c = 0; c < 3; c++) link.drift[c] += change[c] * sign;
    nodes[a].touching.set(b, link);
    nodes[b].touching.set(a, link);
    nodes[a].rim++;
    nodes[b].rim++;
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const node = nodes[ids[i]];
      if (node.area++ === 0) node.colour = palette[labels[i]];
      if (x === 0 || x === width - 1) node.rim++;
      if (y === 0 || y === height - 1) node.rim++;
      if (x < width - 1 && ids[i] !== ids[i + 1]) {
        const from = i - Math.min(x, reach);
        const to = i + Math.min(width - 1 - x, reach + 1);
        meet(ids[i], ids[i + 1], from, to);
      }
      if (y < height - 1 && ids[i] !== ids[i + width]) {
        const from = i - Math.min(y, reach) * width;
        const to = i + Math.min(height - 1 - y, reach + 1) * width;
        meet(ids[i], ids[i + width], from, to);
      }
    }
  }

  const thickness = (n) => (2 * n.area) / n.rim;
  const size = (n) => (n.area / total) * Math.min(1, thickness(n) / THIN);
  const isScrap = (n) => n.area < total * speck || thickness(n) < thin;
  const heap = new Heap();
  const price = (A, B, link) => {
    const apart = Math.hypot(
      A.colour[0] - B.colour[0],
      A.colour[1] - B.colour[1],
      A.colour[2] - B.colour[2],
    );
    const cost = apart * Math.min(size(A), size(B)) * (link.step / link.length);
    const isEdge = Math.hypot(...link.drift) >= NO_EDGE * link.length;
    return !isEdge || isScrap(A) || isScrap(B) ? cost * 1e-4 : cost;
  };
  const offer = (i, j) => {
    const a = Math.min(i, j);
    const b = Math.max(i, j);
    heap.push({ cost: price(nodes[a], nodes[b], nodes[a].touching.get(b)), a, b });
  };
  nodes.forEach((n, i) => {
    n.offeredAt = n.area;
    n.touching.forEach((_, j) => j > i && offer(i, j));
  });

  const into = new Int32Array(count).map((_, i) => i);
  let alive = count;
  let forced = 0;
  while (heap.items.length > 0) {
    const next = heap.pop();
    const A = nodes[next.a];
    const B = nodes[next.b];
    if (!A.alive || !B.alive) continue;
    const cost = price(A, B, A.touching.get(next.b));
    if (cost > next.cost * 1.001) {
      heap.push({ ...next, cost });
      continue;
    }
    if (cost > MERGE_STOP) {
      if (alive <= maxRegions || maxRegions === 0) break;
      forced += Math.min(A.area, B.area) / total;
    }
    const [keep, gone] = A.area >= B.area ? [next.a, next.b] : [next.b, next.a];
    const K = nodes[keep];
    const G = nodes[gone];
    const area = K.area + G.area;
    K.colour = K.colour.map((c, k) => (c * K.area + G.colour[k] * G.area) / area);
    const shared = K.touching.get(gone).length;
    K.rim += G.rim - shared * 2;
    K.area = area;
    K.touching.delete(gone);
    const moved = [];
    G.touching.forEach((link, k) => {
      if (k === keep) return;
      moved.push(k);
      nodes[k].touching.delete(gone);
      const had = K.touching.get(k);
      const turned = gone < k === keep < k ? 1 : -1;
      const joined = {
        length: link.length + (had?.length ?? 0),
        step: link.step + (had?.step ?? 0),
        drift: link.drift.map((d, c) => d * turned + (had?.drift[c] ?? 0)),
      };
      K.touching.set(k, joined);
      nodes[k].touching.set(keep, joined);
    });
    G.alive = false;
    G.touching.clear();
    into[gone] = keep;
    alive--;
    // Re-pricing every neighbour on every merge is far too slow for a page
    // ground with thousands of specks. Only do it once a region has really grown.
    if (K.area > K.offeredAt * 1.1) {
      K.offeredAt = K.area;
      K.touching.forEach((_, k) => offer(keep, k));
    } else {
      for (const k of moved) offer(keep, k);
    }
  }

  const find = (i) => {
    while (into[i] !== i) {
      into[i] = into[into[i]];
      i = into[i];
    }
    return i;
  };
  const order = new Map();
  for (let i = 0; i < count; i++) {
    const root = find(i);
    if (!order.has(root)) order.set(root, order.size);
    into[i] = root;
  }
  const final = new Int32Array(total);
  for (let i = 0; i < total; i++) final[i] = order.get(into[ids[i]]);
  const boxes = measure(final, order.size, width, height);
  const regions = [...order.keys()].map((root, id) => {
    const { area, x0, y0, x1, y1 } = boxes[id];
    return { id, area, colour: nodes[root].colour, x0, y0, x1, y1 };
  });
  return { ids: final, regions, forced };
}

/** Adds small, soft-edged regions that mostly surround lettering: its glow. Returns whether any. */
function markGlow({ ids, regions, lab }, width, height, mask) {
  const text = new Int32Array(regions.length);
  const step = new Float64Array(regions.length);
  const rim = new Int32Array(regions.length);
  const add = (i, j, from, to) => {
    const d = Math.hypot(
      lab[from * 3] - lab[to * 3],
      lab[from * 3 + 1] - lab[to * 3 + 1],
      lab[from * 3 + 2] - lab[to * 3 + 2],
    );
    for (const id of [ids[i], ids[j]]) {
      step[id] += d;
      rim[id]++;
    }
  };
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      text[ids[i]] += mask[i];
      if (x > 1 && x < width - 3 && ids[i] !== ids[i + 1]) add(i, i + 1, i - 1, i + 2);
      if (y > 1 && y < height - 3 && ids[i] !== ids[i + width]) {
        add(i, i + width, i - width, i + width * 2);
      }
    }
  }
  const glows = regions.map(
    (r) =>
      r.area < ids.length * GLOW_AREA &&
      text[r.id] > r.area * GLOW_TEXT &&
      step[r.id] < rim[r.id] * GLOW_STEP,
  );
  if (!glows.includes(true)) return false;
  for (let i = 0; i < ids.length; i++) if (glows[ids[i]]) mask[i] = 1;
  return true;
}

/** Regions of the whole image, with lettering found and dissolved. */
export function buildRegions(flat, options) {
  const { width, height } = flat;
  const settle = (mask) => {
    const clean = mask.includes(1) ? dissolve(flat, mask) : flat;
    return { ...mergeRegions(clean, options), lab: clean.lab };
  };
  const mask = findText(flat);
  let result = settle(mask);
  // Letters painted in several tones only look like letters once they have merged.
  const { regions, ids, lab } = result;
  const marks = regions.filter((r) => couldBeGlyph(r, height));
  if (markRows(marks, ids, lab, width, height, mask, false, regions)) result = settle(mask);
  if (markGlow(result, width, height, mask)) result = settle(mask);
  return { ...result, textMask: mask, width, height };
}
