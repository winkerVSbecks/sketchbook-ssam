import assert from 'node:assert/strict';
import { H, RULES, SLIVER, W, YARNS, weave } from '../src/sketches/airport-carpets/delhi-system';

const SEEDS = 200;
for (let seed = 0; seed < SEEDS; seed++) {
  const { blocks, tufts } = weave(seed);
  const cover = new Uint8Array(W * H);
  for (const b of blocks) {
    assert.ok(b.w >= SLIVER && b.h >= SLIVER, `seed ${seed}: no slivers, got ${b.w} by ${b.h}`);
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) cover[(y % H) * W + (x % W)]++;
    }
  }
  assert.ok(
    cover.every((n) => n === 1),
    `seed ${seed}: blocks cover the wrapped tile once`,
  );
  assert.ok(
    tufts.every((yarn) => yarn < YARNS.length),
    `seed ${seed}: every tuft has a yarn`,
  );
  const dark = blocks.filter((b) => b.dark).length;
  assert.ok(dark >= 5 && dark <= RULES.dark, `seed ${seed}: ${dark} dark blocks`);
  assert.deepEqual(weave(seed).tufts, tufts, `seed ${seed}: same seed, same carpet`);
}

console.log(`${SEEDS} passed`);
