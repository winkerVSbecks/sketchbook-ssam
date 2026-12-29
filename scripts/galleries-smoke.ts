/**
 * Node smoke test for `galleries.json`: its shape, what its paths resolve to, and the rules for
 * writing it. Writes go to a temp folder; the real file is only read.
 * Run: `npx tsx scripts/galleries-smoke.ts`.
 */
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, resolveConfig } from 'prettier';
import {
  applyChange,
  expandPath,
  newId,
  normalizePath,
  pageFile,
  parseChange,
  parseGalleries,
  type Change,
  type GalleriesFile,
} from '../archive-app/src/galleries/model.ts';
import { createGalleriesStore } from '../archive-app/src/galleries/server/store.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  console.log(`  ✓ ${name}`);
}

// ---------- paths ----------

const known = {
  sketches: ['sketches/a/one', 'sketches/a/two', 'sketches/a/deep/three', 'sketches/solo'],
  pages: new Set(['found/index.html', 'found/debug.html']),
};

await test('a path is a sketch, a folder or a page', () => {
  assert.deepEqual(expandPath('sketches/solo', known), ['sketches/solo']);
  assert.deepEqual(expandPath('/sketches/solo.ts', known), ['sketches/solo']);
  assert.deepEqual(expandPath('sketches/a/', known), ['sketches/a/one', 'sketches/a/two']);
  assert.deepEqual(expandPath('/found/', known), ['/found/']);
  assert.deepEqual(expandPath('/found/debug.html?x=1', known), ['/found/debug.html?x=1']);
  for (const gone of ['sketches/nope', '/nope/', '/found', '/../found/', '', 'sketches/so']) {
    assert.deepEqual(expandPath(gone, known), [], gone);
  }
  assert.equal(normalizePath(' sketches/a/ '), 'sketches/a');
  assert.equal(pageFile('/'), 'index.html');
  assert.equal(pageFile('/.git/x.html'), null);
});

// ---------- shape ----------

const parse = (data: unknown) => parseGalleries(JSON.stringify(data));
const withEntries = (...entries: unknown[]) =>
  parse({ galleries: [{ id: 'a', title: 'A', entries }] });

await test('a damaged file is refused with a reason', () => {
  assert.ok(withEntries({ path: 'sketches/solo', date: '2027-01-31', extra: 1 }).ok);
  const refused: [ReturnType<typeof parse>, RegExp][] = [
    [parseGalleries('{ "galleries": ['), /not valid JSON/],
    [parse([]), /"galleries" list/],
    [parse({ galleries: [{ id: 'A b', title: 'x', entries: [] }] }), /"id"/],
    [parse({ galleries: [{ id: 'a', title: ' ', entries: [] }] }), /"title"/],
    [parse({ galleries: [{ id: 'a', title: 'x' }] }), /"entries"/],
    [
      parse({ galleries: ['x', 'y'].map((title) => ({ id: 'a', title, entries: [] })) }),
      /two galleries/,
    ],
    [withEntries('sketches/solo'), /"path"/],
    [withEntries({ path: 'sketches/a' }, { path: 'sketches/a/' }), /twice/],
    [withEntries({ path: 'sketches/a', date: '2027-02-30' }), /date/],
    [withEntries({ path: 'sketches/a', caption: 3 }), /caption/],
  ];
  for (const [parsed, reason] of refused) {
    assert.ok(!parsed.ok);
    assert.match(parsed.error, reason);
  }
});

await test('new ids are readable and unique', () => {
  assert.equal(newId('Jan: Jālī & co!', []), 'jan-jali-co');
  assert.equal(newId('January', ['january', 'january-2']), 'january-3');
  assert.equal(newId('☀️', []), 'gallery');
});

// ---------- changes ----------

await test('a change is applied by path, or refused', () => {
  const file: GalleriesFile = {
    galleries: [
      {
        id: 'a',
        title: 'A',
        entries: [{ path: 'sketches/a/one' }, { path: 'sketches/gone' }, { path: 'sketches/solo' }],
      },
    ],
  };
  const original = structuredClone(file);
  const paths = (change: Change) =>
    applyChange(file, change, known).galleries[0]!.entries.map((e) => e.path);
  const [one, gone, solo] = ['sketches/a/one', 'sketches/gone', 'sketches/solo'];
  const move = { op: 'move', id: 'a' } as const;
  assert.deepEqual(paths({ ...move, path: solo, before: one }), [solo, one, gone]);
  assert.deepEqual(paths({ ...move, path: one, before: solo }), [gone, one, solo]);
  assert.deepEqual(paths({ ...move, path: one, before: null }), [gone, solo, one]);
  assert.deepEqual(paths({ ...move, path: one, before: one }), [one, gone, solo]);
  // A missing entry can still be taken out; nothing else can be done to it.
  assert.deepEqual(paths({ op: 'remove', id: 'a', path: gone }), [one, solo]);

  const set = { op: 'set-entry', id: 'a', was: '' } as const;
  const refused: [Change, RegExp][] = [
    [{ ...move, path: gone, before: null }, /not a sketch/],
    [{ ...set, path: gone, field: 'note', value: 'x' }, /not a sketch/],
    [{ op: 'add', id: 'a', path: 'sketches/nope' }, /not a sketch/],
    [{ op: 'add', id: 'a', path: 'sketches/solo/' }, /already/],
    [{ op: 'remove', id: 'a', path: 'sketches/a/two' }, /no longer/],
    [{ op: 'remove', id: 'b', path: one }, /no gallery/],
    [{ op: 'delete', id: 'a' }, /still has entries/],
    [{ ...set, path: one, field: 'date', value: 'soon' }, /not a day/],
    [{ ...set, path: one, field: 'caption', value: 'x', was: 'old' }, /changed/],
    [{ op: 'set-gallery', id: 'a', field: 'title', value: ' ', was: 'A' }, /title/],
    [{ op: 'create', title: ' ' }, /title/],
  ];
  for (const [change, reason] of refused) {
    assert.throws(() => applyChange(file, change, known), reason, JSON.stringify(change));
  }
  assert.deepEqual(file, original, 'the given file is never edited');
  for (const bad of [
    null,
    {},
    { op: 'add', id: 'a' },
    { op: 'set-gallery', id: 'a', field: 'id' },
  ]) {
    assert.throws(() => parseChange(bad), /not a change/);
  }
});

// ---------- the file on disk ----------

const root = mkdtempSync(join(tmpdir(), 'galleries-'));
const target = join(root, 'galleries.json');
const read = () => readFileSync(target, 'utf8');
const store = createGalleriesStore(root);
const change = async (c: Change) => {
  const reply = await store.change(c);
  assert.equal(reply.error, undefined);
  assert.ok(await check(read(), { ...(await resolveConfig(target)), filepath: target }), read());
  return reply;
};

try {
  writeFileSync(join(root, '.prettierrc'), readFileSync(join(repoRoot, '.prettierrc')));
  mkdirSync(join(root, 'src/sketches/a'), { recursive: true });
  mkdirSync(join(root, 'found'));
  writeFileSync(join(root, 'found/index.html'), '');
  for (const name of ['solo', 'a/one', 'a/two']) {
    writeFileSync(join(root, `src/sketches/${name}.ts`), 'export const sketch = () => {};\n');
  }
  writeFileSync(join(root, 'src/sketches/a/helper.ts'), 'export const x = 1;\n');

  await test('app and hand edits to the file are all kept', async () => {
    await change({ op: 'create', title: 'Set', path: 'sketches/solo' });
    await change({ op: 'add', id: 'set', path: 'sketches/a' });
    const hand = JSON.parse(read());
    hand.galleries[0].entries[0].note = 'by hand';
    hand.galleries[0].entries[0].mood = 'kept';
    hand.galleries[0].entries.push({ path: '/found/' });
    hand.about = 'kept too';
    writeFileSync(target, JSON.stringify(hand));
    const reply = await change({ op: 'move', id: 'set', path: '/found/', before: 'sketches/solo' });
    assert.ok(reply.file);
    assert.deepEqual(reply.resolved['sketches/a'], ['sketches/a/one', 'sketches/a/two']);
    assert.deepEqual(JSON.parse(read()), {
      galleries: [
        {
          id: 'set',
          title: 'Set',
          entries: [
            { path: '/found/' },
            { path: 'sketches/solo', note: 'by hand', mood: 'kept' },
            { path: 'sketches/a' },
          ],
        },
      ],
      about: 'kept too',
    });
    assert.match(read(), /^ +\{ "path": "sketches\/solo", "note": "by hand", "mood": "kept" \},$/m);
  });

  await test('a caption keeps its line breaks, quotes and emoji', async () => {
    const caption = '  Chrome "nalee" ’n’ more 👩🏽‍🎨\n\n\\ back\tslash\u2028end\n';
    const set = { op: 'set-entry', id: 'set', path: 'sketches/solo' } as const;
    await change({ ...set, field: 'caption', value: caption, was: '' });
    writeFileSync(target, JSON.stringify(JSON.parse(read()), null, 4));
    await change({ ...set, field: 'date', value: '2027-01-02', was: '' });
    assert.equal(JSON.parse(read()).galleries[0].entries[1].caption, caption);

    const before = read();
    const stale = await store.change({ ...set, field: 'caption', value: 'new', was: 'older' });
    assert.match(stale.error ?? '', /changed in galleries\.json/);
    assert.ok(stale.file, 'a refused change still answers with the file');
    assert.equal(read(), before);
    await change({ ...set, field: 'caption', value: '', was: caption });
    assert.ok(!('caption' in JSON.parse(read()).galleries[0].entries[1]));
  });

  await test('quick edits do not drop each other', async () => {
    await Promise.all(
      ['One', 'Two', 'Three'].map((title) => store.change({ op: 'create', title })),
    );
    await change({ op: 'delete', id: 'two' });
    const ids = JSON.parse(read()).galleries.map((g: { id: string }) => g.id);
    assert.deepEqual(ids, ['set', 'one', 'three']);
  });

  await test('a deleted sketch shows as missing', async () => {
    unlinkSync(join(root, 'src/sketches/solo.ts'));
    const reply = await store.read();
    assert.ok(reply.file);
    assert.deepEqual(reply.resolved['sketches/solo'], []);
  });

  await test('a malformed file is never written', async () => {
    const broken = '{ "galleries": [ oops';
    writeFileSync(target, broken);
    const reply = await store.change({ op: 'create', title: 'New' });
    assert.equal(reply.file, null);
    assert.match(reply.error ?? '', /not valid JSON/);
    assert.equal(read(), broken);
    assert.deepEqual(
      readdirSync(root).filter((name) => name.endsWith('.tmp')),
      [],
    );
  });

  // Only the format: entries may be missing while Varun moves sketches about.
  await test("the repo's own galleries.json can be read", async () => {
    const parsed = parseGalleries(readFileSync(join(repoRoot, 'galleries.json'), 'utf8'));
    assert.ok(parsed.ok, parsed.ok ? '' : parsed.error);
  });
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log('galleries: ok');
