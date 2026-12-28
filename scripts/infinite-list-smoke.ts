/**
 * Node smoke test for the endless domain polygon list: no canvas, only the layout.
 * Run: `npx tsx scripts/infinite-list-smoke.ts`
 */
import assert from 'node:assert/strict';
import { area, clip, convexOrder, createFeed } from '../src/sketches/domain-polygon/infinite/feed';
import { palettes } from '../src/sketches/domain-polygon/infinite/palettes';

const ROWS = 1500;
for (const columns of [3, 4, 6])
  for (const seed of [1, 2, 3]) {
    const feed = createFeed({ seed, columns, palettes, invert: 0.3 });
    feed.ensure(ROWS);

    const taken = new Set<string>();
    for (const c of feed.cells)
      for (let y = c.y; y < c.y + c.h; y++)
        for (let x = c.x; x < c.x + c.w; x++) {
          assert(
            x < columns && !taken.has(`${x},${y}`),
            'cells stay in the list and never overlap',
          );
          taken.add(`${x},${y}`);
        }
    for (let y = 0; y < ROWS; y++)
      for (let x = 0; x < columns; x++) assert(taken.has(`${x},${y}`), `no hole at ${x},${y}`);

    feed.shapes.forEach((shape, i) => {
      const pts = shape.corners.map(feed.placed);
      assert(
        convexOrder(pts, (p) => p),
        'every shape is convex',
      );
      assert(shape.colors.length === 3, 'every shape has three colours');
      const next = feed.shapes[i + 1];
      if (next) assert(Math.abs(next.top - shape.bottom) < 1e-9, 'shapes meet at one height');
      if (next)
        assert(
          next.corners.some((c) => shape.corners.includes(c)),
          'and share that corner',
        );
      let shown = 0;
      for (const c of feed.cellsBetween(shape.top, shape.bottom))
        shown += area(clip(pts, c.x, c.y, c.x + c.w, c.y + c.h));
      assert(Math.abs(shown - area(pts)) < 1e-6, 'the pieces add up to the shape');
    });
    const again = createFeed({ seed, columns, palettes, invert: 0.3 });
    for (let r = 0; r <= ROWS; r += 3) again.ensure(r);
    assert.deepEqual(
      again.shapes.slice(0, 300).map((s) => s.corners.map(again.placed)),
      feed.shapes.slice(0, 300).map((s) => s.corners.map(feed.placed)),
      'the same list, however it is scrolled',
    );
    console.log(
      `  ✓ ${columns} columns, seed ${seed}: ${feed.shapes.length} shapes, ${feed.cells.length} cells`,
    );
  }
console.log(palettes.length, 'palettes');
