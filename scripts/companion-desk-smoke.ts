/**
 * Node smoke test for the Desk (`archive-app/src/desk/`): what counts as a visit, and what each
 * section says when it is fresh, stale or unreadable. Fixture data only.
 * Run: `npx tsx scripts/companion-desk-smoke.ts`.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Status } from '../archive-app/src/data/status.ts';
import {
  activity,
  archiveItem,
  atlasItem,
  labelsItem,
  queueItem,
  rendersSince,
  renderStamp,
  sinceLabel,
} from '../archive-app/src/desk/desk.ts';
import { peekVisit, recordVisit } from '../archive-app/src/desk/server/plugin.ts';
import { NO_VISIT, parseVisit, visitAt } from '../archive-app/src/desk/visit.ts';

// ---------- visits ----------

const at = (time: string) => new Date(`2026-12-28T${time}:00.000Z`);
const iso = (time: string) => at(time).toISOString();

const first = visitAt(NO_VISIT, at('09:00'));
assert.deepEqual(first, { since: null, seenAt: iso('09:00') });
const second = visitAt(first, at('12:00'));
assert.equal(second.since, iso('09:00'), 'a new visit counts from the last one');
const again = visitAt(second, at('12:30'));
assert.deepEqual(again, { since: iso('09:00'), seenAt: iso('12:30') }, 'same sitting, same count');
assert.equal(visitAt(again, at('13:00')).since, iso('09:00'), 'the sitting rolls on');
assert.equal(visitAt(again, at('13:30')).since, iso('12:30'), 'an hour away ends it');

for (const text of [null, '', 'nope', 'null', '[]', '{"seenAt":"soon"}']) {
  assert.deepEqual(parseVisit(text), NO_VISIT, String(text));
}
assert.deepEqual(parseVisit(JSON.stringify(again)), again);

const dir = mkdtempSync(join(tmpdir(), 'desk-'));
try {
  const path = join(dir, 'review/desk-visit.json');
  assert.equal((await peekVisit(path, at('09:00'))).since, null);
  assert.deepEqual(readdirSync(dir), [], 'looking records nothing');
  await Promise.all([recordVisit(path, at('09:00')), recordVisit(path, at('09:01'))]);
  assert.equal((await peekVisit(path, at('12:00'))).since, iso('09:01'));
  assert.equal((await recordVisit(path, at('12:00'))).since, iso('09:01'));
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), {
    since: iso('09:01'),
    seenAt: iso('12:00'),
  });
  writeFileSync(path, '{');
  assert.equal((await recordVisit(path, at('15:00'))).since, null, 'damage reads as a first visit');
} finally {
  rmSync(dir, { recursive: true });
}

// ---------- sections ----------

const fresh = {
  now: '2026-12-28T17:00:00.000Z',
  sources: { archive: 'ok', atlas: 'ok' },
  labels: { labelled: 9, unlabelled: 5, due: 0, waiting: 2, undecided: 3, updatedAt: null },
  archive: { total: 9, generatedAt: null, stale: [] },
  atlas: {
    generatedAt: '2026-12-19T17:00:00.000Z',
    ageDays: 9,
    missing: [],
    departed: [],
    insights: { writtenAt: '2026-12-19T17:00:00.000Z', startedSince: 0 },
  },
  queue: {
    daysLeft: 10,
    lastAt: '2027-01-07T17:00:00.000Z',
    upcoming: [],
    approved: 0,
  },
} as unknown as Status;

const ITEMS = [archiveItem, atlasItem, labelsItem, queueItem];
for (const item of ITEMS) {
  const { says, stale, commands } = item(fresh);
  assert.equal(stale, false, says);
  assert.deepEqual(commands, [], says);
}

const damaged = { ...fresh, labels: null, archive: null, atlas: null, queue: null } as Status;
for (const item of ITEMS) {
  assert.match(item(damaged).says, /could not be read/);
  assert.deepEqual(item(damaged).commands, []);
}

const texts = (status: Status, item: (s: Status) => { commands: { text: string }[] }) =>
  item(status).commands.map((c) => c.text);

const behind: Status = {
  ...fresh,
  labels: { ...fresh.labels!, due: 4679, unlabelled: 6185 },
  archive: {
    ...fresh.archive!,
    stale: [{ id: 'sketches/a', path: 'src/sketches/a.ts', reason: 'new' }],
  },
  atlas: { ...fresh.atlas!, missing: ['sketches/a'], departed: ['sketches/b', 'sketches/c'] },
  queue: { ...fresh.queue!, daysLeft: 6 },
};
assert.equal(archiveItem(behind).says, '1 sketch not archived as it stands.');
assert.ok(texts(behind, archiveItem).includes('npm run archive'));
assert.equal(
  atlasItem(behind).says,
  '1 archived sketch not in it; 2 sketches in it no longer archived.',
);
assert.match(labelsItem(behind).says, /^4,679 renders/, 'counts what is due, not all unlabelled');
assert.deepEqual(texts(behind, labelsItem), ['npm run tag:output']);
assert.deepEqual(texts(behind, queueItem), ['claude "/pick-posts"']);

const approved: Status = { ...fresh, queue: { ...fresh.queue!, approved: 3 } };
assert.deepEqual(texts(approved, queueItem), ['claude "/queue-posts"']);
const empty: Status = {
  ...fresh,
  queue: { daysLeft: 0, lastAt: null, upcoming: [], approved: 0 },
};
assert.equal(queueItem(empty).says, 'Nothing is queued.');
assert.equal(queueItem(empty).stale, true);
const badMarks: Status = { ...fresh, queue: { ...fresh.queue!, approved: null } };
assert.match(queueItem(badMarks).says, /days? of posts left.* post-marks\.json could not be read/);
assert.deepEqual(queueItem(badMarks).commands, []);

// ---------- renders ----------

// Filenames carry local time, so the times here are local too.
const names = [
  '2026.12.01-10.00.00.png',
  '2026.12.28-10.00.00.png',
  'wrapped-2026.12.27-10.00.00-fc2ca76.mp4',
  '2025.12.31-23.59.59.png',
  '2026.01.01-00.00.00.png',
  'stray.png',
];
const since = new Date(2026, 11, 1, 10, 0, 0).toISOString();
assert.deepEqual(rendersSince(names, since), [names[1], names[2]]);

assert.equal(renderStamp(names[2]!), '27 Dec 10:00');
assert.equal(renderStamp('stray.png'), 'stray.png');

const months = activity(names, [names[1]!, names[3]!], new Date(2026, 11, 28));
assert.equal(months.length, 12);
assert.deepEqual(
  months.map((m) => m.key).filter((_, i) => i === 0 || i === 11),
  ['2026.12', '2026.01'],
);
assert.deepEqual([months[0]!.renders, months[0]!.kept], [3, 1]);
assert.deepEqual([months[11]!.renders, months[11]!.kept], [1, 0]);

const noon = new Date(2026, 11, 28, 12).toISOString();
assert.equal(sinceLabel(new Date(2026, 11, 28, 9, 5).toISOString(), noon), '09:05');
assert.equal(sinceLabel(new Date(2026, 11, 27, 22).toISOString(), noon), '27 Dec');
assert.equal(sinceLabel(new Date(2025, 11, 27).toISOString(), noon), '27 Dec 2025');

console.log('companion desk smoke: ok');
