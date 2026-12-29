/**
 * Node smoke test for selecting and starring on the contact sheet
 * (`archive-app/src/review/selection.ts`).
 * Run: `npx tsx scripts/companion-selection-smoke.ts`
 */
import assert from 'node:assert/strict';

import {
  boxBetween,
  edgeScroll,
  extendRun,
  shouldStar,
  starred,
  touchedCells,
  withNames,
  withToggled,
  type Box,
} from '../archive-app/src/review/selection';

let passed = 0;
const test = (name: string, body: () => void) => {
  body();
  passed++;
  console.log(`  ok ${name}`);
};
const list = (names: Iterable<string>) => [...names].sort().join('');

// Four columns of 100px cells with 10px between them, three rows.
const cells: Box[] = Array.from({ length: 12 }, (_, i) => {
  const left = (i % 4) * 110;
  const top = Math.floor(i / 4) * 110;
  return { left, top, right: left + 100, bottom: top + 100 };
});
const touched = (ax: number, ay: number, bx: number, by: number) =>
  touchedCells(cells, boxBetween({ x: ax, y: ay }, { x: bx, y: by }));

test('a rectangle takes every cell it touches, whichever way it is dragged', () => {
  const four = [0, 1, 4, 5];
  assert.deepEqual(touched(50, 50, 150, 150), four);
  assert.deepEqual(touched(150, 150, 50, 50), four);
  assert.deepEqual(touched(150, 50, 50, 150), four);
  assert.equal(touched(0, 0, 430, 320).length, 12);
});

test('it takes a cell by its edge, and nothing from the gap between two', () => {
  assert.deepEqual(touched(100, 0, 105, 10), [0]);
  assert.deepEqual(touched(102, 0, 108, 320), []);
  assert.deepEqual(touched(20, 20, 30, 30), [0], 'a rectangle inside one cell');
  assert.deepEqual(touched(500, 500, 600, 600), []);
  assert.deepEqual(touchedCells([], boxBetween({ x: 0, y: 0 }, { x: 9, y: 9 })), []);
});

test('the sheet scrolls only near its ends, faster further in, up to a limit', () => {
  assert.equal(edgeScroll(300, 600, 48, 20), 0);
  assert.equal(edgeScroll(48, 600, 48, 20), 0);
  assert.equal(edgeScroll(24, 600, 48, 20), -10);
  assert.equal(edgeScroll(576, 600, 48, 20), 10);
  assert.equal(edgeScroll(-500, 600, 48, 20), -20);
  assert.equal(edgeScroll(5000, 600, 48, 20), 20);
});

test('adding keeps what was selected, and toggling changes one', () => {
  const before = new Set('ab');
  assert.equal(list(withNames(before, 'bcd')), 'abcd');
  assert.equal(list(withToggled(before, 'c')), 'abc');
  assert.equal(list(withToggled(before, 'a')), 'b');
  assert.equal(list(before), 'ab', 'the set it was given is unchanged');
});

test('extending takes the run from the current render, and going back gives it up', () => {
  const order = [...'abcdefgh'];
  const a = extendRun(order, null, new Set('h'), 'b', 'c');
  assert.equal(list(a.result), 'bch');
  const b = extendRun(order, a, a.result, 'c', 'f');
  assert.equal(list(b.result), 'bcdefh');
  const c = extendRun(order, b, b.result, 'f', 'c');
  assert.equal(list(c.result), 'bch');
  const d = extendRun(order, c, c.result, 'c', 'a');
  assert.equal(list(d.result), 'abh', 'past where it began, it turns round');
});

test('a run starts afresh once the current render or the selection changed elsewhere', () => {
  const order = [...'abcdefgh'];
  const first = extendRun(order, null, new Set(), 'a', 'b');
  assert.equal(list(extendRun(order, first, first.result, 'f', 'g').result), 'abfg');
  assert.equal(list(extendRun(order, first, new Set(), 'b', 'c').result), 'bc');
});

test('any unstarred render stars them all; only all starred unstars them all', () => {
  assert.equal(shouldStar('abc', new Set()), true);
  assert.equal(shouldStar('abc', new Set('ab')), true);
  assert.equal(shouldStar('abc', new Set('abcd')), false);
});

test('waiting stars show in order, and a failed one takes back only its own', () => {
  const saved = new Set('xa');
  const star = { names: [...'abc'], kept: true };
  const unstar = { names: [...'bc'], kept: false };
  assert.equal(list(starred(saved, [star])), 'abcx');
  assert.equal(list(starred(saved, [star, unstar])), 'ax');
  assert.equal(list(starred(saved, [unstar])), 'ax', 'the star failed: a was starred before it');
  assert.equal(list(starred(saved, [])), 'ax', 'both failed');
  assert.equal(list(saved), 'ax');
});

console.log(`${passed} tests passed`);
