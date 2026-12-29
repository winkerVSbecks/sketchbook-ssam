/**
 * Node smoke test for saving stars (`archive-app/src/review/server/keepers.ts`), on temp files.
 * Run: `npx tsx scripts/companion-keepers-smoke.ts`
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readKeepers, setKeepers } from '../archive-app/src/review/server/keepers';

let passed = 0;
const dir = await mkdtemp(join(tmpdir(), 'keepers-'));
const path = join(dir, 'keepers.json');
const test = async (name: string, body: () => Promise<void>) => {
  await rm(path, { force: true });
  await body();
  passed++;
  console.log(`  ok ${name}`);
};
const batch = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `${String(from + i).padStart(3, '0')}.png`);

try {
  await test('a missing file reads as no stars', async () => {
    assert.deepEqual(await readKeepers(path), []);
  });

  await test('a batch is saved whole, sorted, in the format the file always had', async () => {
    assert.equal(await setKeepers(path, ['b.png', 'a.png', 'b.png'], true), true);
    assert.equal(await readFile(path, 'utf8'), JSON.stringify(['a.png', 'b.png'], null, 2));
    assert.deepEqual(await readdir(dir), ['keepers.json'], 'no temp file is left');
  });

  await test('unstarring a batch leaves the other stars', async () => {
    await setKeepers(path, batch(0, 12), true);
    await setKeepers(path, batch(2, 12), false);
    assert.deepEqual(await readKeepers(path), batch(0, 2));
  });

  await test('writes made at the same moment all land', async () => {
    const groups = Array.from({ length: 20 }, (_, i) => batch(i * 10, i * 10 + 10));
    await Promise.all(groups.map((names) => setKeepers(path, names, true)));
    assert.deepEqual(await readKeepers(path), batch(0, 200));
    await Promise.all([setKeepers(path, batch(0, 100), false), setKeepers(path, ['x.png'], true)]);
    assert.deepEqual(await readKeepers(path), [...batch(100, 200), 'x.png']);
  });

  await test('an unusable file is refused, never overwritten', async () => {
    for (const text of ['["a.png",', '{"a.png":true}']) {
      await writeFile(path, text);
      assert.equal(await setKeepers(path, ['b.png'], true), false);
      assert.equal(await readFile(path, 'utf8'), text);
    }
  });

  await test('a failed write does not block the next one', async () => {
    await assert.rejects(setKeepers(join(dir, 'missing', 'keepers.json'), ['a.png'], true));
    assert.equal(await setKeepers(path, ['a.png'], true), true);
  });
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log(`${passed} tests passed`);
