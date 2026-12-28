/**
 * Node smoke test for the endless pages of domain polygon windows: layout only, no canvas.
 * Run: `npx tsx scripts/infinite-list-smoke.ts`
 */
import assert from 'node:assert/strict';
import { createPages, type Item } from '../src/sketches/domain-polygon/infinite/pages';

const quiet = console.log;
const base = { margin: [0.125, 0.125] as [number, number], gap: 0.02, inset: 10, toolbar: 20 };
for (const [width, height] of [
  [1080, 1080],
  [560, 700],
]) {
  const options = { ...base, seed: 7, width, height };
  console.log = () => {};
  const pages = createPages(options);
  const run = Array.from({ length: 300 }, (_, i) => pages.page(i));
  const later = createPages(options).page(250);
  console.log = quiet;

  assert.deepEqual(later, run[250], 'a page is the same however you reach it');
  assert.equal(
    new Set(run.flat().map((item) => item.id)).size,
    run.flat().length,
    'ids are unique',
  );
  run.forEach((page, i) => {
    assert(page.length > 0, `page ${i} is filled`);
    page.forEach((a, k) => {
      assert(a.w > 0 && a.h > 0 && a.x >= 0 && a.x + a.w <= width && a.y + a.h <= height);
      for (const b of page.slice(k + 1)) assert(!overlap(a, b), `page ${i}: windows stay apart`);
      for (const [x, y] of a.piece ?? [])
        assert(
          x > a.x - 0.01 && x < a.x + a.w + 0.01 && y > a.y - 0.01 && y < a.y + a.h + 0.01,
          'a piece stays in its domain',
        );
    });
  });
  const windows = run.flat().filter((item) => item.kind === 'window').length;
  console.log(
    `  ✓ ${width} × ${height}: 300 pages, ${windows} windows, ${run.flat().length - windows} open`,
  );
}

console.log = () => {};
const ring = createPages({ ...base, seed: 7, width: 1080, height: 1080, loop: 9 });
const lap = Array.from({ length: 18 }, (_, i) => ring.page(i));
console.log = quiet;
for (let i = 0; i < 9; i++) {
  assert.equal(lap[i + 9], lap[i], 'the tenth page is the first again');
  assert(
    lap[i].some((item) => item.kind === 'window' && item.piece),
    'no page without a window',
  );
}
console.log('  ✓ nine pages loop');

function overlap(a: Item, b: Item): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
