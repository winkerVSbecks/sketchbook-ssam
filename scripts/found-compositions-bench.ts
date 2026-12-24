/**
 * Runs the found-compositions detector on the local fixtures: timings, whether
 * two runs match, and how many of the prototype's hand-picked frames it finds.
 * Run: `npx tsx scripts/found-compositions-bench.ts`
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';

import { detect } from '../found-compositions/detect.js';
import { overlap } from '../found-compositions/score.js';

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

async function main() {
  if (!existsSync(FIXTURES)) throw new Error(`no fixtures in ${FIXTURES}`);
  let matched = 0;
  let known = 0;
  for (const file of readdirSync(FIXTURES).sort()) {
    if (!/\.(jpe?g|png|webp)$/i.test(file)) continue;
    const pixels = await load(join(FIXTURES, file));
    detect(pixels); // warm up, so timings are not of cold code
    const started = performance.now();
    const { timings, ...first } = detect(pixels);
    const ms = Math.round(performance.now() - started);
    const { timings: _, ...second } = detect(pixels);
    assert.deepEqual(first, second, `${file} changed between runs`);

    const steps = Object.entries(timings).map(([k, v]) => `${k} ${Math.round(v as number)}`);
    console.log(`${file}: ${ms} ms (${steps.join(', ')}), repeatable`);
    console.log(
      `  scores ${first.candidates
        .slice(0, 5)
        .map((c) => c.score.toFixed(2))
        .join(' ')}`,
    );
    for (const [x, y, w] of PROTOTYPE[parse(file).name] ?? []) {
      const right = Math.min(pixels.width, x + w);
      const picked = { x, y, w: right - x, h: Math.min(pixels.height - y, (w * 9) / 16) };
      const best = Math.max(0, ...first.candidates.map((c) => overlap(c.frame, picked)));
      known++;
      if (best >= 0.3) matched++;
      console.log(`  prototype ${x}, ${y}, ${w}: best overlap ${best.toFixed(2)}`);
    }
  }
  console.log(`prototype frames matched: ${matched}/${known}`);
}

await main();
