/**
 * Node smoke test for the companion's search (`archive-app/src/app/search.ts`).
 * Run: `npx tsx scripts/companion-search-smoke.ts`
 */
import assert from 'node:assert/strict';

import { dayEntries, findEntries, workEntries } from '../archive-app/src/app/search';
import type { FileAttribution } from '../archive-app/src/review/attribution';
import type { SketchEntry } from '../archive-app/src/types';

const sketch = (id: string, firstCommitDate: string) =>
  ({ id, name: id.split('/').at(-1), path: `src/${id}.ts`, firstCommitDate }) as SketchEntry;
const label = (series: string) => ({ series, sketch: null }) as FileAttribution;

const entries = [
  ...workEntries(
    [
      sketch('sketches/nalee/weave', '2026-01-02T10:00:00Z'),
      sketch('sketches/nalee/river', '2026-02-02T10:00:00Z'),
      sketch('sketches/dots', '2026-03-02T10:00:00Z'),
      sketch('sketches/december/one', '2026-12-01T10:00:00Z'),
    ],
    { 'a.png': label('sketches/nalee'), 'b.png': label('sketches/lost') },
  ),
  ...dayEntries([
    '2026.05.17-11.00.00.png',
    '2026.05.17-10.00.00.png',
    '2026.12.01-10.00.00.png',
    'stray.png',
  ]),
];
const find = (query: string) => findEntries(entries, query);

// Series first, then its sketches, newest first.
assert.deepEqual(
  find('nalee').map((e) => [e.code, e.title]),
  [
    ['S001', 'nalee'],
    ['P0002', 'nalee/river'],
    ['P0001', 'nalee/weave'],
  ],
);
const [nalee] = find('nalee');
assert.equal(nalee?.href, '/series/nalee');
assert.equal(nalee?.meta, '2 sketches, 1 render');

// A sketch opens selected in Works, found by name or by plate number.
assert.equal(find('weave')[0]?.href, '/works#sel=sketches%2Fnalee%2Fweave');
assert.equal(find('p0001')[0]?.title, 'nalee/weave');
assert.equal(find('riv nal')[0]?.title, 'nalee/river', 'words in any order');

// A series with renders and nothing archived is still reachable.
assert.equal(find('lost')[0]?.href, '/series/lost');

// A day is found the way it is stamped, typed or said, and opens on its first render.
for (const query of [
  '2026.05.17',
  '2026-05-17',
  '2026/5/17',
  'may 17',
  'May  17, 2026',
  '17 may 2026',
]) {
  assert.equal(find(query)[0]?.href, '/renders#2026.05.17-10.00.00.png', query);
}
assert.equal(find('2026.05.17')[0]?.meta, '2 renders');

// A typed date opens the day before a sketch made on it.
for (const query of ['2026-12-01', '2026.12.01', 'dec 1', '1 december']) {
  assert.equal(find(query)[0]?.code, 'day', query);
}
assert.equal(find('2026-12-01')[1]?.code, 'P0004', 'the sketch comes after');
assert.deepEqual(find('2025-12-01'), [], 'a day of another year');

assert.deepEqual(find('nothing like it'), []);
assert.deepEqual(find('  '), []);

console.log('companion search: ok');
