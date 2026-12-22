import 'dotenv/config';
/**
 * `npm run social -- <command>`: queue renders from `output/` to Varun's own X, Bluesky and Threads.
 *
 *   history             read which renders were already posted (read-only)
 *   candidates          draw contact sheets of renders worth a look (`--count N`, default 200)
 *   batch <file>        save picks, a JSON list of { name, alt }, for review at /posts;
 *                       `--replace` drops a batch that still has unmarked renders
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
  eligible,
  grouper,
  sessionsOf,
  stemOf,
  torontoDay,
  type PostMarks,
  type PostPick,
} from '../archive-app/src/review/posts.ts';
import { readPostMarks } from '../archive-app/src/review/server/post-marks.ts';
import { checkBatch, pickCandidates, unmarked, type BatchItem } from './social/batch.ts';
import { contactSheets, prepare } from './social/media.ts';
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
const POSTS_JSON = join(REVIEW_DIR, 'posts.json');
const CANDIDATES_DIR = join(REVIEW_DIR, 'candidates');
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

/** Renders never posted, marked or rejected. Needs a posting history, so nothing is picked twice. */
async function usableRenders() {
  if (!existsSync(HISTORY_JSON)) throw new Error('Run `npm run social -- history` first');
  const output = listOutput();
  const sessions = sessionsOf(output);
  const labels = readLabels();
  const posted = postedStems(readJson(HISTORY_JSON, emptyHistory()));
  for (const q of readJson<QueueEntry[]>(QUEUE_JSON, [])) posted.add(stemOf(q.name));
  const usable = eligible(output, posted, await readMarks(), sessions, labels);
  return { output, sessions, usable, group: grouper(sessions, labels) };
}

async function candidatesCommand({ count }: Flags): Promise<void> {
  const { sessions, usable, group } = await usableRenders();
  const names = pickCandidates(sessions, usable, wholeNumber('count', count, 200));
  rmSync(CANDIDATES_DIR, { recursive: true, force: true });
  const { files, unreadable } = await contactSheets(OUTPUT_DIR, names, CANDIDATES_DIR);
  const list = names.map((name, i) => ({ number: i + 1, name, group: group(name).key }));
  writeJson(join(CANDIDATES_DIR, 'candidates.json'), list);
  console.log(`${names.length} candidates on ${files.length} sheets in ${CANDIDATES_DIR}/`);
  if (unreadable.length) console.log(`Unreadable, left out: ${unreadable.join(', ')}`);
}

async function batchCommand({ replace }: Flags, file?: string): Promise<void> {
  if (!file) throw new Error('Usage: npm run social -- batch <file>');
  const { output, usable, group } = await usableRenders();
  const left = unmarked(readJson<PostPick[]>(POSTS_JSON, []), await readMarks());
  if (left.length && !replace) {
    throw new Error(`The current batch still has ${left.length} unmarked renders. Kept it.`);
  }
  const items = JSON.parse(readFileSync(file, 'utf8')) as BatchItem[];
  const problems = checkBatch(items, output, new Set(usable));
  if (problems.length) throw new Error(`Batch not saved:\n  ${problems.join('\n  ')}`);
  const picks = items.map(({ name, alt }) => ({ name, alt: alt.trim(), group: group(name) }));
  const alts = readJson<Record<string, string>>(ALTS_JSON, {});
  for (const { name, alt } of picks) alts[name] = alt;
  writeJson(ALTS_JSON, alts);
  writeJson(POSTS_JSON, picks satisfies PostPick[]);
  console.log(`${picks.length} renders ready to review: npm run review, then open /posts`);
}

function wholeNumber(flag: string, value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${flag} takes a whole number above 0`);
  return n;
}

async function queueCommand({ send, limit }: Flags): Promise<void> {
  const max = wholeNumber('limit', limit, Infinity);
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

type Flags = { send?: boolean; limit?: string; count?: string; replace?: boolean };

type Command = { run: (flags: Flags, file?: string) => Promise<void>; flags: string[] };
const COMMANDS: Record<string, Command> = {
  history: { run: historyCommand, flags: [] },
  candidates: { run: candidatesCommand, flags: ['count'] },
  batch: { run: batchCommand, flags: ['replace'] },
  queue: { run: queueCommand, flags: ['send', 'limit'] },
};

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      send: { type: 'boolean' },
      limit: { type: 'string' },
      count: { type: 'string' },
      replace: { type: 'boolean' },
    },
  });
  const [name, file, ...extra] = positionals;
  const command = extra.length || (file && name !== 'batch') ? undefined : COMMANDS[name ?? ''];
  const stray = Object.keys(values).find((flag) => command && !command.flags.includes(flag));
  if (!command || stray) {
    const usage = `Usage: npm run social -- <${Object.keys(COMMANDS).join(' | ')}>`;
    throw new Error(stray ? `${name} does not take --${stray}\n${usage}` : usage);
  }
  await command.run(values, file);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
