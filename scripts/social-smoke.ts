/**
 * Node smoke test for the social post queue (picking rules, Typefully client, marks, queue).
 * Never touches the network. Run: `npx tsx scripts/social-smoke.ts`.
 */
import assert from 'node:assert/strict';
import type { AttributionFile, FileAttribution } from '../archive-app/src/review/attribution.ts';
import {
  eligible,
  groupOf,
  nextNoons,
  sessionsOf,
  stemOf,
  torontoDay,
  type PostMarks,
} from '../archive-app/src/review/posts.ts';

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

console.log(`${passed} tests passed`);
