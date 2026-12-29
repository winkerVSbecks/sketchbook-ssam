/**
 * Node smoke test for the endless pages of domain polygon windows: layout only, no canvas.
 * Run: `npx tsx scripts/infinite-list-smoke.ts`
 */
import assert from 'node:assert/strict';
import { CARDS, createFeed, FEED_DURATION } from '../src/sketches/domain-polygon/infinite/feed';
import { createPages, type Item } from '../src/sketches/domain-polygon/infinite/pages';
import { cut, slideBy } from '../src/sketches/domain-polygon/infinite/slide';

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
    // Across the page's middle three quarters, a fifth of the way is narrower than this.
    for (const { w } of page) assert(w > width * 0.155, `page ${i} is at most 4 across`);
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

for (let i = 0; i < 9; i++)
  for (const across of [true, false]) {
    const at = (t: number, item: Item) => {
      const [dx, dy] = slideBy(lap[i], ring.polygon(i), across, t);
      return cut(
        ring.polygon(i).map(([x, y]): Point => [x + dx, y + dy]),
        item.room,
      );
    };
    for (const item of lap[i]) {
      assert(Math.abs(areaOf(at(0, item))) < 0.01, `page ${i}: the polygon starts out of sight`);
      const off = Math.abs(areaOf(at(1, item))) - Math.abs(areaOf(item.piece ?? []));
      assert(Math.abs(off) < 0.5, `page ${i}: it ends up where the loop has it`);
    }
  }
console.log('  ✓ a polygon slides in from outside to its place');

const feed = createFeed(1080, 1350);
for (let t = 0; t <= 1; t += 1 / 500) {
  const now = (1 + t) * FEED_DURATION;
  const lap = feed.scroll(now + FEED_DURATION) - feed.scroll(now);
  assert(Math.abs(lap - CARDS * 1080) < 0.01, 'every lap scrolls alike');
}
for (let card = 1; card <= CARDS * 2; card++) {
  const seam = (card * FEED_DURATION) / CARDS;
  const step = feed.scroll(seam) - feed.scroll(seam - 0.01);
  assert(Math.abs(step) < 0.05, `card ${card} has settled before the next one`);
  const { appear, load } = feed.stop(card);
  assert(load > appear, `card ${card} is a ghost before it loads`);
  assert(Math.abs(card * 1080 - 135 - feed.scroll(load)) < 40, `card ${card} loads in the middle`);
}
console.log(`  ✓ the feed loops, ${FEED_DURATION / 1000} s a lap`);

function areaOf(points: Point[]): number {
  return points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length];
    return sum + (x * v - u * y) / 2;
  }, 0);
}

function overlap(a: Item, b: Item): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
