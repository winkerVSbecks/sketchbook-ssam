/**
 * Node smoke test for the queue and history on `/posts` (`archive-app/src/posts/`). Fixture data
 * in a temporary folder only. Run: `npx tsx scripts/companion-posts-smoke.ts`.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Post } from '../archive-app/src/data/work.ts';
import { calendarWeeks, longDay, shortDay } from '../archive-app/src/posts/log.ts';
import { createPostLog } from '../archive-app/src/posts/server.ts';

const post = (name: string, publishAt: string): Post => ({
  name,
  onDisk: true,
  series: null,
  state: 'scheduled',
  publishAt,
  draftId: 1,
});

// ---------- calendar ----------

{
  // Monday, with the last post on the Thursday of the week after.
  const weeks = calendarWeeks(
    [
      post('gone.png', '2026-12-22T17:00:00.000Z'),
      post('late.png', '2026-12-31T04:30:00.000Z'),
      post('last.png', '2027-01-07T17:00:00.000Z'),
    ],
    '2026-12-28',
  );
  assert.equal(weeks.length, 2);
  assert.ok(weeks.every((week) => week.length === 7));
  const days = weeks.flat();
  assert.equal(days[0]?.day, '2026-12-27', 'weeks start on Sunday');
  assert.equal(days.at(-1)?.day, '2027-01-09');
  assert.deepEqual(
    days.filter((d) => d.posts.length).map((d) => [d.day, d.posts[0]?.name]),
    [
      ['2026-12-30', 'late.png'],
      ['2027-01-07', 'last.png'],
    ],
    'days are Toronto days, and weeks gone by are left out',
  );
  assert.equal(calendarWeeks([], '2026-12-27').length, 1, 'an empty queue still shows this week');
  const spring = calendarWeeks([post('x.png', '2027-03-20T16:00:00.000Z')], '2027-03-10').flat();
  assert.equal(new Set(spring.map((d) => d.day)).size, 14, 'a clock change repeats no day');
  assert.equal(shortDay('2027-01-07'), '7 Jan');
  assert.match(longDay('2027-01-07'), /Thursday,? 7 January 2027/);
}

// ---------- the log, from files ----------

const dir = mkdtempSync(join(tmpdir(), 'post-log-'));
try {
  const review = join(dir, '.review');
  mkdirSync(review);
  const save = (file: string, data: unknown) =>
    writeFileSync(join(review, file), typeof data === 'string' ? data : JSON.stringify(data));
  const names = ['a', 'b', 'c', 'd'].map((x, i) => `2026.01.0${i + 1}-10.00.00-${x}.png`);
  const [sent = '', soon = '', approved = '', later = ''] = names;
  for (const name of names) writeFileSync(join(dir, name), '');
  const now = new Date('2026-12-28T12:00:00.000Z');
  const read = createPostLog(dir);

  const empty = await read(now);
  assert.deepEqual([empty.scheduled, empty.approved, empty.sent], [[], [], []]);
  assert.equal(empty.sources.queue, 'missing');

  save('social-queue.json', [
    { name: later, draftId: 12, publishAt: '2026-12-30T17:00:00.000Z' },
    { name: soon, draftId: 11, publishAt: '2026-12-29T17:00:00.000Z' },
    { name: sent, draftId: 10, publishAt: '2026-12-27T17:00:00.000Z' },
  ]);
  save('social-history.json', { 3: ['old.png'], 7: ['newer.png'], 10: [sent] });
  save('post-marks.json', {
    marks: { [approved]: { verdict: 'post', note: '', at: '' } },
    rejected: [],
  });
  save('sketches.json', {
    version: 1,
    files: { [soon]: { series: 'sketches/grid', sketch: 'sketches/grid/x', method: 'jev' } },
  });
  save('post-alts.json', { [soon]: 'A grid.' });

  const log = await read(now);
  assert.deepEqual(
    log.scheduled.map((p) => p.name),
    [soon, later],
    'soonest first',
  );
  assert.equal(log.scheduled[0]?.series, 'sketches/grid');
  assert.deepEqual(
    log.approved.map((p) => p.name),
    [approved],
  );
  assert.deepEqual(
    log.sent.map((p) => p.name),
    [sent, 'newer.png', 'old.png'],
    'dated first, then the newest post id; a queued post is listed once',
  );
  assert.equal(log.sent[1]?.onDisk, false);
  assert.deepEqual(log.alts, { [soon]: 'A grid.' });

  save('social-queue.json', '[{');
  const damaged = await read(now);
  assert.equal(damaged.sources.queue, 'malformed');
  assert.equal(damaged.sent.length, 3, 'a damaged queue leaves the history readable');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('companion posts: ok');
