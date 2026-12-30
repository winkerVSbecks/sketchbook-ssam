/** Stills: every entry names a real animated sketch, and `playTo` stops on time. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STILLS, playTo } from '../src/stills.ts';

test('every still is a positive time in an animated sketch', () => {
  for (const [id, { at }] of Object.entries(STILLS)) {
    const file = `src/${id}.ts`;
    assert.ok(existsSync(file), `${id} has no source`);
    assert.ok(at > 0, `${id} is held at ${at}`);
    assert.doesNotMatch(readFileSync(file, 'utf8'), /\banimate\s*:\s*false\b/, `${id} is static`);
  }
});

test('playTo draws up to the moment, stops, and gives the frames back', async () => {
  const stranger = () => {};
  const others: FrameRequestCallback[] = [];
  const real = (callback: FrameRequestCallback) => {
    if (callback === stranger) return others.push(callback);
    setImmediate(callback, 0);
    return 0;
  };
  const host = { requestAnimationFrame: real };
  const seen: number[] = [];
  const wrap = {
    loop: (() => {}) as FrameRequestCallback,
    run() {
      this.loop = async (time) => {
        seen.push(time);
        if (seen.length === 1) host.requestAnimationFrame(stranger);
        await null;
        host.requestAnimationFrame(this.loop);
      };
      host.requestAnimationFrame(this.loop);
    },
  };
  await playTo(wrap, wrap.run, 2, host);
  assert.equal(seen[0], 0);
  assert.ok(Math.abs(seen.at(-1)! - 2000) < 1e-6);
  assert.equal(seen.length, 21);
  assert.deepEqual(others, [stranger], 'only the loop is held back');
  assert.equal(host.requestAnimationFrame, real);
});
