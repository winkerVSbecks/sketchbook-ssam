import assert from 'node:assert/strict';
import {
  MAP,
  MAX_TILES,
  TILE,
  countTiles,
  frame,
  weave,
} from '../src/sketches/airport-carpets/delhi-handheld-system';

const SEEDS = 60;
for (let seed = 0; seed < SEEDS; seed++) {
  const { blocks, flat, cloth } = weave(seed);
  if (seed < 10)
    assert.deepEqual(weave(seed, {}, 2).blocks, blocks, `seed ${seed}: finer, same blocks`);
  const area = blocks.reduce((sum, b) => sum + b.w * b.h * TILE * TILE, 0);
  assert.equal(area, MAP * MAP, `seed ${seed}: blocks do not overlap`);
  assert.ok(
    flat.every((p) => p === 0 || p === 1),
    `seed ${seed}: every pixel is drawn, black or white`,
  );
  for (const pixels of [flat, frame(cloth, 0), frame(cloth, 0.3), frame(cloth, 0.77)]) {
    const tiles = countTiles(pixels);
    assert.ok(tiles <= MAX_TILES, `seed ${seed}: ${tiles} tiles`);
  }
  assert.deepEqual(frame(cloth, 1), frame(cloth, 0), `seed ${seed}: the wave loops`);
  assert.ok(
    blocks.every((b) => b.w > 1 && b.h > 1),
    `seed ${seed}: no slivers`,
  );
  assert.deepEqual(weave(seed).cloth, cloth, `seed ${seed}: same seed, same carpet`);
}

console.log(`${SEEDS} passed`);
