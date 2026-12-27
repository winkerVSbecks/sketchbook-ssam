#!/usr/bin/env tsx
// Checks that no band or street in src/sketches/wind covers any of another's ground.
import assert from 'node:assert/strict';
import Random from 'canvas-sketch-util/random';
import { STRIDE, fillWithBands } from '../src/sketches/wind/bands';
import city from '../src/sketches/wind/streets.json';
import { createWind, dates } from '../src/sketches/wind/field';

const SIZE = 1080;
const CELL = 12;

// Every day without the city, then one with its streets, close up.
const METRES = [...dates.map(() => 46_000 / SIZE), 12];
const cases = [...dates, dates[0]].map((date, i) => ({ date, streets: i === dates.length }));

for (const [i, { date, streets }] of cases.entries()) {
  Random.setSeed(String(i));
  const laid = fillWithBands({
    size: SIZE,
    gap: 2,
    // Half the days as drifting bands, half as long lines through their starts.
    apart: i % 2 ? 6 : 2,
    upwind: i % 2 === 1,
    margin: 45,
    wind: createWind(date, { size: SIZE, metres: METRES[i], turn: streets ? city.turn : 0 }),
    streets: streets
      ? city.streets.map(([rank, ...flat]) => ({
          width: rank === 0 ? 6 : 4.5,
          points: Array.from({ length: flat.length / 2 }, (_, p) => [
            SIZE / 2 + flat[p * 2] / METRES[i],
            SIZE / 2 + flat[p * 2 + 1] / METRES[i],
          ]),
        }))
      : [],
    passes: [
      { spacing: 90, widths: [22, 9] },
      { spacing: 22.5, widths: [7, 3] },
      { spacing: 11.25, widths: [2, 1.4] },
    ],
    lengths: [200, 40, 14],
    startHour: streets ? 0 : i * 3,
    hours: i % 2 ? 4 : 8,
  });
  const bands = [...laid.streets, ...laid.bands];
  assert.equal(laid.streets.length > 100, streets, `${date}: ${laid.streets.length} streets`);
  assert(laid.bands.length > 100, `${date}: only ${laid.bands.length} bands`);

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
  console.log(
    `ok ${date}: ${laid.bands.length} bands, ${laid.streets.length} pieces of street, none touching`,
  );
}
