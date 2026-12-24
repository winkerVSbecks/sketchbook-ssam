/**
 * Node smoke test for `found-compositions/` — detection, colour and naming on
 * synthetic images, no DOM.
 * Run: `npx tsx scripts/found-compositions-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import sharp from 'sharp';

import { detect } from '../found-compositions/detect.js';
import { flatten, resize, workingCopy } from '../found-compositions/flatten.js';
import { createLatest, fileFrom, MAX_PIXELS, readImage } from '../found-compositions/intake.js';
import {
  createNamer,
  fileNameOf,
  formOf,
  paletteDistance,
  rankPaintings,
  titleOf,
  toSVG,
} from '../found-compositions/paint.js';
import { buildRegions } from '../found-compositions/regions.js';
import {
  overlap,
  scoreFrames,
  scoreShapes,
  shortlist,
  windowSizes,
} from '../found-compositions/score.js';
import { CSS_COLOURS, PALETTES } from '../found-compositions/taste.js';
import { isColourable, traceShapes } from '../found-compositions/trace.js';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

type Pixels = { data: Uint8ClampedArray; width: number; height: number };
type Paint = (x: number, y: number) => number[];

/** An image painted by a function of x and y. Alpha defaults to opaque. */
function scene(width: number, height: number, paint: Paint): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

type Box = [x: number, y: number, w: number, h: number];
const inside = (x: number, y: number, [bx, by, w, h]: Box) =>
  x >= bx && x < bx + w && y >= by && y < by + h;

/** Letters built from strokes on a unit cell 0.6 wide and 1 tall. */
const LETTERS: Record<string, Box[]> = {
  U: [
    [0, 0, 0.17, 1],
    [0.43, 0, 0.17, 1],
    [0, 0.83, 0.6, 0.17],
  ],
  L: [
    [0, 0, 0.17, 1],
    [0, 0.83, 0.6, 0.17],
  ],
  T: [
    [0, 0, 0.6, 0.17],
    [0.215, 0, 0.17, 1],
  ],
  H: [
    [0, 0, 0.17, 1],
    [0.43, 0, 0.17, 1],
    [0, 0.42, 0.6, 0.17],
  ],
  E: [
    [0, 0, 0.17, 1],
    [0, 0, 0.6, 0.17],
    [0, 0.42, 0.5, 0.17],
    [0, 0.83, 0.6, 0.17],
  ],
};
/** True where a word set at `size` px with its top left at (left, top) has ink. */
const word = (text: string, left: number, top: number, size: number) => (x: number, y: number) => {
  const i = Math.floor((x - left) / (size * 0.75));
  if (i < 0 || i >= text.length) return false;
  const u = (x - left) / size - i * 0.75;
  return LETTERS[text[i]].some((stroke) => inside(u, (y - top) / size, stroke));
};

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];
const RED = [214, 40, 30];
const BLUE = [20, 60, 200];
const YELLOW = [250, 200, 20];

console.log('flatten');

test('the working copy caps the longest side at 1600 and never enlarges', () => {
  assert.equal(workingCopy(scene(3200, 1000, () => [9, 9, 9])).pixels.width, 1600);
  assert.equal(workingCopy(scene(400, 300, () => [9, 9, 9])).pixels.width, 400);
});

test('transparent pixels read as white', () => {
  const clear = scene(8, 8, () => [0, 0, 0, 0]);
  const p = resize(clear, { x: 0, y: 0, w: 8, h: 8 }, 4, 4);
  assert.deepEqual([...p.data.slice(0, 4)], [255, 255, 255, 255]);
});

test('a hard edge survives smoothing in place', () => {
  const f = flatten(scene(64, 64, (x) => (x < 32 ? [200, 30, 20] : [20, 40, 200])));
  for (let y = 0; y < 64; y++) assert.notEqual(f.labels[y * 64 + 31], f.labels[y * 64 + 32]);
});

test('dither reads as one tone', () => {
  const f = flatten(scene(128, 128, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])));
  const inner = new Set<number>();
  for (let y = 16; y < 112; y++) for (let x = 16; x < 112; x++) inner.add(f.labels[y * 128 + x]);
  assert.equal(inner.size, 1);
});

/** A coarse halftone: 5 px dots, dark at the left and light at the right. */
const halftone: Paint = (x, y) => {
  const d = Math.hypot((x % 5) - 2, (y % 5) - 2);
  const v = 255 * Math.min(1, Math.max(0, 1.2 + x / 320 - d * 0.6));
  return [v, v, v];
};
/** Letter-like marks in lines 14 px tall with 10 px between them. */
const paragraph: Paint = (x, y) =>
  y % 24 < 14 && x % 9 < 7 && (x % 9 < 2 || y % 24 < 2 || (y % 24 > 6 && y % 24 < 9))
    ? [0, 0, 0]
    : [255, 255, 255];

test('a coarse halftone is measured as texture, lines of text are not', () => {
  assert.ok(flatten(scene(320, 320, halftone)).texture > 0.8);
  assert.equal(flatten(scene(320, 320, paragraph)).texture, 0);
});

test('soft edges do not use up the colours that pale tints need', () => {
  // two pale tints on white, crossed by blurred strokes in strong colours
  const inks = [
    [0, 0, 0],
    [220, 0, 0],
    [0, 60, 220],
    [0, 140, 0],
    [200, 0, 200],
    [0, 160, 200],
  ];
  const s = scene(480, 160, (x, y) => {
    const ink = Math.max(0, 1 - Math.abs((x % 40) - 20) / 8);
    const tint = y < 80 ? [255, 255, 255] : x < 240 ? [255, 238, 236] : [236, 246, 255];
    const stroke = inks[((x / 40) | 0) % inks.length];
    return tint.map((c, k) => c * (1 - ink) + stroke[k] * ink);
  });
  const f = flatten(s);
  const at = (x: number, y: number) => f.labels[y * 480 + x];
  assert.equal(new Set([at(3, 40), at(3, 120), at(283, 120)]).size, 3);
});

test('flattening is repeatable and uses at most 12 colours', () => {
  const s = scene(200, 120, (x, y) => [x, y * 2, (x * y) % 256]);
  assert.deepEqual(flatten(s).labels, flatten(s).labels);
  assert.ok(flatten(s).palette.length <= 12);
});

console.log('regions');

const regionsOf = (p: Pixels, options = {}) => buildRegions(flatten(p), options);

test('noise specks merge away and a clear edge stays', () => {
  const speck = (x: number, y: number) => x % 40 < 2 && y % 60 < 2;
  const map = regionsOf(
    scene(400, 240, (x, y) => (speck(x, y) ? [128, 128, 128] : x < 200 ? RED : BLUE)),
  );
  assert.equal(map.regions.length, 2);
  for (const r of map.regions) assert.ok(Math.abs(r.area - 48000) < 480);
});

for (const size of [12, 300]) {
  test(`a row of letters ${size} px tall is marked and dissolved`, () => {
    const ink = word('HULTHEL', 40, 40, size);
    const width = Math.ceil(size * 5.3 + 80);
    const map = regionsOf(scene(width, size + 80, (x, y) => (ink(x, y) ? WHITE : BLACK)));
    assert.equal(map.regions.length, 1);
    let letters = 0;
    let marked = 0;
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < width; x++) {
        if (!ink(x, y)) continue;
        letters++;
        marked += map.textMask[y * width + x];
      }
    }
    assert.ok(marked / letters > 0.9, `${marked} of ${letters}`);
  });
}

test('a short word with a descender is still lettering', () => {
  const big = word('H', 40, 40, 120);
  const tail = word('U', 140, 70, 118);
  const small = word('E', 240, 70, 90);
  const ink = (x: number, y: number) => big(x, y) || tail(x, y) || small(x, y);
  const map = regionsOf(scene(360, 240, (x, y) => (ink(x, y) ? WHITE : BLACK)));
  assert.equal(map.regions.length, 1);
});

test('letters broken into several tones are caught once they merge', () => {
  const ink = word('HULTHEL', 40, 40, 120);
  const tones = [
    [250, 200, 90],
    [235, 180, 80],
    [250, 215, 120],
  ];
  const patch = (x: number, y: number) => tones[(((x / 14) | 0) + ((y / 14) | 0)) % 3];
  const map = regionsOf(scene(720, 200, (x, y) => (ink(x, y) ? patch(x, y) : [40, 5, 40])));
  assert.equal(map.regions.length, 1);
});

test('thousands of specks on one ground merge quickly', () => {
  const page = scene(1600, 900, (x, y) => (x % 9 < 3 && y % 9 < 4 && (x * y) % 7 ? BLACK : WHITE));
  const flat = flatten(page, { smoothing: 0.01 });
  const start = performance.now();
  buildRegions(flat);
  const ms = performance.now() - start;
  assert.ok(ms < 1500, `${Math.round(ms)} ms`);
});

test('the glow round lettering goes with it, a label box stays', () => {
  const ink = word('HULTHEL', 60, 60, 60);
  const near = (x: number, y: number) => {
    for (const [dx, dy] of [
      [0, 0],
      [9, 0],
      [-9, 0],
      [0, 9],
      [0, -9],
      [6, 6],
      [-6, -6],
    ]) {
      if (ink(x + dx, y + dy)) return true;
    }
    return false;
  };
  const page = (ground: Paint) =>
    regionsOf(scene(640, 360, (x, y) => (ink(x, y) ? [250, 170, 70] : ground(x, y))));
  assert.equal(page((x, y) => (near(x, y) ? [52, 14, 40] : [30, 0, 30])).regions.length, 1);
  const box: Box = [40, 40, 350, 100];
  assert.equal(page((x, y) => (inside(x, y, box) ? BLACK : WHITE)).regions.length, 2);
});

test('rows of plain rectangles and of circles are not text', () => {
  const bars = regionsOf(
    scene(600, 200, (x, y) => (x % 120 > 40 && x % 120 < 100 && y > 40 && y < 160 ? RED : WHITE)),
  );
  const discs = regionsOf(
    scene(600, 200, (x, y) => (Math.hypot((x % 120) - 60, y - 100) < 42 ? BLUE : WHITE)),
  );
  for (const map of [bars, discs]) {
    assert.equal(map.regions.length, 6);
    assert.ok(map.textMask.every((v: number) => v === 0));
  }
});

test('maxRegions forces merging and reports how much', () => {
  const stripes = scene(400, 225, (x) => [RED, WHITE, BLUE, YELLOW][((x / 50) | 0) % 4]);
  const free = regionsOf(stripes);
  assert.equal(free.regions.length, 8);
  assert.equal(free.forced, 0);
  const tight = regionsOf(stripes, { maxRegions: 5 });
  assert.equal(tight.regions.length, 5);
  assert.ok(tight.forced > 0.1);
});

console.log('frames');

const framesOf = (p: Pixels) => scoreFrames(regionsOf(p), 1);

test('ten sizes from 8% to 60%, evenly spaced by ratio', () => {
  const s = windowSizes(1600, 900, 1600);
  assert.equal(s.length, 10);
  assert.ok(Math.abs(s[0] - 128) < 1 && Math.abs(s[9] - 960) < 1);
  assert.ok(Math.abs(s[1] / s[0] - s[9] / s[8]) < 0.02);
});

test('a 16:9 image gives about 21,000 frames', () => {
  const { count } = framesOf(scene(1600, 900, (x) => (x < 700 ? RED : WHITE)));
  assert.ok(count > 19000 && count < 23000, String(count));
});

test('small sources only use frames at least 160 px wide', () => {
  assert.ok(windowSizes(300, 200, 300).length > 0);
  assert.ok(windowSizes(300, 200, 300).every((w: number) => w >= 160));
});

test('an image no frame fits gives nothing, without throwing', () => {
  for (const [w, h] of [
    [2000, 40],
    [1, 1],
    [120, 900],
  ]) {
    const { ranked, count } = framesOf(scene(w, h, (x) => (x % 200 < 100 ? RED : BLUE)));
    assert.equal(ranked.length, 0);
    assert.ok(count < 200 || h === 40);
  }
});

test('flat colour is rejected', () => {
  assert.equal(framesOf(scene(800, 450, () => RED)).ranked.length, 0);
});

test('a frame over marked text is rejected', () => {
  const map = regionsOf(scene(800, 450, (x) => (x < 400 ? RED : WHITE)));
  assert.ok(scoreFrames(map, 1).ranked.length > 0);
  map.textMask = new Uint8Array(800 * 450).map((_, i) => (i % 13 === 0 ? 1 : 0));
  assert.equal(scoreFrames(map, 1).ranked.length, 0);
});

test('three cropped shapes with a diagonal beat a centred box', () => {
  const cropped = scene(800, 450, (x, y) => (x + y < 420 ? RED : y > 330 ? BLUE : WHITE));
  const centred = scene(800, 450, (x, y) => (inside(x, y, [350, 180, 100, 90]) ? RED : WHITE));
  assert.ok(framesOf(cropped).ranked[0].score > framesOf(centred).ranked[0].score);
  assert.equal(framesOf(cropped).ranked[0].parts.tension, 1);
});

test('a ragged level edge is not tension, a curve is', () => {
  const ragged = scene(800, 450, (x, y) => (y < 220 + ((x * 7919) % 4) ? RED : WHITE));
  const curved = scene(800, 450, (x, y) => (Math.hypot(x - 300, y - 500) < 330 ? RED : WHITE));
  const best = (p: Pixels) => Math.max(...framesOf(p).ranked.map((c) => c.parts.tension));
  assert.ok(best(ragged) < 0.3, String(best(ragged)));
  assert.equal(best(curved), 1);
});

test('black on white is sharper than two close tones', () => {
  const pair = (a: number[], b: number[]) =>
    framesOf(scene(800, 450, (x) => (x < 300 ? a : b))).ranked[0].parts.hard;
  assert.ok(pair(BLACK, WHITE) > pair([150, 150, 150], WHITE));
});

test('frames come back in source pixels', () => {
  const map = regionsOf(scene(800, 450, (x, y) => (x + y < 420 ? RED : WHITE)));
  const { frame } = scoreFrames(map, 0.5).ranked[0];
  assert.ok(frame.w >= 128 && frame.x + frame.w <= 1600 && frame.y + frame.h <= 900);
  assert.ok(Math.abs(frame.w / frame.h - 16 / 9) < 1e-6);
});

test('overlap is intersection over union', () => {
  const a = { x: 0, y: 0, w: 16, h: 9 };
  assert.equal(overlap(a, { x: 8, y: 0, w: 16, h: 9 }), 1 / 3);
  assert.equal(overlap(a, { x: 40, y: 0, w: 16, h: 9 }), 0);
});

test('the shortlist keeps the better of two overlapping frames', () => {
  const at = (x: number, score: number) => ({ frame: { x, y: 0, w: 16, h: 9 }, score, parts: {} });
  const kept = shortlist([at(0, 0.9), at(4, 0.8), at(20, 0.7), at(60, 0.6)], 2);
  assert.deepEqual(
    kept.map((c: { frame: { x: number } }) => c.frame.x),
    [0, 20],
  );
});

test('the shortlist frames each set of shapes once', () => {
  const at = (x: number, shapes: string) => ({
    frame: { x, y: 0, w: 16, h: 9 },
    score: 1,
    parts: {},
    shapes,
  });
  const kept = shortlist([at(0, '1,2'), at(50, '1,2'), at(100, '1,3')], 3);
  assert.deepEqual(
    kept.map((c: { shapes: string }) => c.shapes),
    ['1,2', '1,3'],
  );
});

console.log('trace');

const traced = (paint: Paint) => traceShapes(regionsOf(scene(1280, 720, paint), { maxRegions: 5 }));
type Edge = ReturnType<typeof traceShapes>['shapes'][number]['edges'][number];
const drawn = (edges: Edge[]) => edges.filter((e) => !e.onFrame);
const kinds = (edges: Edge[]) => drawn(edges).map((e) => e.kind);

const smallest = (t: ReturnType<typeof traced>) => t.shapes.at(-1)!;

test('a straight edge is one line', () => {
  const { borders } = traced((x) => (x < 500 ? RED : WHITE));
  assert.equal(borders.length, 1);
  assert.match(borders[0].path, /^M[^LAC]*L[^LAC]*$/);
});

test('a line 1.5° off vertical snaps, 4° does not', () => {
  const lean = (degrees: number) => {
    const slope = Math.tan((degrees * Math.PI) / 180);
    const { shapes } = traced((x, y) => (x < 500 + (y - 360) * slope ? RED : WHITE));
    const [edge] = drawn(shapes[0].edges);
    return Math.abs(edge.from[0] - edge.to[0]);
  };
  assert.equal(lean(1.5), 0);
  assert.ok(lean(4) > 40);
});

test('a circle is arcs only, within 3 px', () => {
  const { shapes } = traced((x, y) => (Math.hypot(x - 640, y - 360) < 150 ? RED : WHITE));
  const disc = drawn(shapes[1].edges);
  assert.ok(disc.length > 0 && disc.every((e) => e.kind === 'arc'));
  for (const e of disc) assert.ok(Math.abs((e.r ?? 0) - 150) < 3, String(e.r));
});

test('a rounded corner is line, arc, line', () => {
  const { borders } = traced((x, y) => {
    const dx = Math.max(0, 600 - x);
    const dy = Math.max(0, 400 - y);
    return x > 480 && y > 280 && Math.hypot(dx, dy) < 120 ? RED : WHITE;
  });
  assert.equal(borders.length, 1);
  assert.equal(borders[0].path.replace(/[^LAC]/g, '').replace(/^L|L$/g, ''), 'A');
});

test('a small pill is lines and arcs, not flat facets', () => {
  const { borders } = traced((x, y) => {
    const dx = Math.max(0, Math.abs(x - 640) - 120);
    return Math.hypot(dx, y - 360) < 60 ? BLUE : WHITE;
  });
  const lines = borders[0].path.match(/L/g)?.length ?? 0;
  assert.ok(lines <= 2 && /A/.test(borders[0].path), borders[0].path);
});

test('a ragged border comes back calm, and quickly', () => {
  const rough = (x: number) => 14 * Math.sin(x / 5) + 9 * Math.sin(x / 2.3) + ((x * 7919) % 11);
  const start = performance.now();
  const { borders } = traced((x, y) => (y < 360 + rough(x) ? BLUE : WHITE));
  assert.ok(performance.now() - start < 4000);
  const main = borders.sort((a, b) => b.path.length - a.path.length)[0];
  assert.ok((main.path.match(/[LAC]/g)?.length ?? 0) <= 14, main.path);
});

test('crisp shapes keep every corner', () => {
  const plus: Paint = (x, y) =>
    (Math.abs(x - 640) < 30 && Math.abs(y - 300) < 90) ||
    (Math.abs(y - 300) < 30 && Math.abs(x - 640) < 90)
      ? RED
      : WHITE;
  assert.deepEqual(kinds(smallest(traced(plus)).edges), Array(12).fill('line'));
  const stairs: Paint = (x, y) => (y > 200 + Math.floor(x / 160) * 60 ? BLUE : WHITE);
  const { borders } = traced(stairs);
  assert.doesNotMatch(borders[0].path, /[AC]/);
});

test('a wavy border falls back to curves', () => {
  const { borders } = traced((x, y) =>
    y < 360 + 70 * Math.sin(x / 95) + 40 * Math.sin(x / 41) ? BLUE : WHITE,
  );
  assert.match(borders[0].path, /C/);
});

test('both sides of a border use identical coordinates', () => {
  const { shapes } = traced((x, y) => (x + y < 700 ? RED : y > 520 ? BLUE : WHITE));
  const ends = (e: Edge) => [e.from.join(), e.to.join()].sort().join(' ');
  const all = shapes.flatMap((s) => drawn(s.edges).map(ends));
  for (const key of all) assert.equal(all.filter((k) => k === key).length, 2, key);
});

test('shapes that touch the frame run past it', () => {
  const { shapes } = traced((x) => (x < 500 ? RED : WHITE));
  const left = shapes[1];
  assert.deepEqual(left.touches, ['top', 'bottom', 'left']);
  const xs = left.edges.flatMap((e) => [e.from[0], e.to[0]]);
  const ys = left.edges.flatMap((e) => [e.from[1], e.to[1]]);
  assert.ok(Math.min(...xs) < 0 && Math.min(...ys) < 0 && Math.max(...ys) > 720);
});

test('areas add up to one, largest first', () => {
  const { shapes } = traced((x, y) => (inside(x, y, [0, 0, 400, 300]) ? RED : WHITE));
  assert.ok(Math.abs(shapes[0].area + shapes[1].area - 1) < 0.005);
  assert.ok(shapes[0].area > shapes[1].area);
  assert.deepEqual(shapes[1].touches, ['top', 'left']);
  assert.deepEqual(
    shapes.map((s) => s.neighbours),
    [[1], [0]],
  );
});

test('every outline is unbroken where three shapes meet', () => {
  const { shapes } = traced((x, y) =>
    y > 400 ? BLUE : Math.hypot(x - 500, y - 300) < 180 ? YELLOW : x > 640 ? RED : WHITE,
  );
  assert.equal(shapes.length, 4);
  for (const s of shapes) {
    assert.equal(s.path.match(/M/g)?.length, 1, s.path);
    s.edges.forEach((e, i) => assert.deepEqual(e.to, s.edges[(i + 1) % s.edges.length].from));
  }
});

test('a hole stays a hole', () => {
  const { shapes } = traced((x, y) => {
    const d = Math.hypot(x - 640, y - 360);
    return d < 130 ? BLUE : d < 260 ? RED : WHITE;
  });
  const ring = shapes.find((s) => s.neighbours.length === 2)!;
  assert.equal(ring.path.match(/M/g)?.length, 2);
});

test('four mutually touching shapes need four colours', () => {
  const k4 = [
    [1, 2, 3],
    [0, 2, 3],
    [0, 1, 3],
    [0, 1, 2],
  ];
  assert.equal(isColourable(k4, 3), false);
  assert.equal(isColourable(k4, 4), true);
  assert.equal(isColourable([[1], [0, 2], [1]], 2), true);
});

console.log('detection');

/** A diagonal, a band and a ground, all clearly separate. */
const flag = scene(1280, 720, (x, y) => (x + y < 700 ? RED : y > 520 ? BLUE : WHITE));

test('the same pixels give the same result twice', () => {
  const again = { ...flag, data: flag.data.slice() };
  const { timings: _a, ...first } = detect(flag);
  const { timings: _b, ...second } = detect(again);
  assert.deepEqual(first, second);
  assert.ok(first.candidates.length > 0);
});

test('candidates never overlap by more than 30%', () => {
  const { candidates } = detect(flag);
  assert.ok(candidates.length > 1 && candidates.length <= 20);
  for (const a of candidates) {
    for (const b of candidates) if (a !== b) assert.ok(overlap(a.frame, b.frame) <= 0.3);
  }
});

test('a composition has two to five shapes and takes three colours', () => {
  const { compositions, reason } = detect(flag);
  assert.equal(reason, null);
  assert.ok(compositions.length > 0 && compositions.length <= 5);
  for (const c of compositions) {
    assert.ok(c.shapes.length >= 2 && c.shapes.length <= 5);
    assert.ok(
      isColourable(
        c.shapes.map((s) => s.neighbours),
        3,
      ),
    );
  }
});

test('a frame that needed forcing scores below a clean one', () => {
  const { shapes } = traced((x, y) => (x + y < 700 ? RED : y > 520 ? BLUE : WHITE));
  assert.ok(scoreShapes(shapes, 1, 0.3).score < scoreShapes(shapes, 1, 0).score);
  assert.equal(scoreShapes(shapes, 1, 0).parts.tension, 1);
});

test('fussy outlines score below calm ones', () => {
  const { shapes } = traced((x, y) => (x + y < 700 ? RED : WHITE));
  const fussy = shapes.map((s) => ({ ...s, edges: Array(40).fill(drawn(s.edges)[0]) }));
  assert.ok(scoreShapes(fussy, 1, 0).score < scoreShapes(shapes, 1, 0).score);
});

test('flat colour gives no composition and says so', () => {
  const { compositions, reason } = detect(scene(800, 450, () => YELLOW));
  assert.deepEqual([compositions.length, reason], [0, 'none']);
});

test('a gradient has no edges to find, even a grainy one', () => {
  const grain = (x: number, y: number) => ((x * 7919 + y * 104729) % 23) - 11;
  const ramps: Paint[] = [
    (x) => Array(3).fill(255 - (x / 1280) * 200),
    (x, y) => [x / 5, y / 3, 128],
    (x, y) => Array(3).fill(60 + (x + y) / 14 + grain(x, y)),
  ];
  for (const ramp of ramps) {
    const { compositions, reason } = detect(scene(1280, 720, ramp));
    assert.deepEqual([compositions.length, reason], [0, 'none']);
  }
});

test('a frame that scores too low is left out', () => {
  const weights = { few: 0, clean: 0, crop: 0, imbalance: 0, hard: 0, tension: 0 };
  assert.equal(detect(flag, { weights }).reason, 'none');
});

test('a very tall page is searched in about as many frames as any other', () => {
  const page = regionsOf(scene(200, 1600, (x, y) => (x + y * 0.3 > 200 ? RED : WHITE)));
  const tall = scoreFrames(page, 0.1);
  assert.ok(tall.count > 1000 && tall.count <= 42000, String(tall.count));
});

test('a letter from a giant headline never becomes a shape', () => {
  const ink = word('HULTHEL', 60, 80, 220);
  const page = scene(1280, 720, (x, y) =>
    ink(x, y) ? [20, 160, 60] : x + y > 1300 ? RED : y < 40 ? BLUE : WHITE,
  );
  const { compositions } = detect(page);
  assert.ok(compositions.length > 0);
  for (const s of compositions.flatMap((c) => c.shapes)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.sourceColour.slice(i, i + 2), 16));
    assert.ok(!(g > r + 40 && g > b + 40), s.sourceColour);
  }
});

test('enlarging a soft edge adds no sliver between the shapes', () => {
  // every edge is a 3 px ramp, as in a scaled-down screenshot
  const ramp = (d: number) => Math.min(1, Math.max(0, d / 3 + 0.5));
  const page = scene(1280, 720, (x, y) => {
    const k = ramp(620 - x - y * 0.5);
    return WHITE.map((c, i) => c * (1 - k) + BLACK[i] * k);
  });
  const { compositions } = detect(page);
  assert.ok(compositions.length > 0);
  for (const c of compositions) assert.equal(c.shapes.length, 2);
});

test('a small lone word does not come back as shapes in an enlarged frame', () => {
  const ink = word('UT', 300, 200, 15);
  const page = scene(1280, 720, (x, y) => (ink(x, y) ? BLACK : x > 340 + y / 3 ? RED : WHITE));
  for (const s of detect(page).compositions.flatMap((c) => c.shapes)) {
    assert.notEqual(s.sourceColour, '#000000');
  }
});

test('an image no frame fits is a plain no', () => {
  for (const [w, h] of [
    [2000, 40],
    [1, 1],
  ]) {
    assert.equal(detect(scene(w, h, (x) => (x % 200 < 100 ? RED : BLUE))).reason, 'none');
  }
});

console.log('colour');

type Traced = ReturnType<typeof traced>;
const paint3 = (t: Traced, palette: string[]) => {
  const found = rankPaintings(t).find((p) => p.palette.join() === palette.join());
  assert.ok(found, palette.join());
  return found;
};
const five = traced((x, y) =>
  Math.hypot(x - 300, y - 200) < 110
    ? YELLOW
    : Math.hypot(x - 900, y - 520) < 90
      ? BLACK
      : y > 420
        ? BLUE
        : x > 760
          ? RED
          : WHITE,
);

test('there are 24 palettes of two or three known names', () => {
  assert.equal(PALETTES.length, 24);
  for (const palette of PALETTES) {
    assert.ok(palette.length === 2 || palette.length === 3);
    assert.equal(new Set(palette).size, palette.length);
    for (const name of palette) assert.match(CSS_COLOURS[name].hex, /^#[0-9a-f]{6}$/, name);
  }
});

test('neighbours never match and every palette colour is used', () => {
  assert.equal(five.shapes.length, 5);
  const paintings = rankPaintings(five);
  assert.ok(paintings.length > 0);
  for (const { palette, fills } of paintings) {
    assert.deepEqual([...new Set(fills)].sort(), [...palette].sort());
    five.shapes.forEach((s, i) => s.neighbours.forEach((n) => assert.notEqual(fills[i], fills[n])));
  }
});

test('fills follow the light and dark order of the source', () => {
  const t = traced((x) => (x < 300 ? [20, 20, 20] : x < 700 ? [128, 128, 128] : WHITE));
  const { fills } = paint3(t, ['tomato', 'gold', 'black']);
  const byLight = t.shapes.map((s, i) => [s.sourceColour, fills[i]]).sort();
  assert.deepEqual(
    byLight.map(([, fill]) => fill),
    ['black', 'tomato', 'gold'],
  );
});

test('two shapes only get two-colour palettes', () => {
  const t = traced((x) => (x < 500 ? RED : WHITE));
  const paintings = rankPaintings(t);
  assert.ok(paintings.length > 0 && paintings.every((p) => p.palette.length === 2));
});

test('a greyscale source ranks by lightness alone', () => {
  const near = [{ area: 1, lab: [0.6, 0, 0.01] }];
  const hued = [[0.7, 0.1, 0]];
  const turned = [[0.7, 0, -0.1]];
  assert.equal(paletteDistance(near, hued), paletteDistance(near, turned));
  const coloured = [{ area: 1, lab: [0.6, 0.1, 0] }];
  assert.ok(paletteDistance(coloured, hued) < paletteDistance(coloured, turned));
});

test('the SVG is solid fills and nothing else', () => {
  const svg = toSVG(five, rankPaintings(five)[0]);
  assert.doesNotMatch(svg, /opacity|filter|gradient|<image|rgba|<text/i);
  assert.match(svg, /viewBox="0 0 1280 720"/);
});

test('visible: 1 paints only the smallest shape', () => {
  const painting = rankPaintings(five)[0];
  const svg = toSVG(five, painting, { visible: 1 });
  assert.equal(svg.match(/ fill="(?!none)/g)?.length, 1);
  assert.ok(svg.includes(five.shapes.at(-1)!.path));
  assert.doesNotMatch(svg, /<rect|stroke=/);
});

const slope = traced((x, y) => (x > 700 ? WHITE : x + y * 0.7 < 480 ? RED : BLACK));
const drawing = toSVG(slope, { palette: [], fills: ['white', 'red', 'blue'] });
const pixels = await sharp(Buffer.from(drawing)).resize(1900).removeAlpha().raw().toBuffer();

test('nothing shows through between two shapes', () => {
  // white lies under the red and blue shapes; red and blue have no green in them
  let leaks = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    if ((i / 3) % 1900 < 1000 && pixels[i + 1] > 12) leaks++;
  }
  assert.equal(leaks, 0);
});

console.log('naming');

const disc = (cx: number, cy: number, r: number) => (x: number, y: number) =>
  Math.hypot(x - cx, y - cy) < r;

test('each form in the table is recognised', () => {
  const forms: [string, Paint][] = [
    ['Disc', (x, y) => (disc(600, 300, 150)(x, y) ? RED : WHITE)],
    ['Curve', (x, y) => (disc(0, 0, 400)(x, y) ? RED : WHITE)],
    ['Diagonal', (x, y) => (x + y < 500 ? RED : WHITE)],
    ['Band', (_, y) => (y > 300 && y < 420 ? RED : WHITE)],
    ['Corner', (x, y) => (x < 400 && y < 300 ? RED : WHITE)],
    ['Panel', (x, y) => (inside(x, y, [400, 200, 800, 500]) ? RED : WHITE)],
  ];
  for (const [form, paint] of forms) assert.equal(formOf(smallest(traced(paint))), form);
  const panel = smallest(traced(forms[5][1]));
  const loose = { ...panel, edges: panel.edges.map((e) => ({ ...e, kind: 'curve' })) };
  assert.equal(formOf(loose), 'Form');
});

test('three discs are Discs', () => {
  const discs = [disc(300, 200, 90), disc(700, 400, 110), disc(1050, 250, 100)];
  const t = traced((x, y) => (discs.some((d) => d(x, y)) ? BLACK : WHITE));
  assert.equal(titleOf(t, paint3(t, ['black', 'white'])), 'Black Discs with White');
});

test('the title reads as the spec does', () => {
  const t = traced((x, y) => (disc(0, 0, 420)(x, y) ? RED : y > 520 ? BLACK : YELLOW));
  const title = titleOf(t, paint3(t, ['tomato', 'gold', 'black']));
  assert.equal(title, 'Tomato Curve with Gold and Black');
});

test('two colours drop the and', () => {
  const t = traced((x, y) => (inside(x, y, [400, 200, 800, 500]) ? YELLOW : BLACK));
  assert.equal(titleOf(t, paint3(t, ['yellow', 'black'])), 'Yellow Panel with Black');
});

test('the background never names the piece', () => {
  // the largest shape has the curved outline, the square sits inside the frame
  const t = traced((x, y) =>
    inside(x, y, [900, 100, 1100, 300]) ? RED : disc(1280, 0, 1150)(x, y) ? WHITE : BLACK,
  );
  const only = { ...t, shapes: t.shapes.filter((s) => s.sourceColour !== '#000000') };
  const painting = { palette: ['red', 'white'], fills: ['white', 'tomato'] };
  assert.match(titleOf(only, painting), /^Tomato Panel/);
});

test('rebeccapurple reads as Rebecca Purple', () => {
  const t = traced((x, y) => (inside(x, y, [400, 200, 800, 500]) ? BLACK : WHITE));
  const painting = { palette: ['white', 'rebeccapurple'], fills: ['white', 'rebeccapurple'] };
  assert.equal(titleOf(t, painting), 'Rebecca Purple Panel with White');
  assert.equal(fileNameOf('Rebecca Purple Panel with White'), 'rebecca-purple-panel-with-white');
});

test('a repeated title gets a numeral and a revisit keeps its own', () => {
  const name = createNamer();
  assert.equal(name('a', 'Gold Panel with Black'), 'Gold Panel with Black');
  assert.equal(name('b', 'Gold Panel with Black'), 'Gold Panel with Black II');
  assert.equal(name('a', 'Gold Panel with Black'), 'Gold Panel with Black');
  assert.equal(name('c', 'Gold Panel with Black'), 'Gold Panel with Black III');
});

console.log('intake');

test('only the newest request is current', () => {
  const latest = createLatest();
  const first = latest.next();
  const second = latest.next();
  assert.deepEqual([latest.isCurrent(first), latest.isCurrent(second)], [false, true]);
});

test('a drop gives its image, an unlabelled file, or nothing', () => {
  const pdf = { name: 'a.pdf', type: 'application/pdf' };
  const photo = { name: 'b.jpg', type: 'image/jpeg' };
  const unlabelled = { name: 'c.heic', type: '' };
  const from = (files?: object[]) => fileFrom({ dataTransfer: files && { files } } as never);
  assert.equal(from([pdf, photo]), photo);
  assert.equal(from([unlabelled]), unlabelled);
  assert.equal(from([pdf]), null);
  assert.equal(from([]), null);
  assert.equal(from(), null);
});

const steps: string[] = [];
const globals = globalThis as Record<string, unknown>;
globals.createImageBitmap = async () => ({ width: 8000, height: 6000, close() {} });
globals.OffscreenCanvas = class {
  constructor(width: number, height: number) {
    steps.push(`${width * height <= MAX_PIXELS && width * height > MAX_PIXELS * 0.99}`);
  }
  getContext() {
    return {
      fillStyle: '',
      fillRect() {
        steps.push(this.fillStyle);
      },
      drawImage: () => steps.push('image'),
      getImageData: () => ({ data: [] }),
    };
  }
};
await readImage(new Blob());

test('a huge photo is scaled down, and transparency becomes white', () => {
  assert.deepEqual(steps, ['true', 'white', 'image']);
});

console.log(`\n${passed} passed`);
