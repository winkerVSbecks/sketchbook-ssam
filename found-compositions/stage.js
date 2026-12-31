/** The page: takes an image in, shows the search, fills the shapes, and saves the result. */
import { createLatest, fileFrom, readImage } from './intake.js';
import { createNamer, fileNameOf, rankPaintings, titleOf, toSVG } from './paint.js';

const SEARCH_MS = 2000;
const HOLD_MS = 500;
const ZOOM_MS = 1400;
const FILL_MS = 350;
/** How far everything outside the winning frame fades while it holds. */
const DIM = 0.75;
const WALL = getComputedStyle(document.documentElement).getPropertyValue('--wall');

const COPY = {
  invite: 'Drop an image to get started',
  release: 'Let go to start looking',
  none: 'No composition here. Try something with harder edges.',
  undecodable: 'This browser can’t open that file. Try a JPEG, PNG or WebP.',
  failed: 'Something went wrong with that image. Try another.',
  notAnImage: 'That wasn’t an image file.',
};

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const nameFor = createNamer();
const opening = createLatest();
const searching = createLatest();

/** The image on show and what was found in it. */
let work = null;

// ---------------------------------------------------------------- timing

/** The sequence now playing. Starting another one stops it wherever it is. */
let playing = new AbortController();

function play(sequence) {
  playing.abort();
  playing = new AbortController();
  sequence(playing.signal).catch((error) => {
    if (error.name !== 'AbortError') throw error;
  });
}

/** Calls `step` with 0 to 1 on every frame until the time is up. */
function over(ms, signal, step) {
  return new Promise((resolve, reject) => {
    const began = performance.now();
    const tick = () => {
      if (signal.aborted) return reject(signal.reason);
      const t = Math.min(1, (performance.now() - began) / ms);
      step(t);
      if (t < 1) requestAnimationFrame(tick);
      else resolve();
    };
    tick();
  });
}

const wait = (ms, signal) => over(ms, signal, () => {});
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

// ---------------------------------------------------------------- source image

/** What the canvas shows: zoom 0 is the whole image, 1 is the frame filling the stage. */
let scene = null;

function look(changes) {
  scene = { ...scene, ...changes };
  draw();
}

/** Scale and offset that put a rectangle of the image inside a box on screen. */
function fit(rect, box) {
  const scale = Math.min(box.width / rect.w, box.height / rect.h);
  return {
    scale,
    x: box.left + (box.width - rect.w * scale) / 2 - rect.x * scale,
    y: box.top + (box.height - rect.h * scale) / 2 - rect.y * scale,
  };
}

/** Moves between two views at an even pace, about the one point that stays still. */
function between(a, b, t) {
  const scale = a.scale * (b.scale / a.scale) ** t;
  const change = b.scale - a.scale;
  const part = Math.abs(change) < 1e-6 ? t : (scale - a.scale) / change;
  return { scale, x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part };
}

function draw() {
  if (!scene) return;
  const { bitmap, frame, zoom, dim, whole } = scene;
  const canvas = $('view');
  const ratio = devicePixelRatio;
  const [width, height] = [innerWidth, innerHeight];
  if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
  if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = WALL;
  ctx.fillRect(0, 0, width, height);

  // While searching the image has the whole screen. Afterwards it leaves room for the label.
  const room = whole ? height : $('label').getBoundingClientRect().top;
  const pad = whole ? 0 : 24;
  const box = { left: pad, top: pad, width: width - pad * 2, height: room - pad * 2 };
  let view = fit({ x: 0, y: 0, w: bitmap.width, h: bitmap.height }, box);
  if (zoom) view = between(view, fit(frame, $('stage').getBoundingClientRect()), zoom);

  ctx.drawImage(bitmap, view.x, view.y, bitmap.width * view.scale, bitmap.height * view.scale);
  if (!frame) return;
  const [x, y] = [view.x + frame.x * view.scale, view.y + frame.y * view.scale];
  const [w, h] = [frame.w * view.scale, frame.h * view.scale];
  if (dim) {
    ctx.globalAlpha = dim;
    ctx.fillStyle = WALL;
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.rect(x, y, w, h);
    ctx.fill('evenodd');
    ctx.globalAlpha = 1;
  }
  if (zoom) return;
  for (const [colour, thickness] of [
    ['white', 4],
    ['black', 2],
  ]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = thickness;
    ctx.strokeRect(x, y, w, h);
  }
}

// ---------------------------------------------------------------- screens

/** @param {'drop' | 'searching' | 'painting' | 'source' | 'message'} state */
function show(state) {
  document.body.dataset.state = state;
}

const composition = () => work.compositions[work.at];
const painting = () => composition().paintings[composition().at];

function fill(visible) {
  $('stage').innerHTML = visible ? toSVG(composition(), painting(), { visible }) : '';
}

function label() {
  const { frame, paintings } = composition();
  const { fills, palette } = painting();
  const at = [frame.x, frame.y, frame.w].map(Math.round);
  const key = [work.name, work.size, ...at, ...palette].join('|');
  $('title').textContent = nameFor(key, titleOf(composition(), { fills }));
  $('provenance').textContent =
    `${work.name}, ${at[0]}, ${at[1]}, ${at[2]} × ${Math.round(frame.h)}`;
  $('next').disabled = work.compositions.length < 2;
  $('repaint').disabled = paintings.length < 2;
}

/** Cuts to the finished painting. */
function finish() {
  playing.abort();
  scene = { bitmap: work.bitmap, frame: composition().frame, zoom: 1, dim: 1, whole: false };
  fill(composition().shapes.length);
  label();
  $('reveal').textContent = 'Reveal';
  show('painting');
}

function reset() {
  playing.abort();
  searching.next();
  opening.next();
  work = null;
  scene = null;
  $('notice').textContent = '';
  $('provenance').textContent = '';
  $('stage').innerHTML = '';
  offer(false);
  show('drop');
}

/** The empty screen, waiting, or with a file held over it. */
function offer(over) {
  $('start').classList.toggle('over', over);
  $('invitation').textContent = over ? COPY.release : COPY.invite;
}

/** The example with its shapes outlined. The stylesheet paints them, smallest first. */
function outline({ shapes, painting: { fills } }) {
  const paths = shapes.map(
    ({ path }, i) =>
      `<path d="${path}" fill="${fills[i]}" style="--turn:${shapes.length - 1 - i}"/>`,
  );
  return `<svg viewBox="0 0 1280 720" aria-hidden="true">${paths.join('')}</svg>`;
}

function say(text) {
  work = null;
  scene = null;
  $('stage').innerHTML = '';
  $('title').textContent = text;
  $('provenance').textContent = '';
  show('message');
}

// ---------------------------------------------------------------- sequences

/** Flashes the frames in the order they were scored, then holds the last. */
async function flash(frames, signal) {
  await over(SEARCH_MS, signal, (t) => {
    const frame = frames[Math.min(frames.length - 1, Math.floor(t * frames.length))];
    if (frame !== scene.frame) look({ frame });
  });
}

async function found(signal) {
  const { shapes, frame } = composition();
  look({ frame, dim: DIM });
  await wait(HOLD_MS, signal);
  await over(ZOOM_MS, signal, (t) => look({ zoom: ease(t), dim: DIM + (1 - DIM) * t }));
  for (let visible = 1; visible <= shapes.length; visible++) {
    await wait(FILL_MS, signal);
    fill(visible);
  }
  await wait(FILL_MS, signal);
  finish();
}

function reveal() {
  const { shapes, frame } = composition();
  const opened = { frame, zoom: 0, dim: 0, whole: false };
  show('source');
  $('reveal').textContent = 'Close in';
  if (reduced.matches) {
    fill(0);
    look(opened);
    return;
  }
  play(async (signal) => {
    look({ frame, zoom: 1, dim: 1, whole: false });
    for (let visible = shapes.length - 1; visible >= 0; visible--) {
      fill(visible);
      await wait(FILL_MS, signal);
    }
    await over(ZOOM_MS, signal, (t) => look({ zoom: 1 - ease(t), dim: 1 - t }));
    look(opened);
  });
}

// ---------------------------------------------------------------- searching

async function open(file) {
  if (!file) {
    $('notice').textContent = COPY.notAnImage;
    return;
  }
  const id = opening.next();
  let image;
  try {
    image = await readImage(file);
  } catch {
    // The screen stays as it was.
    if (opening.isCurrent(id)) $('notice').textContent = COPY.undecodable;
    return;
  }
  if (opening.isCurrent(id)) search(file, image);
}

function search(file, { pixels, bitmap }) {
  $('notice').textContent = '';
  $('stage').innerHTML = '';
  work = { name: file.name, size: file.size, bitmap, compositions: [], at: 0 };
  scene = { bitmap, frame: null, zoom: 0, dim: 0, whole: true };
  show('searching');
  draw();

  play(async (signal) => {
    const { frames, result } = ask(pixels);
    if (!reduced.matches) {
      const first = await Promise.race([frames, result.then(() => null)]);
      signal.throwIfAborted();
      if (first?.length) await flash(first, signal);
    }
    const { compositions } = await result;
    signal.throwIfAborted();
    // A composition no palette can fill would leave nothing to show.
    work.compositions = compositions
      .map((c) => ({ ...c, paintings: rankPaintings(c), at: 0 }))
      .filter((c) => c.paintings.length);
    if (!work.compositions.length) say(COPY.none);
    else if (reduced.matches) finish();
    else await found(signal);
  });
}

/** The search now running, and what to do with its answers. */
let worker = null;
let answers = null;

function ask(pixels) {
  const id = searching.next();
  const frames = Promise.withResolvers();
  const result = Promise.withResolvers();
  // A search nobody is waiting for any more would hold this one up.
  if (!worker || answers) startWorker();
  answers = { frames, result };
  worker.postMessage({ id, pixels }, [pixels.data.buffer]);
  return { frames: frames.promise, result: result.promise };
}

function startWorker() {
  worker?.terminate();
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const fail = (message) => {
    console.error(message);
    worker.terminate();
    worker = answers = null;
    playing.abort();
    say(COPY.failed);
  };
  worker.onerror = (event) => fail(event.message);
  worker.onmessage = ({ data }) => {
    const { frames, result } = answers;
    if (data.type === 'searched') frames.resolve(data.frames);
    if (data.type === 'error') fail(data.message);
    if (data.type !== 'result') return;
    answers = null;
    // New image may have been pressed since.
    if (searching.isCurrent(data.id)) result.resolve(data.result);
  };
}

// ---------------------------------------------------------------- saving

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

async function save() {
  const [width, height] = [3840, 2160];
  const name = fileNameOf($('title').textContent);
  const svg = new Blob([toSVG(composition(), painting(), { width, height })], {
    type: 'image/svg+xml',
  });
  const image = new Image();
  image.src = URL.createObjectURL(svg);
  await image.decode();
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d').drawImage(image, 0, 0, width, height);
  URL.revokeObjectURL(image.src);
  download(await canvas.convertToBlob({ type: 'image/png' }), `${name}.png`);
  download(svg, `${name}.svg`);
}

// ---------------------------------------------------------------- controls

$('next').onclick = () => {
  work.at = (work.at + 1) % work.compositions.length;
  finish();
};
$('repaint').onclick = () => {
  const c = composition();
  c.at = (c.at + 1) % c.paintings.length;
  finish();
};
$('reveal').onclick = () => {
  if (document.body.dataset.state === 'painting') reveal();
  else finish();
};
$('save').onclick = save;
$('again').onclick = reset;
$('start').onclick = () => $('file').click();
$('file').onchange = () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) open(file);
};
addEventListener('dragover', (event) => {
  event.preventDefault();
  if (event.dataTransfer.types.includes('Files')) offer(true);
});
addEventListener('dragleave', (event) => {
  // Nothing on the other side means it left the window, not just one element for another.
  if (!event.relatedTarget) offer(false);
});
addEventListener('drop', (event) => {
  event.preventDefault();
  offer(false);
  open(fileFrom(event));
});
addEventListener('paste', (event) => open(fileFrom(event)));
addEventListener('resize', draw);

const example = await (await fetch(new URL('./example.json', import.meta.url))).json();
$('outline').innerHTML = outline(example);
