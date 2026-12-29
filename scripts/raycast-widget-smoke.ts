/**
 * Node smoke test for `raycast/`: runs the real `_service.sh` and `toggle-companion.sh` in a
 * throwaway repo, on a free port, with a stand-in server. Never touches :5180 or `.raycast/`.
 * Run: `npx tsx scripts/raycast-widget-smoke.ts`
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { matchRoute } from '../archive-app/src/app/router';
import type { Status } from '../archive-app/src/data/status';
import {
  COMPANION,
  NO_COUNTS,
  PLACES,
  RETIRED,
  expandHome,
  isSketchbook,
  readCounts,
  readState,
  start,
  stop,
  urlOf,
  type Recorded,
  type Service,
  type ServiceState,
} from '../raycast/extension/src/services';

const listen = (port = 0) =>
  new Promise<ReturnType<typeof createServer>>((resolve) => {
    const server = createServer().listen(port, 'localhost', () => resolve(server));
  });

async function freePort(): Promise<number> {
  const probe = await listen();
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

function checkTables() {
  // The widget's port must match the script it runs, the status line and the server itself.
  const { name, port, script } = COMPANION;
  assert.match(
    readFileSync(join('raycast', script), 'utf8'),
    new RegExp(`_service\\.sh" ${name} ${port} ${name} `),
  );
  assert.match(
    readFileSync('raycast/sketchbook-status.sh', 'utf8'),
    new RegExp(`^status '.+' ${name} ${port}$`, 'm'),
  );
  assert.match(
    readFileSync('archive-app/vite.companion.config.ts', 'utf8'),
    new RegExp(`\\bport: ${port},`),
  );
  const toggles = readdirSync('raycast').filter((file) => file.startsWith('toggle-'));
  assert.deepEqual(toggles, [script]);

  for (const { id, path } of PLACES) assert.equal(matchRoute(path)?.key, id, path);
  assert.equal(urlOf(COMPANION), 'http://localhost:5180/');
  assert.equal(urlOf(COMPANION, '/posts'), 'http://localhost:5180/posts');

  // Without a command the widget does not show in Raycast's Manage Widgets.
  assert.ok(readJson('raycast/extension/package.json').commands.length > 0);

  assert.equal(expandHome('~/a'), join(homedir(), 'a'));
  assert.equal(expandHome('/a/~b'), '/a/~b');
}

/** A repo with the real scripts and npm chain, moved to `port`, and a server that notes its call. */
function makeRepo(port: number): string {
  const repo = mkdtempSync(join(tmpdir(), 'raycast-widget-'));
  assert.equal(isSketchbook(repo), false);
  mkdirSync(join(repo, 'raycast'));
  mkdirSync(join(repo, 'archive-app'));
  copyFileSync('raycast/_service.sh', join(repo, 'raycast/_service.sh'));
  assert.equal(isSketchbook(repo), true);

  const toggle = readFileSync(join('raycast', COMPANION.script), 'utf8');
  const moved = toggle.replace(` ${COMPANION.port} `, ` ${port} `);
  assert.ok(!moved.includes(` ${COMPANION.port} `), 'the copy must not know the real port');
  writeFileSync(join(repo, 'raycast', COMPANION.script), moved, { mode: 0o755 });

  const { scripts } = readJson('package.json');
  writeFileSync(
    join(repo, 'package.json'),
    JSON.stringify({ workspaces: ['archive-app'], scripts: { companion: scripts.companion } }),
  );
  const app = readJson('archive-app/package.json');
  const command: string = app.scripts.companion;
  assert.match(command, /^vite /);
  writeFileSync(
    join(repo, 'archive-app/package.json'),
    JSON.stringify({
      name: app.name,
      version: app.version,
      scripts: { companion: command.replace(/^vite /, 'node server.js ') },
    }),
  );
  writeFileSync(
    join(repo, 'archive-app/server.js'),
    `const { BROWSER = 'unset' } = process.env;
     require('fs').writeFileSync('call.json', JSON.stringify({ BROWSER, args: process.argv.slice(2) }));
     setTimeout(() => require('http').createServer().listen(${port}, 'localhost'), 1500);`,
  );
  return repo;
}

/** The parts of the real answer the widget reads. Tied to its type, so an editor flags a rename. */
type StatusPart = {
  renders: Pick<Status['renders'], 'since'>;
  queue: Pick<NonNullable<Status['queue']>, 'daysLeft'> | null;
};

async function checkCounts() {
  const since = '2026-12-28T10:00:00.000Z';
  const status = (count: number | null, daysLeft: number | null): string => {
    const part: StatusPart = {
      renders: { since: count === null ? null : { at: since, count } },
      queue: daysLeft === null ? null : { daysLeft },
    };
    return JSON.stringify(part);
  };

  /** What each address answers; null never answers. */
  let answers: Record<string, string | null> = {};
  let calls: string[] = [];
  const server = createHttpServer((req, res) => {
    calls.push(`${req.method} ${req.url}`);
    const answer = answers[(req.url ?? '').split('?')[0]];
    if (answer === null) return;
    if (answer === undefined) res.statusCode = 404;
    res.end(answer);
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  const { port } = server.address() as AddressInfo;
  const service = { ...COMPANION, port };
  const read = (next: typeof answers) => {
    answers = next;
    calls = [];
    return readCounts(service, 300);
  };
  const visit = JSON.stringify({ since });

  try {
    assert.deepEqual(await read({ '/api/visit': visit, '/api/status': status(12, 9) }), {
      newRenders: 12,
      queueDays: 9,
    });
    // Reading must not count as a visit, which only a POST records.
    assert.deepEqual(calls, [
      'GET /api/visit',
      `GET /api/status?since=${encodeURIComponent(since)}`,
    ]);

    // Zero is a count; a first visit or a damaged queue is not.
    assert.deepEqual(await read({ '/api/visit': visit, '/api/status': status(0, 0) }), {
      newRenders: 0,
      queueDays: 0,
    });
    const first = { '/api/visit': '{"since":null}', '/api/status': status(null, 9) };
    assert.deepEqual(await read(first), { newRenders: null, queueDays: 9 });
    assert.deepEqual(calls, ['GET /api/visit', 'GET /api/status']);
    assert.deepEqual(await read({ '/api/status': status(null, null) }), NO_COUNTS);

    // Another app's page, the wrong shape, no such address, and no answer.
    for (const bad of [
      '<!doctype html>',
      '',
      'null',
      '[]',
      '{"renders":7}',
      '{"renders":{"since":{"count":"12"}},"queue":{"daysLeft":-1}}',
    ]) {
      assert.deepEqual(await read({ '/api/visit': bad, '/api/status': bad }), NO_COUNTS, bad);
    }
    assert.deepEqual(await read({}), NO_COUNTS);
    assert.deepEqual(await read({ '/api/visit': visit, '/api/status': null }), NO_COUNTS);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  assert.deepEqual(await readCounts(service, 300), NO_COUNTS, 'nothing listening');
}

async function main() {
  checkTables();
  await checkCounts();

  const port = await freePort();
  const repo = makeRepo(port);
  const service: Service = { ...COMPANION, port };
  const old: Recorded = { ...RETIRED[2], port: await freePort() };

  const waitFor = async (want: ServiceState) => {
    for (let i = 0; i < 100; i++) {
      if ((await readState(repo, service)) === want) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(`never became ${want}`);
  };

  try {
    assert.equal(await readState(repo, service), 'off');
    assert.equal(await stop(repo, service), false, 'stop must not start');

    // Two clicks at once start it once.
    const clicks = await Promise.all([
      start(repo, service, '/posts'),
      start(repo, service, '/works'),
    ]);
    assert.deepEqual(clicks, [true, false]);
    assert.equal(await readState(repo, service), 'starting');
    await waitFor('running');

    // The route survives both npm scripts. Vite takes the last of a repeated option.
    const call = readJson(join(repo, 'archive-app/call.json'));
    assert.equal(call.BROWSER, 'unset');
    assert.equal(call.args[call.args.lastIndexOf('--open') + 1], '/posts');
    assert.equal(await start(repo, service), false, 'start must not stop');

    assert.equal(await stop(repo, service), true);
    await waitFor('off');

    const outside = await listen(port);
    assert.equal(await readState(repo, service), 'external');
    assert.equal(await stop(repo, service), false, 'must not touch an outside server');
    assert.equal(outside.listening, true);
    await new Promise((resolve) => outside.close(resolve));

    // A server left by one of the old scripts can still be stopped, though nothing can start it.
    const left = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' });
    const gone = new Promise((resolve) => left.once('exit', (_, signal) => resolve(signal)));
    const pidFile = join(repo, '.raycast', `${old.name}.pid`);
    writeFileSync(pidFile, `${left.pid}\n`);
    assert.equal(await stop(repo, old), true);
    assert.equal(await gone, 'SIGTERM');
    assert.equal(existsSync(pidFile), false);
    assert.equal(await stop(repo, old), false);

    // A pid file whose group is gone neither stops nor starts anything.
    writeFileSync(pidFile, `${left.pid}\n`);
    assert.equal(await stop(repo, old), false);
    assert.equal(await readState(repo, old), 'off');
    console.log('raycast widget: all passed');
  } finally {
    await stop(repo, service);
    await stop(repo, old);
    rmSync(repo, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
