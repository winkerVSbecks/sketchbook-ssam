/**
 * Node smoke test for `raycast/extension/src/services.ts`: runs the real
 * `_service.sh` in a throwaway repo, on a free port, with a stand-in server.
 * Run: `npx tsx scripts/raycast-widget-smoke.ts`
 */
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  SERVICES,
  expandHome,
  isSketchbook,
  readState,
  setPower,
  type Service,
  type ServiceState,
} from '../raycast/extension/src/services';

const listen = (port = 0) =>
  new Promise<ReturnType<typeof createServer>>((resolve) => {
    const server = createServer().listen(port, 'localhost', () => resolve(server));
  });

async function main() {
  // The widget's table must match the scripts it runs.
  for (const { name, port, script } of SERVICES) {
    const text = readFileSync(join('raycast', script), 'utf8');
    assert.match(text, new RegExp(`_service\\.sh" ${name} ${port} `), script);
  }
  assert.equal(expandHome('~/a'), join(homedir(), 'a'));
  assert.equal(expandHome('/a/~b'), '/a/~b');

  const probe = await listen();
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));

  const repo = mkdtempSync(join(tmpdir(), 'raycast-widget-'));
  const service: Service = { name: 'fake', title: 'Fake', port, script: 'toggle-fake.sh' };
  const waitFor = async (want: ServiceState) => {
    for (let i = 0; i < 100; i++) {
      if ((await readState(repo, service)) === want) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(`never became ${want}`);
  };

  try {
    assert.equal(isSketchbook(repo), false);
    mkdirSync(join(repo, 'raycast'));
    copyFileSync('raycast/_service.sh', join(repo, 'raycast/_service.sh'));
    writeFileSync(
      join(repo, 'raycast/toggle-fake.sh'),
      `#!/bin/bash\nexec "$(dirname "$0")/_service.sh" fake ${port} serve\n`,
      { mode: 0o755 },
    );
    writeFileSync(
      join(repo, 'server.js'),
      `require('fs').writeFileSync('browser', process.env.BROWSER ?? 'unset');
       setTimeout(() => require('http').createServer().listen(${port}, 'localhost'), 1500);`,
    );
    writeFileSync(
      join(repo, 'package.json'),
      JSON.stringify({ scripts: { serve: 'node server.js' } }),
    );
    assert.equal(isSketchbook(repo), true);

    assert.equal(await readState(repo, service), 'off');
    assert.equal(await setPower(repo, service, 'off'), false, 'stop must not start');

    // Two clicks at once start it once.
    const clicks = await Promise.all([
      setPower(repo, service, 'on'),
      setPower(repo, service, 'on'),
    ]);
    assert.deepEqual(clicks, [true, false]);
    assert.equal(await readState(repo, service), 'starting');
    await waitFor('running');
    assert.equal(readFileSync(join(repo, 'browser'), 'utf8'), 'none');
    assert.equal(await setPower(repo, service, 'on'), false, 'start must not stop');

    assert.equal(await setPower(repo, service, 'off'), true);
    await waitFor('off');

    await setPower(repo, service, 'on', { openWhenReady: true });
    await waitFor('running');
    assert.equal(readFileSync(join(repo, 'browser'), 'utf8'), 'unset');
    await setPower(repo, service, 'off');
    await waitFor('off');

    const outside = await listen(port);
    assert.equal(await readState(repo, service), 'external');
    assert.equal(await setPower(repo, service, 'off'), false, 'must not touch an outside server');
    outside.close();
    console.log('raycast widget: all passed');
  } finally {
    await setPower(repo, service, 'off');
    rmSync(repo, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
