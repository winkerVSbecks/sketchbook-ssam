/**
 * Node smoke test for the companion's joined model (`archive-app/src/data/`): numbering, the join,
 * every status field, damaged state files, and the server's caching. Fixture data only.
 * Run: `npx tsx scripts/companion-data-smoke.ts`.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createWorkSource, lastCommits } from '../archive-app/src/data/server/work-source.ts';
import {
  parseSource,
  parseSources,
  SOURCE_KEYS,
  type SourceKey,
} from '../archive-app/src/data/sources.ts';
import { LABEL_WAIT_MS, staleSketches, workStatus } from '../archive-app/src/data/status.ts';
import { joinWork, numberWork, seriesSummary } from '../archive-app/src/data/work.ts';
import { parseName } from '../archive-app/src/review/model.ts';
import type { SketchEntry } from '../archive-app/src/types.ts';
import { WINDOW_AFTER_MS } from './output-sketches/shortlist.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

// ---------- fixtures ----------

const sketch = (id: string, firstCommitDate: string, extra: Partial<SketchEntry> = {}) => ({
  id,
  name: id.split('/').at(-1) ?? id,
  path: `src/${id}.ts`,
  firstCommitDate,
  year: Number(firstCommitDate.slice(0, 4)),
  lastCommitSha: `sha-${id}`,
  archivedAt: '2026-12-01T00:00:00.000Z',
  cloudinary: { publicId: id, url: `https://img/${id}.png`, version: 1, width: 10, height: 20 },
  ...extra,
});

const SKETCHES: SketchEntry[] = [
  sketch('sketches/nalee/sketches/basic', '2025-03-01T10:00:00-05:00'),
  sketch('sketches/grid/maker', '2025-02-01T10:00:00-05:00'),
  sketch('sketches/nalee/sketches/polar', '2026-12-10T10:00:00-05:00'),
  sketch('sketches/loner', '2025-04-01T10:00:00-04:00'),
];

const node = (id: string, colorSystems: string[]) => ({ id, colorSystems });
const label = (series: string | null, extra = {}) => ({
  series,
  sketch: series && `${series}/x`,
  path: null,
  pathAtExport: null,
  method: series ? 'jev' : 'unlabelled',
  confidence: 0.9,
  candidates: [],
  taggedAt: '2026-10-18T00:00:00.000Z',
  ...extra,
});

const NALEE_OLD = '2026.10.01-10.00.00.png';
const NALEE_KEPT = '2026.10.02-10.00.00.mp4';
const NALEE_WAITS = '2026.10.03-10.00.00.png';
const NALEE_NO = '2026.10.04-10.00.00.png';
const GRID = '2026.10.05-10.00.00.png';
const GONE = '2026.10.06-10.00.00.png';
const UNSURE = '2026.10.07-10.00.00.png';
const FAILED = '2026.10.08-10.00.00.png';
const UNASKED = '2026.10.09-10.00.00.png';
const FRESH = '2026.12.27-10.00.00.png';
const STRAY = 'constructor';
const NAMES = [
  ...[STRAY, GRID, NALEE_KEPT, NALEE_OLD, FRESH, UNSURE],
  ...[FAILED, GONE, UNASKED, NALEE_WAITS, NALEE_NO],
];
const NOW = new Date('2026-12-28T17:30:00.000Z');

const FIXTURE: Record<SourceKey, unknown> = {
  archive: { generatedAt: '2026-12-19T00:00:00.000Z', sketches: SKETCHES },
  atlas: {
    generatedAt: '2026-12-19T12:00:00.000Z',
    nodes: [
      node('sketches/nalee/sketches/basic', ['clrs', 'mindful']),
      node('sketches/nalee/sketches/polar', ['mindful']),
      node('sketches/grid/maker', ['clrs']),
      node('sketches/departed', []),
    ],
    threads: [
      { key: 'packing', name: 'Packing', note: '', members: ['sketches/nalee/sketches/basic'] },
      { key: 'other', name: 'Other', note: '', members: ['sketches/loner'] },
    ],
    colorSystems: [{ key: 'mindful', name: 'Mindful Palettes' }],
    edges: [
      ['sketches/grid/maker', 'sketches/nalee/sketches/basic', 0.4],
      ['sketches/nalee/sketches/polar', 'sketches/grid/maker', 0.7],
      ['sketches/loner', 'sketches/nalee/sketches/basic', 0.5],
      ['sketches/nalee/sketches/basic', 'sketches/nalee/other/x', 0.9],
      ['sketches/loner', 'sketches/grid/maker', 0.99],
    ],
  },
  insights: { generatedAt: '2026-10-11T15:19:12.331Z' },
  labels: {
    version: 1,
    model: 'jev',
    thresholds: null,
    files: {
      [NALEE_OLD]: label('sketches/nalee'),
      [NALEE_KEPT]: label('sketches/nalee', { taggedAt: '2026-10-19T00:00:00.000Z' }),
      // Written before series labels existed: the series comes from the sketch.
      [NALEE_WAITS]: { ...label('sketches/nalee'), series: undefined },
      [NALEE_NO]: label('sketches/nalee'),
      [GRID]: label('sketches/grid'),
      [GONE]: label('sketches/deleted-one', { deleted: true }),
      [UNSURE]: label(null, { reason: 'low-confidence' }),
      [FAILED]: label(null, { reason: 'error' }),
      '2020.01.01-00.00.00.png': label('sketches/nalee'),
    },
  },
  keepers: [NALEE_KEPT, GRID, 'no-longer-here.png'],
  batch: [
    { name: NALEE_WAITS, alt: '', group: { kind: 'series', key: 'sketches/nalee' } },
    { name: NALEE_NO, alt: '', group: { kind: 'series', key: 'sketches/nalee' } },
    { name: GONE, alt: '', group: { kind: 'series', key: 'sketches/deleted-one' } },
  ],
  marks: {
    marks: {
      [NALEE_NO]: { verdict: 'no', note: '', at: '' },
      [NALEE_KEPT]: { verdict: 'post', note: '', at: '' },
      [UNSURE]: { verdict: 'post', note: '', at: '' },
    },
    rejected: [{ kind: 'series', key: 'sketches/deleted-one' }],
  },
  history: {
    // Uploaded under a converted name, and one post recorded in both files.
    '11': ['2026-10-01-10-00-00.jpg'],
    '12': [NALEE_KEPT],
  },
  queue: [
    { name: FRESH, draftId: 14, publishAt: '2026-12-30T17:00:00.000Z' },
    { name: NALEE_KEPT, draftId: 12, publishAt: '2026-12-28T17:00:00.000Z' },
    { name: GRID, draftId: 13, publishAt: '2026-12-29T17:00:00.000Z' },
  ],
};

const texts = (changes: Partial<Record<SourceKey, string | null>> = {}) => ({
  ...(Object.fromEntries(SOURCE_KEYS.map((k) => [k, JSON.stringify(FIXTURE[k])])) as Record<
    SourceKey,
    string
  >),
  ...changes,
});
const workWith = (changes: Partial<Record<SourceKey, string | null>> = {}, now = NOW) =>
  joinWork(parseSources(texts(changes)), NAMES, now);
const statusWith = (
  changes: Partial<Record<SourceKey, string | null>> = {},
  since: Date | null = null,
) => workStatus(workWith(changes), { now: NOW, since, files: [] });

async function main(): Promise<void> {
  console.log('companion data smoke');

  await test('plates and series are numbered by first commit date', () => {
    const { plates, catalogue } = numberWork(SKETCHES);
    assert.deepEqual(
      plates.map((p) => [p.label, p.id]),
      [
        ['P0001', 'sketches/grid/maker'],
        ['P0002', 'sketches/nalee/sketches/basic'],
        ['P0003', 'sketches/loner'],
        ['P0004', 'sketches/nalee/sketches/polar'],
      ],
    );
    assert.deepEqual(
      [...catalogue],
      [
        ['sketches/grid', 1],
        ['sketches/nalee', 2],
        ['sketches/loner', 3],
      ],
    );
  });

  await test('numbers do not depend on archive order, re-renders or missing images', () => {
    const before = numberWork(SKETCHES);
    const after = numberWork(
      [...SKETCHES]
        .reverse()
        .map((s) => ({ ...s, archivedAt: 'later', lastCommitSha: 'x', cloudinary: undefined })),
    );
    assert.deepEqual(
      after.plates.map((p) => [p.number, p.id]),
      before.plates.map((p) => [p.number, p.id]),
    );
    assert.deepEqual([...after.catalogue], [...before.catalogue]);
    assert.equal(after.plates[0].image, null);
  });

  await test('a newer sketch takes the next number and moves none', () => {
    const before = numberWork(SKETCHES);
    const after = numberWork([sketch('sketches/a-new-one', '2026-12-20T00:00:00Z'), ...SKETCHES]);
    assert.deepEqual(after.plates.slice(0, 4), before.plates);
    assert.equal(after.plates[4].id, 'sketches/a-new-one');
    assert.equal(after.catalogue.get('sketches/a-new-one'), 4);
  });

  await test('dates compare as instants across UTC offsets, and ties break by id', () => {
    const { plates } = numberWork([
      sketch('sketches/later', '2025-06-01T09:00:00-05:00'),
      sketch('sketches/earlier', '2025-06-01T10:00:00+02:00'),
      sketch('sketches/b', '2025-07-01T00:00:00Z'),
      sketch('sketches/a', '2025-07-01T00:00:00Z'),
    ]);
    assert.deepEqual(
      plates.map((p) => p.name),
      ['earlier', 'later', 'a', 'b'],
    );
  });

  await test('a series joins plates, renders, keepers, kin, threads and colour systems', () => {
    const s = seriesSummary(workWith(), 'nalee');
    assert.ok(s);
    assert.equal(s.id, 'nalee');
    assert.equal(s.label, 'S002');
    assert.deepEqual(
      s.plates.map((p) => p.number),
      [2, 4],
    );
    // Newest first, only files still in output/, old-style labels included.
    assert.deepEqual(
      s.renders.map((r) => r.name),
      [NALEE_NO, NALEE_WAITS, NALEE_KEPT, NALEE_OLD],
    );
    assert.equal(s.keepers, 1);
    assert.deepEqual(s.kin, [
      {
        id: 'grid',
        key: 'sketches/grid',
        weight: 0.7,
        links: 2,
        via: ['sketches/nalee/sketches/polar', 'sketches/grid/maker'],
      },
      {
        id: 'loner',
        key: 'sketches/loner',
        weight: 0.5,
        links: 1,
        via: ['sketches/nalee/sketches/basic', 'sketches/loner'],
      },
    ]);
    assert.deepEqual(
      s.threads.map((t) => t.key),
      ['packing'],
    );
    assert.deepEqual(s.colorSystems, [
      { key: 'mindful', name: 'Mindful Palettes', count: 2 },
      { key: 'clrs', name: 'clrs', count: 1 },
    ]);
  });

  await test('posts carry one state each, matched to renders by stem', () => {
    const work = workWith();
    const states = Object.fromEntries(work.posts.map((p) => [p.name, p.state]));
    assert.deepEqual(states, {
      [FRESH]: 'scheduled',
      [GRID]: 'scheduled',
      [NALEE_KEPT]: 'sent',
      [NALEE_OLD]: 'sent',
      [NALEE_NO]: 'declined',
      [UNSURE]: 'approved',
      [NALEE_WAITS]: 'picked',
      [GONE]: 'declined',
    });
    assert.equal(work.posts.length, 8, 'a post in both files is listed once');
    const nalee = seriesSummary(work, 'nalee');
    assert.deepEqual(
      nalee?.posts.map((p) => p.name).sort(),
      [NALEE_OLD, NALEE_KEPT, NALEE_WAITS, NALEE_NO].sort(),
    );
  });

  await test('a series is found by id or key, with or without plates', () => {
    const work = workWith();
    assert.equal(seriesSummary(work, 'sketches/nalee')?.id, 'nalee');
    const gone = seriesSummary(work, 'deleted-one');
    assert.deepEqual([gone?.catalogue, gone?.label, gone?.renders.length], [null, null, 1]);
    assert.equal(seriesSummary(work, 'nope'), null);
    assert.equal(seriesSummary(work, 'constructor'), null);
  });

  await test('status counts renders since a time, and the latest one', () => {
    const since = new Date(parseName(UNASKED).ts ?? 0);
    const { renders } = statusWith({}, since);
    assert.equal(renders.total, NAMES.length);
    assert.equal(renders.keepers, 2);
    assert.deepEqual(renders.since, { at: since.toISOString(), count: 1 });
    assert.equal(renders.latest?.name, FRESH);
    assert.equal(statusWith().renders.since, null);
  });

  await test('status splits unlabelled renders by what tag:output would do', () => {
    assert.equal(LABEL_WAIT_MS, WINDOW_AFTER_MS);
    assert.deepEqual(statusWith().labels, {
      labelled: 6,
      unlabelled: 5,
      due: 3, // the failed one, the one never asked, and the undated stray
      waiting: 1,
      undecided: 1,
      updatedAt: '2026-10-19T00:00:00.000Z',
    });
  });

  await test('stale sketches follow the archive command', () => {
    const file = (id: string, sha: string | null) => ({ id, path: `src/${id}.ts`, sha });
    const archived = [
      sketch('sketches/same', '2025-01-01', { lastCommitSha: 'a' }),
      sketch('sketches/changed', '2025-01-01', { lastCommitSha: 'a' }),
      sketch('sketches/no-image', '2025-01-01', { lastCommitSha: 'a', cloudinary: undefined }),
      sketch('sketches/untracked', '2025-01-01', { lastCommitSha: 'a' }),
    ];
    const files = [
      file('sketches/same', 'a'),
      file('sketches/changed', 'b'),
      file('sketches/no-image', 'a'),
      file('sketches/untracked', null),
      file('sketches/new', null),
    ];
    assert.deepEqual(
      staleSketches(files, archived).map((s) => [s.id, s.reason]),
      [
        ['sketches/changed', 'changed'],
        ['sketches/no-image', 'no-image'],
        ['sketches/untracked', 'untracked'],
        ['sketches/new', 'new'],
      ],
    );
    const unknown = workStatus(workWith(), { now: NOW, since: null, files: null });
    assert.deepEqual(unknown.archive, {
      total: 4,
      generatedAt: '2026-12-19T00:00:00.000Z',
      stale: null,
    });
  });

  await test('status gives the age of the Atlas and what it lacks', () => {
    assert.deepEqual(statusWith().atlas, {
      generatedAt: '2026-12-19T12:00:00.000Z',
      ageDays: 9,
      missing: ['sketches/loner'],
      departed: ['sketches/departed'],
      insights: { writtenAt: '2026-10-11T15:19:12.331Z', startedSince: 1 },
    });
  });

  await test('status counts the queue in Toronto days still to come', () => {
    assert.deepEqual(statusWith().queue, {
      daysLeft: 2,
      lastAt: '2026-12-30T17:00:00.000Z',
      upcoming: [
        { name: GRID, publishAt: '2026-12-29T17:00:00.000Z' },
        { name: FRESH, publishAt: '2026-12-30T17:00:00.000Z' },
      ],
      approved: 1,
    });
  });

  await test('with every file missing, the renders still show', () => {
    const work = joinWork(parseSources({}), NAMES, NOW);
    const s = workStatus(work, { now: NOW, since: null, files: [] });
    assert.ok(Object.values(s.sources).every((state) => state === 'missing'));
    assert.equal(s.renders.total, NAMES.length);
    assert.equal(s.labels?.unlabelled, NAMES.length);
    assert.deepEqual(s.archive, { total: 0, generatedAt: null, stale: [] });
    assert.equal(s.atlas, null);
    assert.equal(s.queue?.daysLeft, 0);
    assert.deepEqual([work.posts, work.seriesKeys], [[], []]);
  });

  await test('a damaged file blanks its own section and no other', () => {
    const whole = statusWith();
    const section: Partial<Record<SourceKey, 'labels' | 'archive' | 'atlas' | 'queue'>> = {
      labels: 'labels',
      archive: 'archive',
      atlas: 'atlas',
      queue: 'queue',
    };
    for (const key of SOURCE_KEYS) {
      const s = statusWith({ [key]: '{"half": ' });
      assert.equal(s.sources[key], 'malformed', key);
      const own = section[key];
      if (own) assert.equal(s[own], null, key);
      if (key !== 'archive') assert.deepEqual(s.archive, whole.archive, key);
      if (key !== 'archive' && key !== 'atlas' && key !== 'insights')
        assert.deepEqual(s.atlas, whole.atlas, key);
      assert.equal(s.renders.total, NAMES.length, key);
      seriesSummary(workWith({ [key]: 'null' }), 'nalee');
    }
    assert.equal(statusWith({ marks: '[]' }).queue?.approved, null);
    assert.equal(statusWith({ insights: '3' }).atlas?.insights, null);
  });

  await test('valid JSON of the wrong shape is malformed', () => {
    const wrong: Record<SourceKey, unknown> = {
      archive: { generatedAt: NOW, sketches: [{ id: 'x', firstCommitDate: 'soon' }] },
      atlas: { generatedAt: NOW, nodes: [{ id: 'x' }], threads: [], colorSystems: [], edges: [] },
      insights: { generatedAt: 'soon' },
      labels: { version: 2, files: {} },
      keepers: [1],
      batch: [{ name: 'x' }],
      marks: { marks: {} },
      history: { '1': 'x.png' },
      queue: [{ name: 'x', draftId: 1, publishAt: 'soon' }],
    };
    for (const key of SOURCE_KEYS) {
      assert.equal(parseSource(key, JSON.stringify(wrong[key])).state, 'malformed', key);
      assert.equal(parseSource(key, JSON.stringify(FIXTURE[key])).state, 'ok', key);
    }
  });

  await test('git log gives the newest commit for each path', () => {
    const log = '\0c3\n\nsrc/sketches/a.ts\n\0c2\n\0c1\n\nsrc/sketches/a.ts\nsrc/sketches/b c.ts\n';
    assert.deepEqual(
      [...lastCommits(log)],
      [
        ['src/sketches/a.ts', 'c3'],
        ['src/sketches/b c.ts', 'c1'],
      ],
    );
  });

  await test('the server re-reads only what changed, and asks git once per HEAD', async () => {
    const root = mkdtempSync(join(tmpdir(), 'companion-'));
    try {
      const write = (path: string, text: string) => {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      };
      write('.git/logs/HEAD', 'one\n');
      write('archive-app/archive.json', JSON.stringify(FIXTURE.archive));
      write('output/.review/keepers.json', JSON.stringify([GRID]));
      write(`output/${GRID}`, '');
      write('src/sketches/grid/maker.ts', 'ssam(sketch as Sketch, settings);');
      write('src/sketches/grid/helper.ts', 'export {};');
      write('src/sketches/_test/try.ts', 'ssam(sketch, settings);');

      let [gitCalls, lists] = [0, 0];
      let gitWorks = true;
      const source = createWorkSource({
        repoRoot: root,
        listRenders: async () => {
          lists++;
          return readdirSync(join(root, 'output')).filter((n) => !n.startsWith('.'));
        },
        git: async () => {
          gitCalls++;
          if (!gitWorks) throw new Error('no git');
          return '\0moved-on\n\nsrc/sketches/grid/maker.ts\n';
        },
      });

      const [first] = await Promise.all([source.status(null, NOW), source.status(null, NOW)]);
      assert.deepEqual(first.archive?.stale, [
        { id: 'sketches/grid/maker', path: 'src/sketches/grid/maker.ts', reason: 'changed' },
      ]);
      assert.equal(first.renders.keepers, 1);
      assert.equal(first.sources.atlas, 'missing');
      await source.status(null, NOW);
      await source.series('grid', NOW);
      assert.equal(gitCalls, 1, 'even for two requests at once');

      const calls = [gitCalls, lists];
      await source.status(null, NOW);
      assert.deepEqual([gitCalls, lists], calls);

      write('output/.review/keepers.json', '[]');
      write(`output/${FRESH}`, '');
      utimesSync(join(root, 'output'), new Date(), new Date(Date.now() + 5000));
      const second = await source.status(null, NOW);
      assert.deepEqual([second.renders.keepers, second.renders.total], [0, 2]);

      write('.git/logs/HEAD', 'one\ntwo\n');
      gitWorks = false;
      assert.equal((await source.status(null, NOW)).archive?.stale, null);
      gitWorks = true;
      assert.equal((await source.status(null, NOW)).archive?.stale?.length, 1, 'tries again');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  await test('a scheduled post turns to sent when its time comes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'companion-'));
    try {
      const review = join(root, 'output/.review');
      mkdirSync(review, { recursive: true });
      writeFileSync(join(root, 'output', GRID), '');
      writeFileSync(join(review, 'sketches.json'), JSON.stringify(FIXTURE.labels));
      writeFileSync(join(review, 'social-queue.json'), JSON.stringify(FIXTURE.queue));
      const source = createWorkSource({ repoRoot: root, listRenders: async () => [GRID] });
      const stateAt = async (at: string) =>
        (await source.series('grid', new Date(at)))?.posts.map((p) => p.state);
      assert.deepEqual(await stateAt('2026-12-29T16:59:00.000Z'), ['scheduled']);
      assert.deepEqual(await stateAt('2026-12-29T17:01:00.000Z'), ['sent']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  console.log(`\n${passed} tests passed`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
