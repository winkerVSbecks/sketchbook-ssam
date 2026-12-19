/**
 * Node smoke test for `scripts/atlas/color-systems.ts` — the Atlas colour-system
 * swatches must be the same on every rebuild, or each rebuild rewrites
 * `archive-app/atlas.json` with unrelated diffs.
 *
 * Some src/colors modules draw from the shared Random singleton while they load,
 * so one process can't see that: the catalog is sampled in two fresh processes
 * and compared system by system.
 * Run: `npx tsx scripts/atlas-color-systems-smoke.ts` — exits non-zero on the first failure.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { colorSystemCatalog } from './atlas/color-systems';

type Samples = Record<string, string[][]>;

const repoRoot = resolve(import.meta.dirname, '..');
const moduleUrl = new URL('./atlas/color-systems.ts', import.meta.url).href;

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const toSamples = (catalog: ReturnType<typeof colorSystemCatalog>): Samples =>
  Object.fromEntries(catalog.map((s) => [s.key, s.samples]));

/** The catalog's samples from a fresh Node process, so module-load draws run again. */
function sampleInFreshProcess(): Samples {
  const code = `import(${JSON.stringify(moduleUrl)}).then((m) => {
    const out = Object.fromEntries(m.colorSystemCatalog().map((s) => [s.key, s.samples]));
    process.stdout.write(JSON.stringify(out));
  });`;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', code],
    {
      cwd: repoRoot,
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 0, `sampling process failed:\n${result.stderr}`);
  return JSON.parse(result.stdout) as Samples;
}

console.log('colour-system sampling');

test('two fresh processes sample every system identically', () => {
  const a = sampleInFreshProcess();
  const b = sampleInFreshProcess();
  assert.deepEqual(Object.keys(a), Object.keys(b));
  for (const key of Object.keys(a)) {
    assert.deepEqual(a[key], b[key], `"${key}" swatches differ between runs`);
  }
});

test('calling the catalog twice in one process gives the same samples', () => {
  assert.deepEqual(toSamples(colorSystemCatalog()), toSamples(colorSystemCatalog()));
});

test('every system has at least one non-empty sample', () => {
  for (const system of colorSystemCatalog()) {
    assert.ok(system.samples.length > 0, `"${system.key}" has no samples`);
    for (const palette of system.samples) {
      assert.ok(palette.length > 0, `"${system.key}" has an empty sample`);
    }
  }
});

console.log(`\n${passed} passed`);
