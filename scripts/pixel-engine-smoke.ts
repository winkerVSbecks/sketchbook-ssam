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
  cylinder,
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
  type Vec3,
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

console.log('cylinder');

const AXES: [string, Vec3, Vec3][] = [
  ['x', [-3, 0, 0.5], [3, 0, 0.5]],
  ['y', [0.5, -3, 0], [0.5, 3, 0]],
  ['z', [0, 0, -3], [0, 0, 3]],
  ['diagonal', [-2, 1.5, -2.5], [2, -1.5, 2.5]],
];

/** Screen distance from pixel (ix, iy) to the projected segment a–b. */
function axisDistance(t: PixelTarget, a: Vec3, b: Vec3, ix: number, iy: number) {
  const pa = project(t, ...a);
  const pb = project(t, ...b);
  const ex = pb.sx - pa.sx;
  const ey = pb.sy - pa.sy;
  const qx = ix + 0.5 - pa.sx;
  const qy = iy + 0.5 - pa.sy;
  const l2 = ex * ex + ey * ey;
  const s = l2 > 0 ? Math.max(0, Math.min(1, (qx * ex + qy * ey) / l2)) : 0;
  return { dist: Math.hypot(qx - s * ex, qy - s * ey), s };
}

test('a cylinder writes pixels and depth', () => {
  const t = createTarget();
  clear(t, BG);
  cylinder(t, [-2, 0, 1], [2, 0, 1], 0.5, RED);
  const i = pixelAt(t, 0, 0, 1);
  assert.ok(t.zb[i] > project(t, 0, 0, 1).d, 'axis depth is behind the front surface');
  assert.ok(rampOf(RED).includes(t.pix[i]));
  assert.ok(drawnCount(t) > 300);
});

test('a cylinder and a sphere depth-sort in both draw orders', () => {
  const tube: [Vec3, Vec3] = [
    [-3, 0, 1],
    [3, 0, 1],
  ];
  const near: Vec3 = [0, 1.5, 1];
  // straight behind the tube's middle along the view direction (cos30/√2, cos30/√2, sin30)
  const f = Math.sqrt(3) / 2 / Math.SQRT2;
  const behind: Vec3 = [-1.5 * f, -1.5 * f, 1 - 0.75];
  for (const sphereFirst of [true, false]) {
    const t = createTarget();
    const drawTube = () => cylinder(t, ...tube, 0.5, RED);
    const drawBalls = () => {
      sphere(t, ...near, 0.8, BLUE);
      sphere(t, ...behind, 0.8, BLUE);
    };
    if (sphereFirst) {
      drawBalls();
      drawTube();
    } else {
      drawTube();
      drawBalls();
    }
    assert.ok(rampOf(BLUE).includes(t.pix[pixelAt(t, ...near)]), 'near ball in front of the tube');
    const p = project(t, ...behind);
    // the tube crosses the far ball's disc on screen; there the tube is nearer
    let tubeWins = 0;
    for (let iy = Math.floor(p.sy - 4); iy <= p.sy + 4; iy++) {
      for (let ix = Math.floor(p.sx - 4); ix <= p.sx + 4; ix++) {
        if (axisDistance(t, ...tube, ix, iy).dist < 3) {
          assert.ok(
            rampOf(RED).includes(t.pix[iy * t.width + ix]),
            `ball shows through at ${ix},${iy}`,
          );
          tubeWins++;
        }
      }
    }
    assert.ok(tubeWins > 0, 'the tube crosses the far ball on screen');
  }
});

test('a cylinder covers the pixels between its endpoints along x, y, z and a diagonal', () => {
  for (const [name, a, b] of AXES) {
    const t = createTarget({ width: 200, height: 200, scale: 14 });
    cylinder(t, a, b, 0.3, RED);
    for (let k = 0; k <= 40; k++) {
      const s = k / 40;
      const i = pixelAt(
        t,
        a[0] + (b[0] - a[0]) * s,
        a[1] + (b[1] - a[1]) * s,
        a[2] + (b[2] - a[2]) * s,
      );
      assert.ok(t.zb[i] > FAR, `${name}: gap at t=${s}`);
    }
  }
});

/*
 * Against the sphere-chain `capsule` along the body (pixels more than rp + 2 from either projected
 * end). Tolerances: every capsule pixel is covered; the cylinder adds pixels only on its rim, within
 * 1 px of the silhouette, where the chain's scalloped outline dips in; within 0.7 rp of the axis the
 * cylinder is never behind the chain and at most 0.15 r in front of it (the chain's scallop).
 */
test('a cylinder agrees with capsule along the body in coverage and depth', () => {
  const r = 0.4;
  const S = 14;
  for (const [name, a, b] of AXES) {
    const c = createTarget({ width: 220, height: 220, scale: S });
    const k = createTarget({ width: 220, height: 220, scale: S });
    cylinder(c, a, b, r, RED);
    capsule(k, a, b, r, r, RED);
    const rp = r * S;
    const pa = project(c, ...a);
    const pb = project(c, ...b);
    let core = 0;
    for (let iy = 0; iy < c.height; iy++) {
      for (let ix = 0; ix < c.width; ix++) {
        const nearEnd = [pa, pb].some((p) => Math.hypot(ix + 0.5 - p.sx, iy + 0.5 - p.sy) < rp + 2);
        if (nearEnd) continue;
        const i = iy * c.width + ix;
        const inCyl = c.zb[i] > FAR;
        const inCap = k.zb[i] > FAR;
        const { dist } = axisDistance(c, a, b, ix, iy);
        if (inCap) assert.ok(inCyl, `${name}: capsule pixel ${ix},${iy} not covered`);
        if (inCyl && !inCap)
          assert.ok(dist > rp - 1, `${name}: extra pixel ${ix},${iy} off the rim`);
        if (inCyl && inCap && dist < 0.7 * rp) {
          core++;
          const dz = c.zb[i] - k.zb[i];
          assert.ok(
            dz > -1e-4 && dz <= 0.15 * r,
            `${name}: depth off by ${dz / r} r at ${ix},${iy}`,
          );
        }
      }
    }
    assert.ok(core > 50, `${name}: ${core} core pixels compared`);
  }
});

test('a cylinder shades like the sphere chain, so it meets end spheres without a seam', () => {
  const t = createTarget({ width: 220, height: 220, scale: 14 });
  const k = createTarget({ width: 220, height: 220, scale: 14 });
  const a: Vec3 = [-3, 0, 0.5];
  const b: Vec3 = [3, 0, 0.5];
  cylinder(t, a, b, 0.4, RED);
  sphere(t, ...a, 0.4, RED);
  sphere(t, ...b, 0.4, RED);
  capsule(k, a, b, 0.4, 0.4, RED);
  let same = 0;
  let both = 0;
  for (let i = 0; i < t.pix.length; i++) {
    if (k.zb[i] <= FAR) continue;
    assert.ok(t.zb[i] > FAR, 'cylinder + end spheres cover the capsule');
    both++;
    if (t.pix[i] === k.pix[i]) same++;
  }
  // the rest differ by one dither step where the chain's scalloped normals wobble
  assert.ok(same / both > 0.8, `${same} of ${both} pixels share the capsule's tone`);
});

test('a cylinder pointing at the camera draws its cap disc without gaps', () => {
  const t = createTarget({ width: 120, height: 120, scale: 10 });
  // the view direction in world space is (cos30/√2, cos30/√2, sin30)
  const f: Vec3 = [Math.sqrt(3) / 2 / Math.SQRT2, Math.sqrt(3) / 2 / Math.SQRT2, 0.5];
  for (const lean of [0, 1e-7, 0.02]) {
    clear(t, BG);
    cylinder(t, [0, 0, 0], [2 * f[0] + lean, 2 * f[1], 2 * f[2]], 0.6, RED);
    const n = drawnCount(t);
    // a 6 px radius disc
    assert.ok(n > Math.PI * 5 * 5 && n < Math.PI * 8 * 8, `lean ${lean}: ${n} px`);
    assert.ok(t.zb.every((d) => !Number.isNaN(d)));
    assert.ok(rampOf(RED).includes(t.pix[pixelAt(t, 0, 0, 0)]));
  }
});

test('degenerate cylinders do not throw: zero length, tiny radius, off-screen, NaN', () => {
  const t = createTarget({ width: 80, height: 80, scale: 5 });
  cylinder(t, [0, 0, 0], [0, 0, 0], 1, RED);
  const ball = drawnCount(t);
  assert.ok(ball > Math.PI * 4 * 4, 'zero length draws a sphere');
  cylinder(t, [1, 0, 0], [1, 1e-12, 0], 0, RED);
  cylinder(t, [500, 500, 0], [600, 500, 0], 1, RED);
  cylinder(t, [NaN, 0, 0], [1, 0, 0], 1, RED);
  cylinder(t, [0, 0, 0], [1, 0, 0], NaN, RED);
  assert.ok(t.zb.every((d) => !Number.isNaN(d)));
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
