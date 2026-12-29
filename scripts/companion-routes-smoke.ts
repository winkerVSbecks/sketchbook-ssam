/**
 * Node smoke test for `archive-app/src/app/router.ts`: every place has its
 * address, and addresses from the separate Light Table and Atlas still land.
 * Run: `npx tsx scripts/companion-routes-smoke.ts`
 */
import assert from 'node:assert/strict';

import {
  hrefOf,
  inAppHref,
  matchRoute,
  redirectFor,
  seriesHref,
} from '../archive-app/src/app/router';

assert.deepEqual(matchRoute('/'), { key: 'desk' });
assert.deepEqual(matchRoute('/renders'), { key: 'renders' });
assert.deepEqual(matchRoute('/renders/'), { key: 'renders' });
assert.deepEqual(matchRoute('/renders/pilot'), { key: 'pilot' });
assert.deepEqual(matchRoute('/works'), { key: 'works' });
assert.deepEqual(matchRoute('/posts'), { key: 'posts' });
assert.deepEqual(matchRoute('/styleguide'), { key: 'styleguide' });
assert.deepEqual(matchRoute('/series/nalee'), { key: 'series', id: 'nalee' });
assert.deepEqual(matchRoute('/series/sketches/nalee'), { key: 'series', id: 'sketches/nalee' });
assert.deepEqual(matchRoute('/series/a%20b'), { key: 'series', id: 'a b' });
assert.equal(matchRoute('/series/%E0%A4%A'), null, 'an address that cannot be decoded');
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

assert.equal(hrefOf('renders'), '/renders');
assert.equal(hrefOf('series'), null);
assert.deepEqual(matchRoute(seriesHref('a b/c#d')), { key: 'series', id: 'a b/c#d' });

/** Which links the app follows itself, seen from Works. */
const follow = (href: string, from = 'http://localhost/works#sel=a') =>
  inAppHref(new URL(href, from), new URL(from));

assert.equal(follow('/series/nalee'), '/series/nalee');
assert.equal(follow('/renders#a.png'), '/renders#a.png');
assert.equal(follow('/works'), '/works');
assert.equal(follow('/pilot'), '/renders/pilot');
// The browser's: a jump within the page, a file, another site, another scheme.
assert.equal(follow('#q=dots'), null);
assert.equal(follow('/output/a.png'), null);
assert.equal(follow('https://github.com/works'), null);
assert.equal(follow('vscode://file/works'), null);

console.log('companion routes: ok');
