/**
 * Node smoke test for the social post queue (picking rules, history, marks, queue, media).
 * Never touches the network. Run: `npx tsx scripts/social-smoke.ts`.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import ffmpeg from '@ffmpeg-installer/ffmpeg';
import sharp from 'sharp';
import type { AttributionFile, FileAttribution } from '../archive-app/src/review/attribution.ts';
import {
  approvedNames,
  eligible,
  groupOf,
  nextNoons,
  sessionsOf,
  stemOf,
  torontoDay,
  type PostMarks,
} from '../archive-app/src/review/posts.ts';
import {
  readPostMarks,
  setMark,
  setRejected,
} from '../archive-app/src/review/server/post-marks.ts';
import { checkBatch, pickCandidates, unmarked } from './social/batch.ts';
import { contactSheets, prepare, probe } from './social/media.ts';
import {
  addSent,
  madeAt,
  parseLookups,
  planQueue,
  postedStems,
  postsToCheck,
  readDrafts,
  takenDays,
  unrecorded,
} from './social/queue.ts';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const NO_MARKS: PostMarks = { marks: {}, rejected: [] };

function labelled(series: string): FileAttribution {
  return {
    series,
    sketch: null,
    path: null,
    pathAtExport: null,
    method: 'jev',
    confidence: 0.9,
    candidates: [],
    taggedAt: '2026-10-17T00:00:00.000Z',
  };
}

/* ---------- rules ---------- */

const [a, b, c, d] = [
  '2026.01.01-10.00.00.png',
  '2026.01.02-10.00.00.png',
  '2026.01.03-10.00.00.png',
  '2026.01.04-10.00.00.mp4',
] as const;

await test('stemOf ignores extension and unsafe characters', () => {
  assert.equal(stemOf('2026.12.20-09.06.43.mp4'), stemOf('2026.12.20-09.06.43.jpg'));
  assert.equal(stemOf('Frame 1.png'), stemOf('Frame-1.png'));
  assert.notEqual(stemOf('arcs-2026.01.01-10.00.00.png'), stemOf('2026.01.01-10.00.00.png'));
  assert.notEqual(stemOf('2026.01.01-10.00.00-12d11f1.png'), stemOf('2026.01.01-10.00.00.png'));
});

await test('sessions split after 45 minutes and skip undated files', () => {
  const s = sessionsOf([
    '2026.01.01-11.30.01.png',
    'x.png',
    '2026.01.01-10.45.00.png',
    '2026.01.01-10.00.00.png',
  ]);
  assert.deepEqual(s, [
    {
      key: '2026.01.01-10.00.00.png',
      names: ['2026.01.01-10.00.00.png', '2026.01.01-10.45.00.png'],
    },
    { key: '2026.01.01-11.30.01.png', names: ['2026.01.01-11.30.01.png'] },
  ]);
});

await test('groupOf prefers the series, then the session, then the file itself', () => {
  const files: AttributionFile['files'] = { [a]: labelled('sketches/nalee') };
  const sessions = sessionsOf([a, b]);
  assert.deepEqual(groupOf(a, sessions, files), { kind: 'series', key: 'sketches/nalee' });
  assert.deepEqual(groupOf(b, sessions, files), { kind: 'session', key: b });
  assert.deepEqual(groupOf('x.png', sessions, files), { kind: 'session', key: 'x.png' });
});

await test('eligible drops posted, marked and rejected groups', () => {
  const marks: PostMarks = {
    marks: { [b]: { verdict: 'no', note: '', at: '' } },
    rejected: [{ kind: 'session', key: c }],
  };
  const posted = new Set([stemOf(a.replace('.png', '.jpg'))]);
  assert.deepEqual(eligible([a, b, c, d], posted, marks, sessionsOf([a, b, c, d]), {}), [d]);
});

await test('a rejected series drops every session with that label', () => {
  const files: AttributionFile['files'] = {
    [a]: labelled('sketches/nalee'),
    [b]: labelled('sketches/nalee'),
  };
  const marks: PostMarks = { marks: {}, rejected: [{ kind: 'series', key: 'sketches/nalee' }] };
  assert.deepEqual(eligible([a, b, d], new Set(), marks, sessionsOf([a, b, d]), files), [d]);
  assert.deepEqual(eligible([a, b, d], new Set(), NO_MARKS, sessionsOf([a, b, d]), files), [
    a,
    b,
    d,
  ]);
});

await test('noons start today if there is time, skip taken days and survive DST', () => {
  assert.deepEqual(nextNoons(new Date('2027-03-12T16:45:00Z'), new Set(['2027-03-14']), 2), [
    '2027-03-13T17:00:00.000Z',
    '2027-03-15T16:00:00.000Z',
  ]);
  // 03:00 UTC is still the evening before in Toronto, so "tomorrow" is the 13th there.
  assert.deepEqual(nextNoons(new Date('2027-03-13T03:00:00Z'), new Set(), 1), [
    '2027-03-13T17:00:00.000Z',
  ]);
  // Today counts until 30 minutes before noon, unless something is already scheduled.
  const morning = new Date('2027-03-12T16:29:00Z');
  assert.deepEqual(nextNoons(morning, new Set(), 1), ['2027-03-12T17:00:00.000Z']);
  assert.deepEqual(nextNoons(morning, new Set(['2027-03-12']), 1), ['2027-03-13T17:00:00.000Z']);
  assert.equal(torontoDay(new Date('2027-01-01T04:59:00Z')), '2026-12-31');
});

const tmp = mkdtempSync(join(tmpdir(), 'social-smoke-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

/* ---------- history ---------- */

const draft = (id: number, status: string, at: string, title: string | null = null) => ({
  id,
  status,
  social_set_id: 101486,
  preview: '🌄',
  draft_title: title,
  updated_at: at,
  scheduled_date: status === 'published' ? null : at,
  published_at: status === 'published' ? at : null,
});
const page = (results: object[], count = results.length) => JSON.stringify({ results, count });

await test('saved pages are read once each, and never from another account', () => {
  const saved = page([draft(7, 'published', '2026-01-04T20:00:00Z')]);
  assert.deepEqual(readDrafts([saved, saved]), [
    {
      id: 7,
      status: 'published',
      preview: '🌄',
      title: null,
      updatedAt: '2026-01-04T20:00:00Z',
      date: '2026-01-04T20:00:00Z',
    },
  ]);
  assert.deepEqual(readDrafts([page([draft(8, 'draft', '2026-01-04T20:00:00Z')])]), []);
  const foreign = { ...draft(9, 'published', '2026-01-04T20:00:00Z'), social_set_id: 172703 };
  assert.throws(() => readDrafts([page([foreign])]), /172703/);
});

await test('a cut-off list of waiting posts is refused, a cut-off list of past posts is fine', () => {
  const at = '2026-01-04T20:00:00Z';
  assert.throws(() => readDrafts([page([draft(1, 'scheduled', at)], 17)]), /1 of 17 scheduled/);
  assert.equal(readDrafts([page([draft(1, 'published', at)], 565)]).length, 1);
});

await test('posts to check are unread ones made up to 7 days after a render of that kind', () => {
  const at = (id: number, preview: string, updated: string) => ({
    ...draft(id, 'published', updated),
    preview,
  });
  const posts = readDrafts([
    page([
      at(1, '🌄', '2026-01-01T09:00:00Z'), // before the render
      at(2, '🌄', '2026-01-01T15:30:00Z'), // half an hour after it, Toronto time
      at(3, '🎥', '2026-01-02T15:30:00Z'), // a video cannot be a still
      at(4, 'Some text', '2026-01-08T14:00:00Z'),
      at(5, '🌄', '2026-01-09T14:00:00Z'), // too late
      at(6, '🌄', '2026-01-02T15:30:00Z'), // already read
    ]),
  ]);
  const known = new Set(['6']);
  assert.deepEqual(postsToCheck(posts, [a], known, []), [2, 4]);
  assert.deepEqual(postsToCheck(posts, [`holes-${a}`], known, []), [2, 4]);
  const shot = 'CleanShot 2026-01-01 at 10.00.00@2x.png';
  assert.deepEqual(postsToCheck(posts, [shot], known, []), [2, 4]);
  assert.equal(madeAt('Frame 1.png'), null);
});

await test('waiting posts are always checked, whatever their date, unless we made them', () => {
  const posts = readDrafts([
    page([
      draft(1, 'scheduled', '2027-05-01T17:00:00Z'),
      draft(2, 'scheduled', '2027-05-02T17:00:00Z'),
    ]),
    page([draft(3, 'planned', '2027-05-03T17:00:00Z')]),
  ]);
  const sent = [{ name: b, draftId: 2, publishAt: '2027-05-02T17:00:00Z' }];
  assert.deepEqual(postsToCheck(posts, [a], new Set(['1']), sent), [1, 3]);
  assert.deepEqual([...takenDays(posts)], ['2027-05-01', '2027-05-02', '2027-05-03']);
});

await test('a post from an interrupted run is found by title, even once published', () => {
  const posts = readDrafts([
    page([draft(1, 'published', '2026-06-01T17:00:00Z', a)]),
    page([draft(2, 'error', '2026-06-02T17:00:00Z', b)]),
    page([draft(3, 'scheduled', '2026-06-03T17:00:00Z', c)]),
    page([draft(4, 'published', '2026-06-04T17:00:00Z', 'My own title')]),
  ]);
  const sent = [{ name: c, draftId: 3, publishAt: '2026-06-03T17:00:00Z' }];
  assert.deepEqual(unrecorded(posts, [a, b, c, d], sent), [
    { name: a, draftId: 1, publishAt: '2026-06-01T17:00:00Z' },
    { name: b, draftId: 2, publishAt: '2026-06-02T17:00:00Z' },
  ]);
});

await test('looked-up filenames become history, and a gap in them is refused', () => {
  const history = parseLookups(`7 ${a}\n7 ${b}\n8 NONE\n\n9 Frame 1.png\n`);
  assert.deepEqual(history, { 7: [a, b], 8: [], 9: ['Frame 1.png'] });
  assert.deepEqual([...postedStems(history)], [a, b, 'Frame 1.png'].map(stemOf));
  assert.throws(() => parseLookups(`7 ${a}\n8 ERROR`), /8 ERROR/);
  assert.throws(() => parseLookups('not a line'), /not a line/);
});

/* ---------- marks ---------- */

await test('twenty concurrent marks all land, and one can be cleared', async () => {
  const file = join(tmp, 'marks.json');
  const mark = { verdict: 'post', note: '', at: '2026-12-22T00:00:00.000Z' } as const;
  assert.deepEqual(await readPostMarks(file), NO_MARKS);
  const names = Array.from({ length: 20 }, (_, i) => `f${i}.png`);
  await Promise.all(names.map((n) => setMark(file, n, mark)));
  // Insertion order is the order they were marked in, which is the order they are posted in.
  assert.deepEqual(Object.keys((await readPostMarks(file))!.marks), names);
  await setMark(file, 'f0.png', null);
  assert.deepEqual(Object.keys((await readPostMarks(file))!.marks), names.slice(1));
});

await test('rejecting is idempotent and can be undone', async () => {
  const file = join(tmp, 'rejects.json');
  const group = { kind: 'series', key: 'sketches/nalee' } as const;
  await setRejected(file, group, true);
  await setRejected(file, group, true);
  assert.deepEqual((await readPostMarks(file))?.rejected, [group]);
  await setRejected(file, { kind: 'session', key: 'sketches/nalee' }, false);
  assert.deepEqual((await readPostMarks(file))?.rejected, [group]);
  await setRejected(file, group, false);
  assert.deepEqual((await readPostMarks(file))?.rejected, []);
});

await test('a malformed marks file is never overwritten', async () => {
  const file = join(tmp, 'broken.json');
  for (const bad of ['{ nope', '[]', '{"marks":3}']) {
    writeFileSync(file, bad);
    assert.equal(await readPostMarks(file), null);
    assert.equal(await setMark(file, 'a.png', { verdict: 'no', note: '', at: '' }), false);
    assert.equal(readFileSync(file, 'utf8'), bad);
  }
});

/* ---------- queue ---------- */

await test('approved means marked post, in marking order, and not in a rejected sketch', () => {
  const post = { verdict: 'post', note: '', at: '' } as const;
  const marks: PostMarks = {
    marks: { [d]: post, [a]: post, [b]: { ...post, verdict: 'no' }, [c]: post },
    rejected: [{ kind: 'session', key: c }],
  };
  assert.deepEqual(approvedNames(marks, sessionsOf([a, b, c, d]), {}), [d, a]);
});

const NOW = new Date('2027-01-10T18:00:00Z');
const noon = (day: number) => `2027-01-${day}T17:00:00.000Z`;

await test('one a day, skipping taken days, posted and already sent renders', () => {
  const sent = [{ name: b, draftId: 1, publishAt: noon(11) }];
  assert.deepEqual(
    planQueue([a, b, c, d], new Set([stemOf(a)]), sent, new Set(['2027-01-12']), NOW),
    [
      { name: c, publishAt: noon(13) },
      { name: d, publishAt: noon(14) },
    ],
  );
});

await test('records made at the same time are all kept, and never twice', async () => {
  const file = join(tmp, 'sent.json');
  const entry = (i: number) => ({ name: `f${i}.png`, draftId: i, publishAt: noon(11) });
  await Promise.all(Array.from({ length: 8 }, (_, i) => addSent(file, entry(i))));
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { draftId: number }[];
  assert.deepEqual(saved.map((s) => s.draftId).sort(), [0, 1, 2, 3, 4, 5, 6, 7]);
  await assert.rejects(addSent(file, entry(3)), /f3\.png was already recorded/);
});

/* ---------- media ---------- */

const clip = (name: string, size: string, seconds: number, rate: number): string => {
  const path = join(tmp, name);
  const source = `testsrc=size=${size}:rate=${rate}:duration=${seconds}`;
  execFileSync(
    ffmpeg.path,
    ['-v', 'error', '-f', 'lavfi', '-i', source, '-pix_fmt', 'yuv420p', '-c:v', 'libx264', path],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  return path;
};

await test('prepare leaves a clip within limits alone and shrinks a 2160px one', async () => {
  const small = clip('2026.01.01-10.00.00.mp4', '320x320', 1, 10);
  assert.deepEqual(await prepare(small, tmp), { path: small, fileName: basename(small) });

  const big = clip('2026.01.01-11.00.00.mp4', '2160x2160', 1, 5);
  const before = readFileSync(big);
  const out = await prepare(big, tmp);
  assert.notEqual(out.path, big);
  assert.equal(out.fileName, basename(big));
  const info = await probe(out.path);
  assert.deepEqual([info.codec, info.pixFmt, info.width], ['h264', 'yuv420p', 1920]);
  assert.ok(Math.abs(info.seconds - 1) < 0.1);
  assert.ok(before.equals(readFileSync(big)));
});

await test('a clip over 180 s is refused by name', async () => {
  const long = clip('2026.01.01-12.00.00.mp4', '64x64', 181, 1);
  await assert.rejects(prepare(long, tmp), /2026\.01\.01-12\.00\.00\.mp4.*180 s/);
});

await test('an image over 5 MB becomes a JPEG under it with a safe, matching name', async () => {
  const path = join(tmp, 'Frame 1.png');
  const noise = { type: 'gaussian', mean: 128, sigma: 60 } as const;
  await sharp({ create: { width: 2400, height: 2400, channels: 3, background: '#000', noise } })
    .png()
    .toFile(path);
  const out = await prepare(path, tmp);
  assert.equal(out.fileName, 'Frame-1.jpg');
  assert.equal(stemOf(out.fileName), stemOf('Frame 1.png'));
  assert.ok(readFileSync(out.path).length <= 5 * 1024 * 1024);
  assert.equal((await sharp(out.path).metadata()).width, 2160);
});

/* ---------- batches ---------- */

await test('candidates are the last export and last video of each session, eligible only', () => {
  const session = [
    '2026.02.01-10.00.00.mp4',
    '2026.02.01-10.05.00.mp4',
    '2026.02.01-10.10.00.png',
    '2026.02.01-10.15.00.png',
  ];
  const sessions = sessionsOf([...session, a]);
  assert.deepEqual(pickCandidates(sessions, [...session, a], 10), [a, session[1], session[3]]);
  // With the last export posted, the one before it stands in.
  assert.deepEqual(pickCandidates(sessions, session.slice(0, 3), 10), [session[1], session[2]]);
});

await test('candidates over the count are spread evenly over time', () => {
  const names = Array.from(
    { length: 10 },
    (_, i) => `2026.03.${String(i + 1).padStart(2, '0')}-10.00.00.png`,
  );
  const got = pickCandidates(sessionsOf(names), names, 5);
  assert.deepEqual(
    got,
    [0, 2, 4, 6, 8].map((i) => names[i]),
  );
});

await test('a batch reports every unusable pick at once', () => {
  const problems = checkBatch(
    [
      { name: a, alt: 'Fine' },
      { name: a, alt: 'Again' },
      { name: b, alt: '  ' },
      { name: 'gone.png', alt: 'Gone' },
      { name: c, alt: 'Posted' },
    ],
    [a, b, c],
    new Set([a, b]),
  );
  assert.equal(problems.length, 4);
  for (const [i, text] of [
    `${a}: picked twice`,
    `${b}: no alt text`,
    'gone.png: not in output/',
    `${c}: already posted, marked or rejected`,
  ].entries()) {
    assert.equal(problems[i], text);
  }
  assert.deepEqual(checkBatch([{ name: a, alt: 'Fine' }], [a], new Set([a])), []);
  assert.deepEqual(checkBatch({ picks: [] }, [a], new Set([a])), [
    'expected a non-empty list of { name, alt }',
  ]);
});

await test('unmarked ignores answered renders and rejected sketches', () => {
  const pick = (name: string) => ({
    name,
    alt: '',
    group: { kind: 'session', key: name } as const,
  });
  const marks: PostMarks = {
    marks: { [a]: { verdict: 'no', note: '', at: '' } },
    rejected: [{ kind: 'session', key: b }],
  };
  assert.deepEqual(unmarked([pick(a), pick(b), pick(c)], marks), [c]);
});

await test('contact sheets number every candidate and show three frames of a video', async () => {
  const dir = join(tmp, 'sheets');
  clip('2026.01.05-10.00.00.mp4', '64x64', 2, 10);
  await sharp({ create: { width: 50, height: 50, channels: 3, background: '#f00' } })
    .png()
    .toFile(join(tmp, '2026.01.05-11.00.00.png'));
  const sheets = await contactSheets(
    tmp,
    ['2026.01.05-10.00.00.mp4', '2026.01.05-11.00.00.png', 'broken.png'],
    dir,
  );
  assert.deepEqual(
    sheets.files.map((f) => basename(f)),
    ['sheet-01.jpg'],
  );
  assert.deepEqual(sheets.unreadable, ['broken.png']);
  // Four tiles in one row: three frames, then the still.
  const { width, height } = await sharp(sheets.files[0]).metadata();
  assert.deepEqual([width, height], [1800, 324]);
});

console.log(`${passed} tests passed`);
