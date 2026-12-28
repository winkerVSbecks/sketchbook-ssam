/**
 * Node smoke test for the endless domain polygon list: no canvas, only the layout.
 * Run: `npx tsx scripts/infinite-list-smoke.ts`
 */
import assert from 'node:assert/strict';
import { area, clip, convexOrder, createFeed } from '../src/sketches/domain-polygon/infinite/feed';

const ROWS = 1500;
for (const columns of [3, 4, 6])
  for (const seed of [1, 2, 3]) {
    const feed = createFeed({ seed, columns, open: 0.5 });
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

    const share = feed.cells.filter((c) => c.kind === 'open').length / feed.cells.length;
    assert(share > 0.4 && share < 0.6, 'the list keeps its open space');

    feed.shapes.forEach((shape, i) => {
      assert(
        convexOrder(shape.points, (p) => p),
        'every shape is convex',
      );
      const next = feed.shapes[i + 1];
      if (next) assert(next.top > shape.bottom, 'shapes never run into each other');
      let shown = 0;
      for (const c of feed.cellsBetween(shape.top, shape.bottom))
        shown += area(clip(shape.points, c.x, c.y, c.x + c.w, c.y + c.h));
      assert(Math.abs(shown - area(shape.points)) < 1e-6, 'the pieces add up to the shape');
    });
    const again = createFeed({ seed, columns, open: 0.5 });
    for (let r = 0; r <= ROWS; r += 3) again.ensure(r);
    assert.deepEqual(
      again.shapes.slice(0, 100),
      feed.shapes.slice(0, 100),
      'the same list, however it is scrolled',
    );
    console.log(
      `  ✓ ${columns} columns, seed ${seed}: ${feed.shapes.length} shapes, ${feed.cells.length} cells`,
    );
  }
