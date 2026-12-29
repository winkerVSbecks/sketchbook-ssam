/**
 * Node smoke test for the companion's app-wide keys (`archive-app/src/app/keys.ts`).
 * Run: `npx tsx scripts/companion-keys-smoke.ts`
 */
import assert from 'node:assert/strict';

import { keyAction, type KeyContext, type KeyPress } from '../archive-app/src/app/keys';

const context: KeyContext = {
  typing: false,
  overlay: false,
  afterG: false,
  placeSearch: false,
  jumps: new Map([['w', '/works']]),
};
const press = (key: string, held: Partial<KeyPress> = {}): KeyPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  repeat: false,
  ...held,
});

assert.deepEqual(keyAction(press('/'), context), { kind: 'search' });
assert.deepEqual(keyAction(press('?'), context), { kind: 'keys' });
assert.deepEqual(keyAction(press('g'), context), { kind: 'prefix' });
assert.deepEqual(keyAction(press('k', { metaKey: true }), context), { kind: 'search' });

// A letter jumps only after `g`, and only when a place has it.
const afterG = { ...context, afterG: true };
assert.equal(keyAction(press('w'), context), null);
assert.deepEqual(keyAction(press('w'), afterG), { kind: 'jump', href: '/works' });
assert.equal(keyAction(press('s'), afterG), null);

// A place with its own search keeps `/`; ⌘K still opens the app's.
const works = { ...context, placeSearch: true };
assert.equal(keyAction(press('/'), works), null);
assert.deepEqual(keyAction(press('k', { ctrlKey: true }), works), { kind: 'search' });

// Nothing fires in a field, under a dialog, or from a held key.
const all = [press('/'), press('?'), press('g'), press('w'), press('k', { metaKey: true })];
for (const p of all) {
  assert.equal(keyAction(p, { ...afterG, typing: true }), null, `${p.key} while typing`);
  assert.equal(keyAction(p, { ...afterG, overlay: true }), null, `${p.key} under a dialog`);
  assert.equal(keyAction({ ...p, repeat: true }, afterG), null, `${p.key} held down`);
}
// The browser's own shortcuts stay the browser's.
assert.equal(keyAction(press('w', { metaKey: true }), afterG), null);

console.log('companion keys: ok');
