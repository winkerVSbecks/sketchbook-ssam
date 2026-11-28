/**
 * Node smoke test for `src/pixel-engine` — canvas-less targets, pure buffer checks.
 * Run: `npx tsx scripts/pixel-engine-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';

import {
  applyShadows,
  bakeGround,
  box,
  capsule,
  castShadow,
  clear,
  createTarget,
  FAR,
  hash,
  noise,
  plot,
  project,
  rampOf,
  rgb,
  shadeEdges,
  sphere,
  unproject,
  type Color,
  type PixelTarget,
} from '../src/pixel-engine';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const RED: Color = [220, 60, 50];
const BLUE: Color = [50, 80, 220];
const BG = rgb(16, 16, 25);

const drawnCount = (t: PixelTarget) => t.zb.reduce((n, d) => n + (d > FAR ? 1 : 0), 0);
const pixelAt = (t: PixelTarget, x: number, y: number, z: number) => {
  const p = project(t, x, y, z);
  return Math.floor(p.sy) * t.width + Math.floor(p.sx);
};

console.log('target');

test('a canvas-less target of the default size has sized, cleared buffers', () => {
  const t = createTarget();
  assert.equal(t.width, 360);
  assert.equal(t.height, 280);
  assert.equal(t.pix.length, 360 * 280);
  assert.equal(t.canvas, null);
  assert.ok(t.zb.every((d) => d === FAR));
});

test('a non-default size and scale works end to end', () => {
  const t = createTarget({ width: 96, height: 64, scale: 4 });
  assert.equal(t.pix.length, 96 * 64);
  assert.equal(t.originX, 48);
  clear(t, BG);
  sphere(t, 0, 0, 0, 2, RED);
  const n = drawnCount(t);
  // a 2-unit sphere at 4px/unit is an 8px-radius disc
  assert.ok(n > Math.PI * 7 * 7 && n < Math.PI * 9 * 9, `disc covers ${n} px`);
  assert.notEqual(t.pix[pixelAt(t, 0, 0, 0)], BG);
});

test('project and unproject round-trip on the ground plane', () => {
  const t = createTarget({ width: 200, height: 150, scale: 7 });
  for (const [x, y] of [
    [0, 0],
    [3.5, -2],
    [-4, 6.25],
  ]) {
    const p = project(t, x, y, 0);
    const g = unproject(t, p.sx, p.sy);
    assert.ok(Math.abs(g.x - x) < 1e-9 && Math.abs(g.y - y) < 1e-9);
  }
});

test('depth grows toward the viewer: nearer in x+y, higher in z', () => {
  const t = createTarget();
  assert.ok(project(t, 1, 1, 0).d > project(t, 0, 0, 0).d);
  assert.ok(project(t, 0, 0, 1).d > project(t, 0, 0, 0).d);
});

console.log('colour');

test('ramps have five steps, dark to light, and are cached per colour', () => {
  const ramp = rampOf(RED);
  assert.equal(ramp.length, 5);
  const lum = (p: number) => (p & 255) + ((p >> 8) & 255) + ((p >> 16) & 255);
  for (let k = 1; k < 5; k++) assert.ok(lum(ramp[k]) > lum(ramp[k - 1]));
  assert.equal(rampOf(RED), ramp);
});

test('rgb packs opaque ABGR and clamps channels', () => {
  assert.equal(rgb(1, 2, 3), 0xff030201);
  assert.equal(rgb(300, 0, 0), 0xff0000ff);
});

test('hash and noise are deterministic and in [0, 1)', () => {
  assert.equal(hash(3, 4), hash(3, 4));
  for (let k = 0; k < 50; k++) {
    const v = noise(k * 0.37, k * 0.11);
    assert.ok(v >= 0 && v < 1);
  }
});

console.log('primitives');

test('a sphere writes pixels and depth', () => {
  const t = createTarget();
  clear(t, BG);
  sphere(t, 0, 0, 1, 1, RED);
  const i = pixelAt(t, 0, 0, 1);
  assert.ok(t.zb[i] > project(t, 0, 0, 1).d, 'centre depth is the front of the sphere');
  assert.ok(rampOf(RED).includes(t.pix[i]));
  assert.ok(drawnCount(t) > 250);
});

test('a nearer sphere overwrites a farther one, and not the reverse', () => {
  const far: [number, number, number] = [0, 0, 1];
  const near: [number, number, number] = [1.5, 1.5, 1];

  const t = createTarget();
  sphere(t, ...far, 1, RED);
  sphere(t, ...near, 1, BLUE);
  const nearCentre = pixelAt(t, ...near);
  assert.ok(rampOf(BLUE).includes(t.pix[nearCentre]));

  const u = createTarget();
  sphere(u, ...near, 1, BLUE);
  const before = u.pix.slice();
  const depth = u.zb.slice();
  sphere(u, ...far, 1, RED);
  assert.ok(rampOf(BLUE).includes(u.pix[nearCentre]), 'far sphere did not paint over the near one');
  assert.equal(u.zb[nearCentre], depth[nearCentre]);
  // where the far sphere is drawn the near one was absent or behind
  for (let i = 0; i < u.pix.length; i++) {
    if (u.pix[i] !== before[i]) assert.ok(u.zb[i] > depth[i]);
  }
});

test('a capsule covers the pixels between its endpoints', () => {
  const t = createTarget();
  const a = [-4, 0, 1] as const;
  const b = [4, 0, 1] as const;
  capsule(t, a, b, 0.3, 0.3, RED);
  for (let k = 0; k <= 20; k++) {
    const s = k / 20;
    const i = pixelAt(t, -4 + 8 * s, 0, 1);
    assert.ok(t.zb[i] > FAR, `gap at t=${s}`);
  }
});

test('a capsule colour function is called per stamp with its height', () => {
  const t = createTarget();
  const seen: number[] = [];
  capsule(t, [0, 0, 0], [0, 0, 3], 0.4, 0.4, (z) => (seen.push(z), z > 1.5 ? BLUE : RED));
  assert.equal(seen[0], 0);
  assert.equal(seen[seen.length - 1], 3);
  assert.ok(rampOf(BLUE).includes(t.pix[pixelAt(t, 0, 0, 3)]));
});

test('capture records sphere pixels without drawing', () => {
  const t = createTarget();
  t.capture = [];
  sphere(t, 0, 0, 0, 1, RED);
  assert.ok(t.capture.length > 0 && t.capture.length % 4 === 0);
  assert.equal(drawnCount(t), 0);
  t.capture = null;
});

test('box and plot write depth-tested pixels', () => {
  const t = createTarget({ width: 120, height: 120, scale: 6 });
  box(t, -2, -2, 0, 2, 2, 1, RED, 3);
  const n = drawnCount(t);
  assert.ok(n > 200);
  const top = pixelAt(t, 0, 0, 1);
  assert.ok(t.zb[top] > FAR);
  plot(t, 0, 0, 1 - 0.5, rgb(255, 255, 255));
  assert.notEqual(t.pix[top], rgb(255, 255, 255), 'plot behind the top face is hidden');
  plot(t, 0, 0, 5, rgb(255, 255, 255));
  assert.equal(t.pix[pixelAt(t, 0, 0, 5)], rgb(255, 255, 255));
});

console.log('shadows and edges');

test('castShadow + applyShadows darken visible ground only', () => {
  const t = createTarget({ width: 120, height: 100, scale: 6 });
  clear(t, BG);
  box(t, -6, -6, -0.2, 6, 6, 0, [140, 160, 90]);
  bakeGround(t);
  const groundBefore = t.pix.slice();
  const ballCentre = pixelAt(t, 0, 0, 2);
  sphere(t, 0, 0, 2, 0.8, RED);
  const ballBefore = t.pix[ballCentre];
  castShadow(t, 0, 0, 2, 0.8);
  applyShadows(t);
  assert.equal(t.pix[ballCentre], ballBefore, 'the ball is not shadowed');
  let darkened = 0;
  for (let i = 0; i < t.pix.length; i++)
    if (t.ground[i] && t.pix[i] !== groundBefore[i]) darkened++;
  assert.ok(darkened > 20, `${darkened} ground pixels shadowed`);
  assert.ok(
    t.shadowMask.every((s) => s === 0),
    'queue consumed',
  );
});

test('shadeEdges darkens a silhouette against the background', () => {
  const t = createTarget({ width: 80, height: 80, scale: 5 });
  clear(t, BG);
  sphere(t, 0, 0, 0, 3, RED);
  const before = t.pix.slice();
  shadeEdges(t);
  let changed = 0;
  for (let i = 0; i < t.pix.length; i++) if (t.pix[i] !== before[i]) changed++;
  assert.ok(changed > 20);
  assert.equal(t.pix[0], BG, 'background untouched');
});

console.log(`\n${passed} tests passed`);
