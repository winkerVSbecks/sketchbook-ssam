/**
 * Generator for the pixel title of `src/sketches/punjab-fields/title.ts`.
 *
 * The browser shapes the Gurmukhi (so the sihari sits left of its consonant,
 * the tippi above, the nukta below and each word's headline joins up), a
 * headless Chromium draws it in a real font at a large size, and each cell of a
 * coarse grid is lit when at least `--threshold` of it is inked. The rows are
 * printed as the `TITLE_ROWS` literal to paste into `title.ts`; any hand
 * tidying is then done there (and listed in its comment).
 *
 *   npx tsx scripts/punjab-fields-title-bitmap.ts [--rows 18] [--font "Gurmukhi Sangam MN"]
 *     [--weight 700] [--threshold 0.5]
 *   npx tsx scripts/punjab-fields-title-bitmap.ts --compare out.png
 *
 * `--compare` instead draws the baked `TITLE_ROWS` (as the sketch draws them:
 * white squares, a one-cell dark shadow) above the same phrase in the system
 * font, for someone who reads the script to check the shapes.
 *
 * Needs playwright-core's Chromium (`npm run cloud:install` once), and on
 * macOS the Gurmukhi fonts that ship with the system.
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright-core';

import { TITLE_ROWS, TITLE_TEXT } from '../src/sketches/punjab-fields/title';

interface Options {
  rows: number;
  font: string;
  weight: string;
  threshold: number;
  compare?: string;
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    rows: 18,
    font: 'Gurmukhi Sangam MN',
    weight: '700',
    threshold: 0.5,
  };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--rows') options.rows = Number(value);
    else if (flag === '--font') options.font = value;
    else if (flag === '--weight') options.weight = value;
    else if (flag === '--threshold') options.threshold = Number(value);
    else if (flag === '--compare') options.compare = value;
    else throw new Error(`unknown flag ${flag}`);
  }
  return options;
}

/** Runs in the page: the phrase as rows of `#` and `.`. */
function rasterise({
  text,
  font,
  weight,
  rows,
  threshold,
}: {
  text: string;
  font: string;
  weight: string;
  rows: number;
  threshold: number;
}): string[] {
  const size = 400;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(size * text.length);
  canvas.height = size * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${weight} ${size}px "${font}"`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, size / 4, size * 1.4);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const inked = (x: number, y: number) => data[(y * width + x) * 4 + 3] >= 128;
  let [top, bottom, left, right] = [height, -1, width, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inked(x, y)) continue;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  // Square cells, the ink's height split into `rows`.
  const cell = (bottom + 1 - top) / rows;
  const cols = Math.ceil((right + 1 - left) / cell);
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const [x0, y0] = [Math.round(left + c * cell), Math.round(top + r * cell)];
      const [x1, y1] = [Math.round(left + (c + 1) * cell), Math.round(top + (r + 1) * cell)];
      let [ink, all] = [0, 0];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          all++;
          if (x < width && inked(x, y)) ink++;
        }
      }
      line += all > 0 && ink / all >= threshold ? '#' : '.';
    }
    out.push(line);
  }
  return out;
}

/** Runs in the page: the baked rows over the system font's phrase, as a PNG data URL. */
function drawComparison({ rows, text, font }: { rows: string[]; text: string; font: string }) {
  const scale = 12;
  const pad = 48;
  const cols = rows[0].length;
  const width = cols * scale + 2 * pad;
  const gridHeight = (rows.length + 1) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = gridHeight * 2 + 4 * pad;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#7d8a6a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#031114';
  ctx.font = '20px sans-serif';
  ctx.fillText(`TITLE_ROWS, ${cols} × ${rows.length} cells`, pad, pad * 0.7);
  for (const [colour, dx] of [
    ['#031114', 1],
    ['#ffffff', 0],
  ] as const) {
    ctx.fillStyle = colour;
    rows.forEach((row, r) =>
      [...row].forEach((ch, c) => {
        if (ch === '#') ctx.fillRect(pad + (c + dx) * scale, pad + (r + dx) * scale, scale, scale);
      }),
    );
  }
  const textTop = pad * 3 + gridHeight;
  ctx.fillStyle = '#031114';
  ctx.font = '20px sans-serif';
  ctx.fillText(`system font: ${font}`, pad, textTop - pad * 0.3);
  ctx.fillStyle = '#ffffff';
  // Sized so its ink is as tall as the grid, and set where the grid is.
  ctx.font = `700 100px "${font}"`;
  const probe = ctx.measureText(text);
  const size =
    (100 * rows.length * scale) / (probe.actualBoundingBoxAscent + probe.actualBoundingBoxDescent);
  ctx.font = `700 ${size}px "${font}"`;
  const m = ctx.measureText(text);
  ctx.fillText(text, pad - m.actualBoundingBoxLeft * -1, textTop + m.actualBoundingBoxAscent);
  return canvas.toDataURL('image/png');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // tsx (esbuild) wraps named inner functions in `__name`, which the page lacks.
    await page.evaluate('window.__name = (f) => f');
    if (options.compare) {
      const url = await page.evaluate(drawComparison, {
        rows: TITLE_ROWS,
        text: TITLE_TEXT,
        font: options.font,
      });
      writeFileSync(options.compare, Buffer.from(url.split(',')[1], 'base64'));
      console.log(`wrote ${options.compare}`);
      return;
    }
    const rows = await page.evaluate(rasterise, { text: TITLE_TEXT, ...options });
    console.log(`// ${options.font} ${options.weight}, ${rows[0].length} × ${rows.length} cells`);
    console.log(`export const TITLE_ROWS = [\n${rows.map((r) => `  '${r}',`).join('\n')}\n];`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
