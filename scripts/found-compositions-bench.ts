/**
 * Runs the found-compositions detector on the local fixtures: timings, whether
 * two runs match, and how many of the prototype's hand-picked frames it finds.
 * Run: `npx tsx scripts/found-compositions-bench.ts`
 * `--example varun 4` rewrites the drop screen's painting from that fixture's fourth result.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { detect } from '../found-compositions/detect.js';
import { rankPaintings, titleOf, toSVG } from '../found-compositions/paint.js';
import { overlap } from '../found-compositions/score.js';
import { CSS_COLOURS } from '../found-compositions/taste.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'found-compositions',
  'fixtures',
);

/** x, y and width of the frames picked by hand for the prototype. */
const PROTOTYPE: Record<string, [number, number, number][]> = {
  yale: [
    [824.3, 4.5, 140],
    [1119, 192, 170],
  ],
  nasa: [
    [218, 470, 240],
    [1080, 340, 192],
  ],
  wiki: [
    [783, 641, 112],
    [652, 222, 236],
  ],
  varun: [[797, 430, 320]],
  chromatic: [[860, 470, 220]],
  genuary: [[960, 60, 160]],
};

async function load(file: string) {
  const { data, info } = await sharp(file)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
}

type Composition = ReturnType<typeof detect>['compositions'][number];
type Painting = ReturnType<typeof rankPaintings>[number];

/**
 * Renders at full size and counts pixels that are neither a palette colour nor
 * a blend of two of them. Three colours can only blend where borders meet, so
 * those few points are left out.
 */
async function strayPixels(composition: Composition, painting: Painting) {
  const [width, height] = [3840, 2160];
  const svg = toSVG(composition, painting, { width, height });
  const { data, info } = await sharp(Buffer.from(svg)).raw().toBuffer({ resolveWithObject: true });
  const colours = painting.palette.map((name) =>
    [1, 3, 5].map((i) =>
      parseInt(CSS_COLOURS[name as keyof typeof CSS_COLOURS].hex.slice(i, i + 2), 16),
    ),
  );
  const pairs = colours.flatMap((a, i) => colours.slice(i + 1).map((b) => [a, b]));
  const meetings = composition.shapes.flatMap((s) =>
    s.edges.flatMap((e) => [e.from, e.to]).map(([x, y]) => [x * 3, y * 3]),
  );
  let stray = 0;
  for (let i = 0; i < width * height; i++) {
    const p = [0, 1, 2].map((c) => data[i * info.channels + c]);
    if (colours.some((c) => c[0] === p[0] && c[1] === p[1] && c[2] === p[2])) continue;
    const blended = pairs.some(([a, b]) => {
      const along = a.map((v, c) => b[c] - v);
      const size = along.reduce((sum, v) => sum + v * v, 0);
      const t = along.reduce((sum, v, c) => sum + v * (p[c] - a[c]), 0) / size;
      return p.every((v, c) => Math.abs(a[c] + along[c] * t - v) <= 3);
    });
    if (blended) continue;
    const [x, y] = [i % width, Math.floor(i / width)];
    if (!meetings.some(([u, v]) => Math.hypot(u - x, v - y) < 12)) stray++;
  }
  return stray;
}

/** A 12-megapixel stand-in for a photo: three planes, a disc, a soft shadow and grain. */
function photo() {
  const [width, height] = [4000, 3000];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const grain = ((x * 7919 + y * 104729) % 23) - 11;
      const shade = Math.min(1, Math.max(0, (x * 0.6 + y - 2600) / 60)) * 70;
      const disc = Math.hypot(x - 1100, y - 900) < 420;
      const base = disc ? [230, 180, 40] : y > 2100 ? [90, 95, 105] : [205, 90, 60];
      for (let c = 0; c < 3; c++) data[i + c] = base[c] - shade + grain;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

async function main() {
  if (!existsSync(FIXTURES)) throw new Error(`no fixtures in ${FIXTURES}`);
  let matched = 0;
  let known = 0;
  let strays = 0;
  for (const file of readdirSync(FIXTURES).sort()) {
    if (!/\.(jpe?g|png|webp)$/i.test(file)) continue;
    const pixels = await load(join(FIXTURES, file));
    const { timings: _, ...first } = detect(pixels); // also warms up the code being timed
    const started = performance.now();
    const { timings, ...second } = detect(pixels);
    const ms = Math.round(performance.now() - started);
    assert.deepEqual(first, second, `${file} changed between runs`);

    const steps = Object.entries(timings).map(([k, v]) => `${k} ${Math.round(v as number)}`);
    console.log(`${file}: ${ms} ms (${steps.join(', ')}), repeatable`);
    console.log(
      `  traced score (first score): ${first.compositions
        .map((c) => `${c.score.toFixed(2)} (${c.firstScore.toFixed(2)})`)
        .join('  ')}`,
    );
    for (const c of first.compositions) {
      const [painting] = rankPaintings(c);
      const stray = await strayPixels(c, painting);
      strays += stray;
      console.log(`  ${titleOf(c, painting)}${stray ? `: ${stray} stray pixels` : ''}`);
    }
    for (const [x, y, w] of PROTOTYPE[parse(file).name] ?? []) {
      const right = Math.min(pixels.width, x + w);
      const picked = { x, y, w: right - x, h: Math.min(pixels.height - y, (w * 9) / 16) };
      const best = Math.max(0, ...first.candidates.map((c) => overlap(c.frame, picked)));
      known++;
      if (best >= 0.3) matched++;
      console.log(`  prototype ${x}, ${y}, ${w}: best overlap ${best.toFixed(2)}`);
    }
  }
  const large = photo();
  const started = performance.now();
  const { compositions } = detect(large);
  const ms = Math.round(performance.now() - started);
  console.log(`12-megapixel stand-in: ${ms} ms, ${compositions.length} compositions`);
  console.log(`stray pixels at 3840 x 2160: ${strays}`);
  console.log(`prototype frames matched: ${matched}/${known}`);
}

/** Writes the painting on the empty drop screen: `--example <fixture> <nth composition>`. */
async function writeExample(name: string, nth: number) {
  const { compositions } = detect(await load(join(FIXTURES, `${name}.jpg`)));
  const { shapes, borders } = compositions[nth - 1];
  const [painting] = rankPaintings({ shapes, borders });
  writeFileSync(
    join(FIXTURES, '..', 'example.json'),
    `${JSON.stringify({ shapes, borders, painting }, null, 2)}\n`,
  );
  console.log(titleOf({ shapes, borders }, painting));
}

const [flag, name, nth] = process.argv.slice(2);
if (flag === '--example') await writeExample(name, Number(nth));
else await main();
