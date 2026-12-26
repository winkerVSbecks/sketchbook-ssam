#!/usr/bin/env tsx
// Checks that no band in src/sketches/wind covers any of another's ground.
import assert from 'node:assert/strict';
import Random from 'canvas-sketch-util/random';
import { STRIDE, fillWithBands } from '../src/sketches/wind/bands';
import { createWind, dates } from '../src/sketches/wind/field';

const SIZE = 1080;
const CELL = 12;

for (const [i, date] of dates.entries()) {
  Random.setSeed(String(i));
  const bands = fillWithBands({
    size: SIZE,
    gap: 2,
    margin: 45,
    wind: createWind(date, SIZE, 46_000 / SIZE),
    passes: [
      { spacing: 90, widths: [22, 9] },
      { spacing: 22.5, widths: [7, 3] },
      { spacing: 11.25, widths: [2, 1.4] },
    ],
    lengths: [200, 40, 14],
    startHour: i * 3,
    hours: 8,
  });
  assert(bands.length > 300, `${date}: only ${bands.length} bands`);

  const near = new Map<number, { band: number; step: (typeof bands)[0]['steps'][0] }[]>();
  const key = (x: number, y: number) => Math.floor(x / CELL) * 1000 + Math.floor(y / CELL);
  bands.forEach(({ steps }, band) =>
    steps.forEach((step) => {
      const k = key(...step.at);
      if (!near.has(k)) near.set(k, []);
      near.get(k)!.push({ band, step });
    }),
  );
  let overlaps = 0;
  bands.forEach(({ steps, width }, band) =>
    steps.forEach(({ at, angle }, i) => {
      // Two units apart is close enough to catch a crossing.
      if (i % 4 !== 0 && i !== steps.length - 1) return;
      for (const side of [-0.5, 0, 0.5]) {
        const x = at[0] - Math.sin(angle) * width * side;
        const y = at[1] + Math.cos(angle) * width * side;
        for (const dx of [-CELL, 0, CELL])
          for (const dy of [-CELL, 0, CELL])
            for (const other of near.get(key(x + dx, y + dy)) ?? []) {
              if (other.band === band) continue;
              const [ox, oy] = [x - other.step.at[0], y - other.step.at[1]];
              const [c, s] = [Math.cos(other.step.angle), Math.sin(other.step.angle)];
              const along = Math.abs(ox * c + oy * s);
              const beside = Math.abs(oy * c - ox * s);
              if (along <= STRIDE && beside <= bands[other.band].width / 2) overlaps++;
            }
      }
    }),
  );
  assert.equal(overlaps, 0, `${date}: bands overlap`);
  console.log(`ok ${date}: ${bands.length} bands, none touching`);
}
