/**
 * Node smoke test for `archive-app/src/app/router.ts`: every place has its
 * address, and addresses from the separate Light Table and Atlas still land.
 * Run: `npx tsx scripts/companion-routes-smoke.ts`
 */
import assert from 'node:assert/strict';

import { matchRoute, redirectFor } from '../archive-app/src/app/router';

assert.deepEqual(matchRoute('/'), { key: 'desk' });
assert.deepEqual(matchRoute('/renders'), { key: 'renders' });
assert.deepEqual(matchRoute('/renders/'), { key: 'renders' });
assert.deepEqual(matchRoute('/renders/pilot'), { key: 'pilot' });
assert.deepEqual(matchRoute('/works'), { key: 'works' });
assert.deepEqual(matchRoute('/posts'), { key: 'posts' });
assert.deepEqual(matchRoute('/series/nalee'), { key: 'series', id: 'nalee' });
assert.deepEqual(matchRoute('/series/sketches/nalee'), { key: 'series', id: 'sketches/nalee' });
assert.deepEqual(matchRoute('/series/a%20b'), { key: 'series', id: 'a b' });
assert.deepEqual(matchRoute('/series/%E0%A4%A'), { key: 'series', id: '%E0%A4%A' });
for (const path of ['/series', '/nope', '/constructor', '/renders/nope']) {
  assert.equal(matchRoute(path), null, path);
}

/** Split an address the way `window.location` does. */
const redirect = (address: string) => redirectFor(new URL(address, 'http://localhost'));

assert.equal(redirect('/pilot'), '/renders/pilot');
assert.equal(redirect('/?pilot=0.6'), '/renders?pilot=0.6');
assert.equal(redirect('/?pilot=0.6#a.png'), '/renders?pilot=0.6#a.png');
assert.equal(redirect('/#2026.12.01-10.00.00.png'), '/renders#2026.12.01-10.00.00.png');
assert.equal(
  redirect('/#pick=cluster%3Agrids&group=month'),
  '/works#pick=cluster%3Agrids&group=month',
);
assert.equal(redirect('/#sel=sketches%2Fnalee%2Fone'), '/works#sel=sketches%2Fnalee%2Fone');
for (const current of [
  '/',
  '/#',
  '/renders#a.png',
  '/renders?pilot=0.6',
  '/works#q=dots',
  '/posts',
]) {
  assert.equal(redirect(current), null, current);
}

console.log('companion routes: ok');
