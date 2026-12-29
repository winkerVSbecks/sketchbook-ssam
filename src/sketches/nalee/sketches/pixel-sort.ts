import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { randomPalette } from '../../../colors';
import { makeDomain } from '../domain';
import { createNaleeSystem } from '../nalee-system';
import type { DomainToWorld, Walker, WalkerType } from '../types';

/**
 * Pixel sorting along nalee.
 *
 * 1. Draw a picture, then fill the canvas with nalee walkers.
 * 2. The walkers move the pixels under their bodies, in one of two ways:
 *    - drag: each lane across the body picks up a pixel, smears it along the
 *      path until its grip runs out, then picks up the one it has reached.
 *    - sort: the body puts all the pixels it has reached in order, from tail to
 *      head. They only trade places, so it holds the same pixels as before.
 * 3. The pixels between the bodies are never touched, so the picture stays
 *    readable in the gaps.
 *
 * Drop an image anywhere on the page to use it as the picture. The canvas takes
 * its shape.
 */

const config = {
  seed: 4,
  mode: 'drag' as Mode,
  // walkers
  // along the shorter side of the canvas
  cells: 72,
  walkerCount: 30,
  walkerType: 'mixed' as WalkerType,
  flat: true,
  // body width as a fraction of the distance between walkers
  body: 0.72,
  // walkers with fewer cells than this leave their pixels alone
  shortest: 3,
  // dragging: the furthest a lane carries one pixel, in cells
  reach: 24,
  // how much sooner than that a lane may let go; 0 lets go of all lanes at once
  fray: 0.6,
  holds: 'anything' as Holds,
  // sorting
  sortBy: 'lightness' as SortKey,
  order: 'light head' as Order,
  track: 'whole body' as Track,
  // cells that are sorted together; 0 sorts the whole length
  run: 0,
  // picture
  source: 'forms' as Source,
  sourceSeed: 20,
  paletteSeed: 30,
  forms: 5,
  shade: 0.6,
  pixel: 1,
  // motion
  grow: true,
  progress: 1,
};
// shorter side of the canvas
const SIDE = 1080;
const START = structuredClone(config);

type Mode = 'drag' | 'sort';
// `lightest` and `darkest` swap for a better pixel as soon as they reach one
type Holds = 'anything' | 'lightest' | 'darkest';
type SortKey = 'lightness' | 'hue' | 'saturation';
type Order = 'light head' | 'dark head' | 'either';
type Track = 'whole body' | 'lanes';
type Source = 'forms' | 'gradient' | 'bands' | 'image';
type Pt = [number, number];
type RGB = [number, number, number];

const options = (...values: string[]) => Object.fromEntries(values.map((v) => [v, v]));

/* ---- The picture ---- */

function toRgb(css: string): RGB {
  const c = document.createElement('canvas').getContext('2d')!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

/** Signed distance to one of a few plain forms, in units of the page. */
function makeForm(kind: number): (x: number, y: number) => number {
  const cx = Random.range(0.15, 0.85);
  const cy = Random.range(0.15, 0.85);
  const angle = Random.range(0, Math.PI * 2);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const r = Random.range(0.18, 0.32);
  return (x, y) => {
    const u = (x - cx) * cos + (y - cy) * sin;
    const v = (y - cy) * cos - (x - cx) * sin;
    if (kind % 4 === 0) return Math.hypot(u, v) - r;
    if (kind % 4 === 1) return Math.max(Math.abs(u) - 0.6, Math.abs(v) - r * 0.35);
    if (kind % 4 === 2) return Math.abs(Math.hypot(u, v) - r) - r * 0.3;
    return Math.max(Math.abs(u), Math.abs(v)) - r * 0.75;
  };
}

/** Colour of the generated picture at a point, 0 to 1 on both axes. */
function makePicture(): (x: number, y: number) => RGB {
  Random.setSeed(config.paletteSeed);
  const colors = (Random.shuffle(randomPalette()) as string[]).map(toRgb);
  Random.setSeed(config.sourceSeed);

  if (config.source === 'gradient') {
    const spots = Array.from({ length: Math.max(config.forms, 2) }, (_, i) => ({
      x: Random.value(),
      y: Random.value(),
      color: colors[i % colors.length],
    }));
    return (x, y) => {
      const sum: RGB = [0, 0, 0];
      let total = 0;
      for (const spot of spots) {
        const w = 1 / (0.002 + ((x - spot.x) ** 2 + (y - spot.y) ** 2) ** 1.5);
        for (let k = 0; k < 3; k++) sum[k] += w * spot.color[k];
        total += w;
      }
      return [sum[0] / total, sum[1] / total, sum[2] / total];
    };
  }

  /** Lightens one side of a flat colour and darkens the other. */
  const shaded = (color: RGB, along: number): RGB => {
    const t = Math.max(-1, Math.min(1, along)) * config.shade;
    return color.map((v) => (t > 0 ? v + (255 - v) * t : v * (1 + t))) as RGB;
  };

  if (config.source === 'bands') {
    const angle = Random.range(0, Math.PI);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const count = config.forms * 2;
    return (x, y) => {
      const at = ((x - 0.5) * cos + (y - 0.5) * sin + 0.75) * (count / 1.5);
      const band = Math.floor(at);
      return shaded(
        colors[((band % colors.length) + colors.length) % colors.length],
        (at - band) * 2 - 1,
      );
    };
  }

  const forms = Array.from({ length: config.forms }, (_, i) => {
    const angle = Random.range(0, Math.PI * 2);
    return {
      distance: makeForm(i),
      color: colors[1 + (i % (colors.length - 1))],
      cos: Math.cos(angle),
      sin: Math.sin(angle),
    };
  });
  return (x, y) => {
    for (let i = forms.length - 1; i >= 0; i--) {
      const f = forms[i];
      if (f.distance(x, y) < 0) {
        return shaded(f.color, ((x - 0.5) * f.cos + (y - 0.5) * f.sin) * 2);
      }
    }
    return shaded(colors[0], y * 2 - 1);
  };
}

function paint(width: number, height: number, image: ImageBitmap | null): ImageData {
  const canvas = new OffscreenCanvas(width, height);
  const c = canvas.getContext('2d')!;
  if (config.source === 'image' && image) {
    // the canvas has taken the image's shape, so nothing is cropped
    c.imageSmoothingQuality = 'high';
    c.drawImage(image, 0, 0, width, height);
    return c.getImageData(0, 0, width, height);
  }
  const picture = makePicture();
  const data = c.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const [r, g, b] = picture(((i % width) + 0.5) / width, (Math.floor(i / width) + 0.5) / height);
    data.data.set([r, g, b, 255], i * 4);
  }
  return data;
}

/* ---- The bodies ---- */

/** Pixels that are moved together. */
interface Strip {
  // where its pixels are, from tail to head
  slots: Uint32Array;
  // how far along the body each slot is
  along: Float32Array;
  // indices into `slots`. Sorting: the same pixels in order. Dragging: the
  // pixel that ends up in each slot.
  from: Uint32Array;
  walker: number;
}

function makeWalkers(width: number, height: number): { bodies: Pt[][]; cell: number } {
  Random.setSeed(config.seed);
  const cell = Math.min(width, height) / config.cells;
  const columns = Math.floor(width / cell + 1e-6);
  const rows = Math.floor(height / cell + 1e-6);
  // what is left over when the longer side is not a whole number of cells
  const left = (width - columns * cell) / 2;
  const top = (height - rows * cell) / 2;
  // walkers run through the middle of the cells, so the pattern fills the canvas
  const domainToWorld: DomainToWorld = (x, y) => [
    left + (x + 0.5) * cell,
    top + (y + 0.5) * cell,
  ];
  // a domain includes both of its ends
  const resolution = [columns - 1, rows - 1];
  const system = createNaleeSystem(
    makeDomain(resolution, domainToWorld),
    {
      resolution,
      size: cell,
      stepSize: cell / 3,
      walkerCount: config.walkerCount,
      flat: config.flat,
      padding: 0,
      pathStyle: 'solidStyle',
      walkerType: config.walkerType,
      quiet: true,
    },
    domainToWorld,
  );
  const bodies = system.walkers
    .filter((walker: Walker) => walker.path.length >= config.shortest)
    .map((walker: Walker) => walker.path.map(({ x, y }) => domainToWorld(x, y) as Pt));
  return { bodies, cell };
}

function makeStrips(bodies: Pt[][], cell: number, picture: ImageData): Strip[] {
  const { width, height, data } = picture;
  const radius = (cell * config.body) / 2;
  const nearest = new Float32Array(width * height).fill(Infinity);
  const along = new Float32Array(width * height);
  const lane = new Int16Array(width * height);
  const owner = new Int32Array(width * height).fill(-1);

  // Give every pixel under a body its place along that body
  bodies.forEach((body, w) => {
    const last = Math.max(body.length - 2, 0);
    for (let i = 0; i <= last; i++) {
      const a = body[i];
      const b = body[i + 1] ?? [a[0] + 1e-3, a[1]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[0] - a[0]) / length;
      const dy = (b[1] - a[1]) / length;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - radius));
      const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0]) + radius));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - radius));
      const y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1]) + radius));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5 - a[0];
          const py = y + 0.5 - a[1];
          const t = px * dx + py * dy;
          const on = Math.max(0, Math.min(length, t));
          const d = Math.hypot(px - on * dx, py - on * dy);
          const at = y * width + x;
          if (d > radius || d >= nearest[at]) continue;
          nearest[at] = d;
          owner[at] = w;
          // the round ends reach past the path; everywhere else a pixel stays on it
          const open = (t < 0 && i === 0) || (t > length && i === last);
          along[at] = i * cell + (open ? t : on);
          // lanes bend round the outside of a corner with the body
          const side = px * dy - py * dx;
          lane[at] = Math.floor(open ? side : Math.sign(side) * d);
        }
      }
    }
  });

  const groups = new Map<string, number[]>();
  for (let at = 0; at < owner.length; at++) {
    if (owner[at] < 0) continue;
    const byRun = config.mode === 'sort' && config.run > 0;
    const run = byRun ? Math.floor(Math.max(0, along[at]) / (config.run * cell)) : 0;
    const byLane = config.mode === 'drag' || config.track === 'lanes';
    const key = `${owner[at]}/${run}/${byLane ? lane[at] : 0}`;
    const group = groups.get(key);
    if (group) group.push(at);
    else groups.set(key, [at]);
  }

  // `either` flips a coin per walker
  Random.setSeed(config.seed);
  const flipped = bodies.map(() =>
    config.order === 'either' ? Random.boolean() : config.order === 'dark head',
  );

  return [...groups].map(([key, pixels]) => {
    const walker = parseInt(key);
    const slots = Uint32Array.from(pixels.sort((a, b) => along[a] - along[b] || a - b));
    const place = { slots, along: Float32Array.from(slots, (at) => along[at]), walker };
    if (config.mode === 'drag') return { ...place, from: drag(place, data, cell) };

    // key, colour and slot packed in one number, which sorts much faster than
    // a comparator: 8 + 24 + 21 bits fit a double exactly
    const packed = Float64Array.from(slots, (at, i) => {
      const [r, g, b] = [data[at * 4], data[at * 4 + 1], data[at * 4 + 2]];
      const value = measure(config.sortBy, r, g, b);
      const colour = r * 65536 + g * 256 + b;
      return ((flipped[walker] ? 255 - value : value) * 2 ** 24 + colour) * 2 ** 21 + i;
    }).sort();
    return { ...place, from: Uint32Array.from(packed, (v) => v % 2 ** 21) };
  });
}

/** Which pixel one lane of a body leaves in each slot as it is dragged from tail to head. */
function drag(
  { slots, along }: Pick<Strip, 'slots' | 'along'>,
  data: ImageData['data'],
  cell: number,
): Uint32Array {
  const grip = () => config.reach * cell * (1 - config.fray * Random.value());
  const value = (i: number) => {
    const at = slots[i] * 4;
    return measure('lightness', data[at], data[at + 1], data[at + 2]);
  };
  const better = (i: number, held: number) =>
    config.holds === 'lightest'
      ? value(i) > value(held)
      : config.holds === 'darkest' && value(i) < value(held);

  let held = 0;
  let until = along[0] + grip();
  return Uint32Array.from(slots, (_, i) => {
    if (along[i] > until || better(i, held)) {
      held = i;
      until = along[i] + grip();
    }
    return held;
  });
}

/** What pixels are compared by, 0 to 255. */
function measure(by: SortKey, r: number, g: number, b: number): number {
  if (by === 'lightness') return Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (by === 'saturation') return max ? Math.round((range / max) * 255) : 0;
  if (!range) return 0;
  const sector =
    max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return Math.round((sector / 6) * 255);
}

/** Moves the pixels each body has reached: `progress` is how much of its length it has grown. */
function movePixels(
  from: ImageData,
  to: ImageData,
  strips: Strip[],
  lengths: number[],
  radius: number,
  progress: number,
) {
  const source = new Uint32Array(from.data.buffer);
  const target = new Uint32Array(to.data.buffer);
  target.set(source);
  for (const { slots, along, from: order, walker } of strips) {
    // the round ends reach a radius past the path on both sides
    const head =
      progress >= 1 ? Infinity : (lengths[walker] + radius * 2) * progress - radius;
    let held = slots.length;
    if (head !== Infinity) {
      let low = 0;
      while (low < held) {
        const middle = (low + held) >> 1;
        if (along[middle] < head) low = middle + 1;
        else held = middle;
      }
    }
    if (config.mode === 'drag') {
      for (let i = 0; i < held; i++) target[slots[i]] = source[slots[order[i]]];
      continue;
    }
    for (let i = 0, slot = 0; slot < held; i++) {
      if (order[i] < held) target[slots[slot++]] = source[slots[order[i]]];
    }
  }
}

const ease = (t: number) => t * t * (3 - 2 * t);

/** Starts fully grown, unravels, then grows back, so a recording loops. */
function growth(playhead: number): number {
  if (playhead < 0.15) return 1;
  if (playhead < 0.4) return 1 - ease((playhead - 0.15) / 0.25);
  if (playhead < 0.45) return 0;
  if (playhead < 0.95) return ease((playhead - 0.45) / 0.5);
  return 1;
}

/** The canvas takes the shape of a loaded image; generated pictures are square. */
function dimensions(image: ImageBitmap | null): [number, number] {
  if (config.source !== 'image' || !image) return [SIDE, SIDE];
  const scale = SIDE / Math.min(image.width, image.height);
  // mp4 needs even sides
  const even = (v: number) => Math.round((v * scale) / 2) * 2;
  return [even(image.width), even(image.height)];
}

export const sketch = ({ wrap, context, render, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const page = document.createElement('canvas');
  const pageContext = page.getContext('2d')!;
  let image: ImageBitmap | null = null;
  let picture: ImageData;
  let result: ImageData;
  let strips: Strip[] = [];
  let lengths: number[] = [];
  let radius = 0;
  let shown = -1;
  let shape: [number, number] = [SIDE, SIDE];

  function build() {
    const [width, height] = dimensions(image);
    page.width = Math.round(width / config.pixel);
    page.height = Math.round(height / config.pixel);
    picture = paint(page.width, page.height, image);
    result = new ImageData(page.width, page.height);
    const { bodies, cell } = makeWalkers(page.width, page.height);
    radius = (cell * config.body) / 2;
    lengths = bodies.map((body) => (body.length - 1) * cell);
    strips = makeStrips(bodies, cell, picture);
    shown = -1;
    if (width !== shape[0] || height !== shape[1]) {
      shape = [width, height];
      props.update({ dimensions: shape });
      // has ssam fit the new shape into the page
      window.dispatchEvent(new Event('resize'));
    }
  }
  build();

  let refreshing = false;
  function refreshPane() {
    refreshing = true;
    pane.refresh();
    refreshing = false;
  }

  const pane = new Pane({ title: 'Nalee Pixel Sort' }) as any;
  pane.containerElem_.style.zIndex = 1;

  pane.addBinding(config, 'mode', { options: options('drag', 'sort') });

  const walkers = pane.addFolder({ title: 'Walkers' });
  walkers.addBinding(config, 'seed', { min: 1, max: 9999, step: 1 });
  walkers.addBinding(config, 'cells', { min: 10, max: 90, step: 1 });
  walkers.addBinding(config, 'walkerCount', { label: 'walkers', min: 1, max: 120, step: 1 });
  walkers.addBinding(config, 'walkerType', { label: 'type', options: options('mixed', 'turning') });
  walkers.addBinding(config, 'flat', { label: 'no squiggles' });
  walkers.addBinding(config, 'body', { label: 'body width', min: 0.1, max: 1, step: 0.01 });
  walkers.addBinding(config, 'shortest', { label: 'shortest', min: 1, max: 20, step: 1 });

  const dragging = pane.addFolder({ title: 'Dragging' });
  dragging.addBinding(config, 'reach', { min: 1, max: 80, step: 1 });
  dragging.addBinding(config, 'fray', { min: 0, max: 1, step: 0.01 });
  dragging.addBinding(config, 'holds', { options: options('anything', 'lightest', 'darkest') });

  const sorting = pane.addFolder({ title: 'Sorting' });
  sorting.addBinding(config, 'sortBy', {
    label: 'sort by',
    options: options('lightness', 'hue', 'saturation'),
  });
  sorting.addBinding(config, 'order', { options: options('light head', 'dark head', 'either') });
  sorting.addBinding(config, 'track', { options: options('whole body', 'lanes') });
  sorting.addBinding(config, 'run', { label: 'run (0 = all)', min: 0, max: 40, step: 1 });

  const source = pane.addFolder({ title: 'Picture' });
  source.addBinding(config, 'source', { options: options('forms', 'gradient', 'bands', 'image') });
  source.addBinding(config, 'sourceSeed', { label: 'picture seed', min: 1, max: 999, step: 1 });
  source.addBinding(config, 'paletteSeed', { label: 'colour seed', min: 1, max: 999, step: 1 });
  source.addBinding(config, 'forms', { label: 'parts', min: 1, max: 12, step: 1 });
  source.addBinding(config, 'shade', { min: 0, max: 1, step: 0.01 });
  source.addBinding(config, 'pixel', { label: 'pixel size', min: 1, max: 8, step: 1 });
  source.addButton({ title: 'Load an image (or drop one)' }).on('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => loadImage(input.files);
    input.click();
  });

  const motion = pane.addFolder({ title: 'Motion' });
  motion.addBinding(config, 'grow');
  motion.addBinding(config, 'progress', { min: 0, max: 1, step: 0.01 });

  pane.addButton({ title: 'Reset' }).on('click', () => {
    Object.assign(config, structuredClone(START));
    refreshPane();
    apply();
  });

  function apply() {
    build();
    render();
  }

  async function loadImage(files?: FileList | null) {
    const file = Array.from(files ?? []).find(({ type }) => type.startsWith('image/'));
    if (!file) return;
    try {
      image = await createImageBitmap(file);
    } catch {
      console.warn(`${file.name} is not an image this browser can read`);
      return;
    }
    config.source = 'image';
    refreshPane();
    apply();
  }

  // without these the browser leaves the sketch and opens the dropped file
  const onDragOver = (event: DragEvent) => event.preventDefault();
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    loadImage(event.dataTransfer?.files);
  };
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('drop', onDrop);

  pane.on('change', (ev: { last: boolean; target: { key?: string } }) => {
    if (refreshing) return;
    if (ev.target.key === 'grow' || ev.target.key === 'progress') render();
    else if (ev.last) apply();
  });

  wrap.render = ({ playhead, width, height }: SketchProps) => {
    const progress = config.grow ? growth(playhead) : config.progress;
    if (progress !== shown) {
      movePixels(picture, result, strips, lengths, radius, progress);
      pageContext.putImageData(result, 0, 0);
      shown = progress;
    }
    context.imageSmoothingEnabled = false;
    context.drawImage(page, 0, 0, width, height);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIDE, SIDE],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
