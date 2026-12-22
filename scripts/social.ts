import 'dotenv/config';
/**
 * `npm run social -- <command>`: queue renders from `output/` to Varun's own X, Bluesky and Threads.
 *
 *   history             read which renders were already posted (read-only)
 *   queue               show what would be posted and when
 *   queue --send        upload and schedule it: this publishes. `--limit N` stops after N posts
 *
 * State lives in `output/.review/`. See docs/superpowers/specs/2026-12-22-social-post-queue-design.md.
 */
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import * as lockfile from 'proper-lockfile';
import type { AttributionFile } from '../archive-app/src/review/attribution.ts';
import {
  approvedNames,
  sessionsOf,
  stemOf,
  torontoDay,
  type PostMarks,
} from '../archive-app/src/review/posts.ts';
import { readPostMarks } from '../archive-app/src/review/server/post-marks.ts';
import { prepare } from './social/media.ts';
import {
  daysTaken,
  emptyHistory,
  planQueue,
  postedStems,
  sendQueue,
  syncHistory,
  type History,
  type QueueEntry,
} from './social/run.ts';
import { makeTypefully, type Typefully } from './social/typefully.ts';

const OUTPUT_DIR = 'output';
const REVIEW_DIR = join(OUTPUT_DIR, '.review');
const HISTORY_JSON = join(REVIEW_DIR, 'social-history.json');
const QUEUE_JSON = join(REVIEW_DIR, 'social-queue.json');
const MARKS_JSON = join(REVIEW_DIR, 'post-marks.json');
/** Alt text for every render ever picked; `posts.json` only holds the current batch. */
const ALTS_JSON = join(REVIEW_DIR, 'post-alts.json');
const SKETCHES_JSON = join(REVIEW_DIR, 'sketches.json');
const POST_TEST_JSON = join(REVIEW_DIR, 'post-test.json');

/** A missing file gives `fallback`; a malformed one throws, so it is never silently replaced. */
function readJson<T>(path: string, fallback: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : fallback;
}

function writeJson(path: string, data: unknown): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(data, null, 2));
  renameSync(`${path}.tmp`, path);
}

const listOutput = (): string[] =>
  readdirSync(OUTPUT_DIR).filter((name) => /\.(png|jpe?g|webp|mp4|mov)$/i.test(name));

function client(): Typefully {
  const key = process.env.TYPEFULLY_API_KEY;
  if (!key) {
    throw new Error(
      'TYPEFULLY_API_KEY not set. Create one in Typefully → Settings → API and add it to .env',
    );
  }
  return makeTypefully(key);
}

async function history(): Promise<History> {
  const api = client();
  await api.assertAccount();
  return syncHistory(api, readJson(HISTORY_JSON, emptyHistory()), (h) =>
    writeJson(HISTORY_JSON, h),
  );
}

async function historyCommand(): Promise<void> {
  const h = await history();
  const posted = postedStems(h);
  const matched = listOutput().filter((name) => posted.has(stemOf(name)));
  console.log(
    `${Object.keys(h.drafts).length} published and ${Object.keys(h.pending).length} waiting posts read.`,
  );
  console.log(`${matched.length} renders in ${OUTPUT_DIR}/ are already posted or waiting.`);
  const test = readJson<PostMarks['marks']>(POST_TEST_JSON, {});
  const approved = Object.keys(test).filter((name) => test[name].verdict === 'post');
  if (approved.length) {
    const done = approved.filter((name) => posted.has(stemOf(name)));
    console.log(
      `${done.length} of the ${approved.length} approved in the first test are among them.`,
    );
  }
}

async function readMarks(): Promise<PostMarks> {
  const marks = await readPostMarks(MARKS_JSON);
  if (!marks) throw new Error(`${MARKS_JSON} is damaged; fix or remove it first`);
  return marks;
}

const readLabels = (): AttributionFile['files'] =>
  readJson<Partial<AttributionFile>>(SKETCHES_JSON, {}).files ?? {};

async function queueCommand({ send, limit }: Flags): Promise<void> {
  const max = limit === undefined ? Infinity : Number(limit);
  if (max !== Infinity && !(Number.isInteger(max) && max > 0)) {
    throw new Error('--limit takes a whole number above 0');
  }
  // One run at a time: two would each schedule the same renders.
  const release = await lockfile.lock(REVIEW_DIR, { lockfilePath: `${QUEUE_JSON}.lock` });
  const scratch = mkdtempSync(join(tmpdir(), 'social-'));
  try {
    const api = client();
    const posted = postedStems(await history());
    const approved = approvedNames(await readMarks(), sessionsOf(listOutput()), readLabels());
    const queue = readJson<QueueEntry[]>(QUEUE_JSON, []);
    const waiting = [...(await api.listDrafts('scheduled')), ...(await api.listDrafts('planned'))];
    const plan = planQueue(approved, posted, queue, daysTaken(waiting), new Date());

    const repeats = approved.filter(
      (name) => posted.has(stemOf(name)) && !queue.some((q) => q.name === name),
    );
    if (repeats.length) console.log(`Already posted, left out: ${repeats.join(', ')}`);
    if (!plan.length) {
      console.log('Nothing to schedule.');
      return;
    }
    for (const { name, publishAt } of plan.slice(0, max)) {
      const missing = existsSync(join(OUTPUT_DIR, name)) ? '' : '  (file missing, will be skipped)';
      console.log(
        `${torontoDay(new Date(publishAt))} 12:00  ${name}  X, Bluesky, Threads${missing}`,
      );
    }
    if (!send) {
      console.log('Dry run. Add --send to schedule.');
      return;
    }
    await sendQueue(
      {
        api,
        prepare: (name) => prepare(join(OUTPUT_DIR, name), scratch),
        exists: (name) => existsSync(join(OUTPUT_DIR, name)),
        save: (q) => writeJson(QUEUE_JSON, q),
        now: new Date(),
        log: console.log,
      },
      approved,
      posted,
      queue,
      readJson<Record<string, string>>(ALTS_JSON, {}),
      max,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    await release();
  }
}

type Flags = { send?: boolean; limit?: string };

const COMMANDS: Record<string, { run: (flags: Flags) => Promise<void>; flags: string[] }> = {
  history: { run: historyCommand, flags: [] },
  queue: { run: queueCommand, flags: ['send', 'limit'] },
};

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { send: { type: 'boolean' }, limit: { type: 'string' } },
  });
  const command = positionals.length === 1 ? COMMANDS[positionals[0]] : undefined;
  const stray = Object.keys(values).find((flag) => command && !command.flags.includes(flag));
  if (!command || stray) {
    const usage = `Usage: npm run social -- <${Object.keys(COMMANDS).join(' | ')}>`;
    throw new Error(stray ? `${positionals[0]} does not take --${stray}\n${usage}` : usage);
  }
  await command.run(values);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
