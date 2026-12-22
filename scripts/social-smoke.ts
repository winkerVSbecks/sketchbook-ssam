/**
 * Node smoke test for the social post queue (picking rules, Typefully client, marks, queue).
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
  emptyHistory,
  planQueue,
  postedStems,
  sendQueue,
  syncHistory,
  type History,
  type QueueDeps,
  type QueueEntry,
} from './social/run.ts';
import { makeTypefully, type DraftSummary, type Typefully } from './social/typefully.ts';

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

await test('noons start tomorrow, skip taken days and survive DST', () => {
  assert.deepEqual(nextNoons(new Date('2027-03-12T15:00:00Z'), new Set(['2027-03-14']), 2), [
    '2027-03-13T17:00:00.000Z',
    '2027-03-15T16:00:00.000Z',
  ]);
  // 03:00 UTC is still the evening before in Toronto, so "tomorrow" is the 13th there.
  assert.deepEqual(nextNoons(new Date('2027-03-13T03:00:00Z'), new Set(), 1), [
    '2027-03-13T17:00:00.000Z',
  ]);
  assert.equal(torontoDay(new Date('2027-01-01T04:59:00Z')), '2026-12-31');
});

/* ---------- Typefully client ---------- */

type Call = { method: string; url: string; init: RequestInit; body: any };
type Reply = { status?: number; json?: unknown; headers?: Record<string, string> };

/** A fake `fetch`: `route` answers each request; every request is recorded. */
function fakeFetch(route: (call: Call) => Reply) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const call: Call = {
      method: init.method ?? 'GET',
      url: String(input),
      init,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    };
    calls.push(call);
    const { status = 200, json = {}, headers } = route(call);
    return new Response(status === 204 ? null : JSON.stringify(json), { status, headers });
  }) as typeof fetch;
  return { fn, calls };
}

const ACCOUNT = {
  id: 101486,
  username: 'winkerVSbecks',
  platforms: {
    x: { username: 'winkerVSbecks' },
    bluesky: { username: 'varun.ca' },
    threads: { username: 'vvvrnv' },
    linkedin: { username: 'varunvachhar' },
  } as Record<string, { username: string } | null>,
};

await test('schedule targets only the three allowed platforms', async () => {
  const { fn, calls } = fakeFetch(() => ({ status: 201, json: { id: 7 } }));
  const id = await makeTypefully('k', fn).schedule(
    'm1',
    '2026.12.20-09.06.43.mp4',
    '2027-01-02T17:00:00.000Z',
  );
  assert.equal(id, 7);
  assert.equal(calls[0].url, 'https://api.typefully.com/v2/social-sets/101486/drafts');
  const { platforms, publish_at, draft_title } = calls[0].body;
  const enabled = Object.keys(platforms).filter((k) => platforms[k].enabled);
  assert.deepEqual(enabled.sort(), ['bluesky', 'threads', 'x']);
  for (const k of enabled) assert.deepEqual(platforms[k].posts, [{ text: '', media_ids: ['m1'] }]);
  for (const k of ['linkedin', 'mastodon', 'substack']) {
    assert.deepEqual(platforms[k], { enabled: false });
  }
  assert.equal(publish_at, '2027-01-02T17:00:00.000Z');
  assert.equal(draft_title, '2026.12.20-09.06.43.mp4');
});

await test('assertAccount accepts the right account and rejects any mismatch', async () => {
  const check = (account: unknown) =>
    makeTypefully('k', fakeFetch(() => ({ json: account })).fn).assertAccount();
  await check(ACCOUNT);
  const withPlatform = (k: string, v: { username: string } | null) => ({
    ...ACCOUNT,
    platforms: { ...ACCOUNT.platforms, [k]: v },
  });
  await assert.rejects(check({ ...ACCOUNT, id: 172703 }), /101486/);
  await assert.rejects(check({ ...ACCOUNT, username: 'chromaticcom' }), /winkerVSbecks/);
  await assert.rejects(check(withPlatform('x', { username: 'storybookjs' })), /x.*winkerVSbecks/);
  await assert.rejects(check(withPlatform('bluesky', { username: 'nope' })), /varun\.ca/);
  await assert.rejects(check(withPlatform('threads', { username: 'nope' })), /vvvrnv/);
  await assert.rejects(check(withPlatform('threads', null)), /vvvrnv/);
});

const tmp = mkdtempSync(join(tmpdir(), 'social-smoke-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));

await test('upload PUTs raw bytes without headers and waits for ready', async () => {
  const file = join(tmp, 'a.png');
  writeFileSync(file, 'bytes');
  let polls = 0;
  const { fn, calls } = fakeFetch((c) => {
    if (c.url.endsWith('/media/upload')) {
      return { json: { media_id: 'm1', upload_url: 'https://s3.test/put' } };
    }
    if (c.method === 'PUT') return { status: 204 };
    return { json: { file_name: 'a.png', status: ++polls < 3 ? 'processing' : 'ready' } };
  });
  assert.equal(await makeTypefully('k', fn, async () => {}).upload(file, 'a.png', 'Alt'), 'm1');
  assert.deepEqual(calls[0].body, { file_name: 'a.png', alt_text: 'Alt' });
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put?.url, 'https://s3.test/put');
  assert.equal(put?.init.headers, undefined);
  assert.equal(Buffer.from(put?.body).toString(), 'bytes');
  assert.equal(polls, 3);
});

await test('upload reports why Typefully refused a file', async () => {
  const file = join(tmp, 'a.png');
  const { fn } = fakeFetch((c) => {
    if (c.url.endsWith('/media/upload')) {
      return { json: { media_id: 'm1', upload_url: 'https://s3.test/put' } };
    }
    if (c.method === 'PUT') return {};
    return { json: { file_name: 'a.png', status: 'failed', error_reason: 'too long' } };
  });
  await assert.rejects(
    makeTypefully('k', fn, async () => {}).upload(file, 'a.png', ''),
    /too long/,
  );
});

await test('a 429 waits for the exhausted limit and retries', async () => {
  const waits: number[] = [];
  let n = 0;
  const { fn, calls } = fakeFetch(() =>
    n++ === 0
      ? {
          status: 429,
          headers: {
            'X-RateLimit-User-Remaining': '5',
            'X-RateLimit-User-Reset': '900',
            'X-RateLimit-SocialSet-Remaining': '0',
            'X-RateLimit-SocialSet-Reset': '30',
          },
        }
      : { json: { file_name: 'a.png', status: 'ready' } },
  );
  await makeTypefully('k', fn, async (ms) => void waits.push(ms)).mediaInfo('m1');
  assert.equal(calls.length, 2);
  assert.deepEqual(waits, [30_000]);
});

await test('a failed schedule is not retried, and its error never shows the key', async () => {
  const { fn, calls } = fakeFetch(() => ({ status: 500, json: { error: { message: 'boom' } } }));
  await assert.rejects(
    makeTypefully('sekrit', fn, async () => {}).schedule('m1', 't', '2027-01-02T17:00:00.000Z'),
    (err: Error) => /500.*boom/.test(err.message) && !err.message.includes('sekrit'),
  );
  assert.equal(calls.length, 1);
});

await test('listDrafts reads every page', async () => {
  const all = Array.from({ length: 53 }, (_, i) => ({
    id: i,
    draft_title: null,
    status: 'published',
    scheduled_date: null,
  }));
  const { fn, calls } = fakeFetch((c) => {
    const q = new URL(c.url).searchParams;
    const at = Number(q.get('offset'));
    return { json: { results: all.slice(at, at + Number(q.get('limit'))), count: all.length } };
  });
  const got = await makeTypefully('k', fn).listDrafts('published');
  assert.deepEqual(
    got.map((x) => x.id),
    all.map((x) => x.id),
  );
  assert.equal(calls.length, 2);
});

/** Published draft n holds media `m<n>` named `f<n>.png`; 'boom' makes that draft unreadable. */
function historyApi(published: number[], scheduled: number[] = [], broken = -1) {
  return fakeFetch((c) => {
    const url = new URL(c.url);
    const status = url.searchParams.get('status');
    if (status) {
      const ids = status === 'published' ? published : status === 'scheduled' ? scheduled : [];
      const results = ids.map((id) => ({ id, draft_title: null, status, scheduled_date: null }));
      return { json: { results, count: ids.length } };
    }
    const media = /\/media\/m(\d+)$/.exec(url.pathname);
    if (media) return { json: { file_name: `f${media[1]}.png`, status: 'ready' } };
    const id = Number(url.pathname.split('/').at(-1));
    if (id === broken) return { status: 500, json: { error: { message: 'boom' } } };
    const posts = [{ text: '', media_ids: [`m${id}`] }];
    return {
      json: { id, platforms: { x: { enabled: true, posts }, threads: { enabled: true, posts } } },
    };
  });
}

await test('history is incremental and re-reads what is still scheduled', async () => {
  const first = historyApi([1, 2], [9]);
  const h = await syncHistory(makeTypefully('k', first.fn), emptyHistory(), () => {});
  assert.deepEqual(h, { drafts: { 1: ['f1.png'], 2: ['f2.png'] }, pending: { 9: ['f9.png'] } });
  assert.deepEqual([...postedStems(h)].sort(), ['f1', 'f2', 'f9']);

  const second = historyApi([1, 2, 9]);
  const h2 = await syncHistory(makeTypefully('k', second.fn), h, () => {});
  assert.deepEqual(h2, { drafts: { ...h.drafts, 9: ['f9.png'] }, pending: {} });
  assert.equal(second.calls.filter((c) => !c.url.includes('status=')).length, 2);
});

await test('an interrupted history keeps what it already read', async () => {
  let saved: History = emptyHistory();
  const { fn } = historyApi([1, 2], [], 2);
  await assert.rejects(
    syncHistory(makeTypefully('k', fn), emptyHistory(), (h) => (saved = structuredClone(h))),
    /boom/,
  );
  assert.deepEqual(saved.drafts, { 1: ['f1.png'] });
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

const NOW = new Date('2027-01-10T15:00:00Z');
const noon = (day: number) => `2027-01-${day}T17:00:00.000Z`;

await test('one a day, skipping taken days, posted and already queued renders', () => {
  const queue: QueueEntry[] = [
    { name: b, state: 'scheduled', mediaId: 'm', draftId: 1 },
    { name: c, state: 'uploaded', mediaId: 'm' },
  ];
  assert.deepEqual(
    planQueue([a, b, c, d], new Set([stemOf(a)]), queue, new Set(['2027-01-12']), NOW),
    [
      { name: c, publishAt: noon(11) },
      { name: d, publishAt: noon(13) },
    ],
  );
});

/** An in-memory Typefully. `failAfterCreate` throws once after a draft was really created. */
function fakeTypefully(drafts: DraftSummary[] = [], failAfterCreate = false) {
  const uploads: string[] = [];
  let wrongAccount = false;
  const api: Typefully = {
    assertAccount: async () => {
      if (wrongAccount) throw new Error('Wrong Typefully account');
    },
    listDrafts: async (status) => drafts.filter((x) => x.status === status),
    draftMedia: async () => [],
    mediaInfo: async () => ({ fileName: '', status: 'ready', error: null }),
    upload: async (_path, fileName, alt) => {
      uploads.push(`${fileName}|${alt}`);
      return `m-${fileName}`;
    },
    schedule: async (_media, title, publishAt) => {
      const id = 100 + drafts.length;
      drafts.push({ id, title, status: 'scheduled', scheduledDate: publishAt });
      if (failAfterCreate) {
        failAfterCreate = false;
        throw new Error('socket hang up');
      }
      return id;
    },
  };
  return { api, drafts, uploads, useWrongAccount: () => (wrongAccount = true) };
}

function queueDeps(api: Typefully, over: Partial<QueueDeps> = {}) {
  const saved: { queue: QueueEntry[] } = { queue: [] };
  const logs: string[] = [];
  const deps: QueueDeps = {
    api,
    prepare: async (name) => ({ path: name, fileName: name }),
    exists: () => true,
    save: (q) => (saved.queue = structuredClone(q)),
    now: NOW,
    log: (line) => logs.push(line),
    ...over,
  };
  return { deps, saved, logs };
}

await test('sending uploads with alt text and schedules one a day', async () => {
  const taken = { id: 1, title: 'other', status: 'planned', scheduledDate: noon(11) };
  const fake = fakeTypefully([taken]);
  const { deps, saved } = queueDeps(fake.api);
  await sendQueue(deps, [a, d], new Set(), [], { [a]: 'Alt A' });
  assert.deepEqual(fake.uploads, [`${a}|Alt A`, `${d}|`]);
  assert.deepEqual(
    fake.drafts.slice(1).map((x) => [x.title, x.scheduledDate]),
    [
      [a, noon(12)],
      [d, noon(13)],
    ],
  );
  assert.deepEqual(
    saved.queue.map((q) => [q.name, q.state, q.draftId]),
    [
      [a, 'scheduled', 101],
      [d, 'scheduled', 102],
    ],
  );
});

await test('the wrong account stops everything before an upload', async () => {
  const fake = fakeTypefully();
  fake.useWrongAccount();
  const { deps } = queueDeps(fake.api);
  await assert.rejects(sendQueue(deps, [a], new Set(), [], {}), /Wrong Typefully account/);
  assert.deepEqual([fake.uploads.length, fake.drafts.length], [0, 0]);
});

await test('a crash after the draft was created does not post twice', async () => {
  const fake = fakeTypefully([], true);
  const { deps, saved } = queueDeps(fake.api);
  await assert.rejects(sendQueue(deps, [a, d], new Set(), [], {}), /socket hang up/);
  assert.deepEqual(
    saved.queue.map((q) => q.state),
    ['scheduling'],
  );
  await sendQueue(deps, [a, d], new Set(), saved.queue, {});
  assert.deepEqual(
    fake.drafts.map((x) => x.title),
    [a, d],
  );
  assert.deepEqual(
    saved.queue.map((q) => [q.state, q.draftId]),
    [
      ['scheduled', 100],
      ['scheduled', 101],
    ],
  );
});

await test('a crash before the draft was created reuses the upload', async () => {
  const fake = fakeTypefully();
  const { deps, saved } = queueDeps(fake.api);
  const stored: QueueEntry[] = [
    { name: a, state: 'scheduling', mediaId: 'm-old', publishAt: '2027-01-02T17:00:00.000Z' },
  ];
  await sendQueue(deps, [a], new Set(), stored, {});
  assert.equal(fake.uploads.length, 0);
  assert.equal(fake.drafts[0].scheduledDate, noon(11));
  assert.equal(saved.queue[0].state, 'scheduled');
});

await test('a missing or unusable file is named and skipped without losing a day', async () => {
  const fake = fakeTypefully();
  const { deps, logs } = queueDeps(fake.api, {
    exists: (name) => name !== a,
    prepare: async (name) => {
      if (name === b) throw new Error('longer than 180 s');
      return { path: name, fileName: name };
    },
  });
  await sendQueue(deps, [a, b, d], new Set(), [], {});
  assert.deepEqual(
    fake.drafts.map((x) => [x.title, x.scheduledDate]),
    [[d, noon(11)]],
  );
  assert.ok(logs.some((l) => l.includes(a) && l.includes('missing')));
  assert.ok(logs.some((l) => l.includes(b) && l.includes('180 s')));
});

await test('a limit of 1 schedules exactly one', async () => {
  const fake = fakeTypefully();
  await sendQueue(queueDeps(fake.api).deps, [a, b, d], new Set(), [], {}, 1);
  assert.deepEqual(
    fake.drafts.map((x) => x.title),
    [a],
  );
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
