/** Shows what the detector sees: regions, dissolved text, frames, scores and traced shapes. */
import { createLatest, fileFrom, readImage } from './intake.js';
import { WEIGHTS } from './taste.js';

const FIXTURES = ['yale', 'nasa', 'wiki', 'varun', 'chromatic', 'genuary'];
const TOP = 5;
const MEASURES = Object.keys(WEIGHTS);
const SVG = 'http://www.w3.org/2000/svg';

const $ = (id) => document.getElementById(id);
const latest = createLatest();
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const weights = { ...WEIGHTS };
let image = null;
let started = 0;

function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function run() {
  if (!image) return;
  $('status').textContent = 'Searching…';
  worker.postMessage({
    id: latest.next(),
    pixels: image.pixels,
    options: { debug: true, weights: { ...weights } },
  });
}

async function open(file) {
  if (!file) return;
  started = performance.now();
  const id = latest.next();
  try {
    const read = await readImage(file);
    if (!latest.isCurrent(id)) return;
    image = read;
    run();
  } catch (error) {
    if (latest.isCurrent(id)) $('status').textContent = String(error);
  }
}

function drawMap({ map, candidates }) {
  const canvas = $('map');
  const { ids, textMask, width, height } = map;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image.bitmap, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < ids.length; i++) {
    const edge =
      ((i + 1) % width && ids[i] !== ids[i + 1]) ||
      (i + width < ids.length && ids[i] !== ids[i + width]);
    const tint = edge ? [0, 220, 90] : textMask[i] ? [255, 0, 200] : null;
    if (tint) for (let c = 0; c < 3; c++) pixels.data[i * 4 + c] = tint[c];
  }
  ctx.putImageData(pixels, 0, 0);
  const scale = width / image.bitmap.width;
  ctx.font = '600 20px system-ui';
  candidates.slice(0, TOP).forEach(({ frame: f }, k) => {
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'white';
    ctx.strokeRect(f.x * scale, f.y * scale, f.w * scale, f.h * scale);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'black';
    ctx.strokeRect(f.x * scale, f.y * scale, f.w * scale, f.h * scale);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'white';
    ctx.strokeText(k + 1, f.x * scale + 8, f.y * scale + 24);
    ctx.fillText(k + 1, f.x * scale + 8, f.y * scale + 24);
  });
}

function figureOf({ frame: f, shapes, borders, score, firstScore }) {
  const source = make('canvas', { width: 640, height: 360 });
  source.getContext('2d').drawImage(image.bitmap, f.x, f.y, f.w, f.h, 0, 0, 640, 360);
  const traced = document.createElementNS(SVG, 'svg');
  traced.setAttribute('viewBox', '0 0 1280 720');
  const add = (attributes) => {
    const path = document.createElementNS(SVG, 'path');
    for (const [name, value] of Object.entries(attributes)) path.setAttribute(name, value);
    traced.append(path);
  };
  for (const s of shapes) add({ d: s.path, fill: s.sourceColour });
  for (const b of borders) add({ d: b.path, fill: 'none', stroke: '#0d5', 'stroke-width': 4 });
  const caption = `${score.toFixed(2)} traced, ${firstScore.toFixed(2)} first`;
  return make('figure', {}, source, traced, make('figcaption', { textContent: caption }));
}

function show(result) {
  drawMap(result);
  $('found').replaceChildren(...result.compositions.map(figureOf));
  $('rows').replaceChildren(
    ...result.candidates.map((c, k) => {
      const cells = [k + 1, c.score.toFixed(2), ...MEASURES.map((m) => c.parts[m].toFixed(2))];
      return make('tr', {}, ...cells.map((text) => make('td', { textContent: text })));
    }),
  );
}

worker.onmessage = ({ data }) => {
  if (!latest.isCurrent(data.id)) return;
  if (data.type === 'error') $('status').textContent = data.message;
  if (data.type !== 'result') return;
  const ms = started ? `${Math.round(performance.now() - started)} ms from drop to result. ` : '';
  started = 0;
  show(data.result);
  const steps = Object.entries(data.result.timings).map(([k, v]) => `${k} ${Math.round(v)}`);
  const none = data.result.reason ? 'No composition. ' : '';
  $('status').textContent = `${none}${ms}${steps.join(', ')}`;
};

for (const name of FIXTURES) {
  const onclick = async () => {
    const response = await fetch(`./fixtures/${name}.jpg`);
    if (response.headers.get('content-type')?.startsWith('image/')) open(await response.blob());
    else $('status').textContent = `No fixtures/${name}.jpg here.`;
  };
  $('fixtures').append(make('button', { textContent: name, onclick }), ' ');
}

let pause = 0;
for (const m of MEASURES) {
  const value = make('output', { textContent: weights[m].toFixed(2) });
  const input = make('input', { type: 'range', min: 0, max: 0.5, step: 0.01 });
  input.value = weights[m];
  input.oninput = () => {
    weights[m] = Number(input.value);
    value.textContent = weights[m].toFixed(2);
    clearTimeout(pause);
    pause = setTimeout(run, 150);
  };
  $('weights').append(make('label', {}, m, value, input));
}

$('copy').onclick = async () => {
  const line = MEASURES.map((m) => `${m}: ${weights[m]}`).join(', ');
  await navigator.clipboard.writeText(`export const WEIGHTS = { ${line} };`);
  $('status').textContent = 'Copied. Paste it over WEIGHTS in taste.js.';
};
$('head').append(
  make('tr', {}, ...['', 'score', ...MEASURES].map((text) => make('th', { textContent: text }))),
);
$('file').onchange = (event) => open(event.target.files[0]);
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  open(fileFrom(event));
});
addEventListener('paste', (event) => open(fileFrom(event)));
