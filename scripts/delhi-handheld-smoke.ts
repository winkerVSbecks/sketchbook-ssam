import assert from 'node:assert/strict';
import { MAP, MAX_TILES, TILE, weave } from '../src/sketches/airport-carpets/delhi-handheld-system';

const SEEDS = 200;
for (let seed = 0; seed < SEEDS; seed++) {
  const { blocks, pixels, tiles } = weave(seed);
  const area = blocks.reduce((sum, b) => sum + b.w * b.h * TILE * TILE, 0);
  assert.equal(area, MAP * MAP, `seed ${seed}: blocks do not overlap`);
  assert.ok(
    pixels.every((p) => p === 0 || p === 1),
    `seed ${seed}: every pixel is drawn, black or white`,
  );
  assert.ok(tiles <= MAX_TILES, `seed ${seed}: ${tiles} tiles`);
  assert.ok(
    blocks.every((b) => b.w > 1 && b.h > 1),
    `seed ${seed}: no slivers`,
  );
  assert.deepEqual(weave(seed).pixels, pixels, `seed ${seed}: same seed, same carpet`);
}

console.log(`${SEEDS} passed`);
