/**
 * `npm run social -- <command>`: choose renders from `output/` to post, and plan when.
 *
 *   nearby <page>...            ids of posts whose files need looking up, from saved Typefully
 *                               `list_drafts` results
 *   posted <file>...            record the filenames in past posts, as `<post id> <filename>` lines
 *   candidates [--count N]      draw contact sheets of renders worth a look (default 200)
 *   batch <file> [--replace]    save picks, a JSON list of { name, alt }, for review at /posts;
 *                               `--replace` drops a batch that still has unmarked renders
 *   queue <page>...             show what to post and when, given the same pages
 *         [--limit N]           only the first N
 *         [--prepare]           also write files ready to upload, and outbox.json, to the outbox
 *   sent <name> <id> <date>     record a render as scheduled in Typefully
 *
 * Nothing here publishes: Claude does that through the Typefully MCP (see the `queue-posts` skill).
 * State lives in `output/.review/`.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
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
import { contactSheets, prepare, type Prepared } from './social/media.ts';
import {
  addSent,
  madeAt,
  parseLookups,
  planQueue,
  postedStems,
  postsToCheck,
  readDrafts,
  readSent,
  takenDays,
  unrecorded,
  type History,
} from './social/queue.ts';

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
const OUTBOX_DIR = join(REVIEW_DIR, 'outbox');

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

const readHistory = () => readJson<History>(HISTORY_JSON, {});
const readPages = (paths: string[]) => readDrafts(paths.map((path) => readFileSync(path, 'utf8')));

async function readMarks(): Promise<PostMarks> {
  const marks = await readPostMarks(MARKS_JSON);
  if (!marks) throw new Error(`${MARKS_JSON} is damaged; fix or remove it first`);
  return marks;
}

const readLabels = (): AttributionFile['files'] =>
  readJson<Partial<AttributionFile>>(SKETCHES_JSON, {}).files ?? {};

const readApproved = async () =>
  approvedNames(await readMarks(), sessionsOf(listOutput()), readLabels());

async function nearbyCommand(_: Flags, pages: string[]): Promise<void> {
  const sent = readSent(QUEUE_JSON);
  const done = postedStems(readHistory());
  for (const { name } of sent) done.add(stemOf(name));
  const names = (await readApproved()).filter((name) => !done.has(stemOf(name)));
  const drafts = readPages(pages);
  const ids = postsToCheck(drafts, names, new Set(Object.keys(readHistory())), sent);
  console.log(`${ids.length} of ${drafts.length} posts to look up:\n${ids.join(' ')}`);
  const undated = names.filter((name) => madeAt(name) === null);
  if (undated.length) {
    console.log(`No date in the name, so past posts were not checked for: ${undated.join(', ')}`);
  }
}

async function postedCommand(_: Flags, files: string[]): Promise<void> {
  const found = parseLookups(files.map((path) => readFileSync(path, 'utf8')).join('\n'));
  writeJson(HISTORY_JSON, { ...readHistory(), ...found });
  console.log(`${Object.keys(found).length} posts recorded.`);
}

/** Renders never posted (as far as past posts were looked up), marked or rejected. */
async function usableRenders() {
  const output = listOutput();
  const sessions = sessionsOf(output);
  const labels = readLabels();
  const posted = postedStems(readHistory());
  for (const { name } of readSent(QUEUE_JSON)) posted.add(stemOf(name));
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

async function batchCommand({ replace }: Flags, [file]: string[]): Promise<void> {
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

async function queueCommand({ limit, prepare: ready }: Flags, pages: string[]): Promise<void> {
  const max = wholeNumber('limit', limit, Infinity);
  const drafts = readPages(pages);
  const approved = await readApproved();
  for (const entry of unrecorded(drafts, approved, readSent(QUEUE_JSON))) {
    await addSent(QUEUE_JSON, entry);
    console.log(`Already in Typefully from an earlier run, now recorded: ${entry.name}`);
  }

  const now = new Date();
  const sent = readSent(QUEUE_JSON);
  const withdrawn = sent.filter((s) => new Date(s.publishAt) > now && !approved.includes(s.name));
  for (const { name, draftId, publishAt } of withdrawn) {
    const day = torontoDay(new Date(publishAt));
    console.log(`No longer approved, but still scheduled for ${day}: ${name} (post ${draftId})`);
  }

  const posted = postedStems(readHistory());
  const repeats = approved.filter((name) => posted.has(stemOf(name)));
  if (repeats.length) console.log(`Already posted, left out: ${repeats.join(', ')}`);
  const missing = approved.filter((name) => !existsSync(join(OUTPUT_DIR, name)));
  if (missing.length) console.log(`File missing, left out: ${missing.join(', ')}`);
  const here = approved.filter((name) => !missing.includes(name));
  const plan = (names: string[]) =>
    planQueue(names, posted, sent, takenDays(drafts), now).slice(0, max);

  let entries = plan(here);
  if (ready) {
    // Prepare before giving out dates, so a file that cannot be posted leaves no empty day.
    const files = await prepareAll(entries.map((e) => e.name));
    entries = plan(entries.map((e) => e.name).filter((name) => files.has(name)));
    const alts = readJson<Record<string, string>>(ALTS_JSON, {});
    const outbox = entries.map((e) => ({ ...e, alt: alts[e.name] ?? '', ...files.get(e.name) }));
    writeJson(join(OUTBOX_DIR, 'outbox.json'), outbox);
  }
  for (const { name, publishAt } of entries) {
    console.log(`${torontoDay(new Date(publishAt))} 12:00  ${name}  X, Bluesky, Threads`);
  }
  console.log(`${entries.length} to schedule.`);
  if (ready) console.log(`Ready to upload: ${join(OUTBOX_DIR, 'outbox.json')}`);
}

/** Fills an empty outbox. A render that cannot be posted is named and left out. */
async function prepareAll(names: string[]): Promise<Map<string, Prepared>> {
  rmSync(OUTBOX_DIR, { recursive: true, force: true });
  mkdirSync(OUTBOX_DIR, { recursive: true });
  const files = new Map<string, Prepared>();
  for (const name of names) {
    try {
      files.set(name, await prepare(join(OUTPUT_DIR, name), OUTBOX_DIR));
    } catch (err) {
      console.log(`Cannot be posted, left out: ${err instanceof Error ? err.message : err}`);
    }
  }
  return files;
}

async function sentCommand(_: Flags, [name, id, publishAt]: string[]): Promise<void> {
  const draftId = Number(id);
  if (!listOutput().includes(name)) throw new Error(`${name} is not in ${OUTPUT_DIR}/`);
  if (!Number.isInteger(draftId) || Number.isNaN(Date.parse(publishAt))) {
    throw new Error('Expected a Typefully draft id and an ISO date');
  }
  await addSent(QUEUE_JSON, { name, draftId, publishAt });
  console.log(`Recorded ${name} for ${torontoDay(new Date(publishAt))}.`);
}

type Flags = {
  count?: string;
  replace?: boolean;
  limit?: string;
  prepare?: boolean;
};

type Command = {
  run: (flags: Flags, args: string[]) => Promise<void>;
  flags: string[];
  /** How many arguments it takes, or null for one or more. */
  args: number | null;
};
const COMMANDS: Record<string, Command> = {
  nearby: { run: nearbyCommand, flags: [], args: null },
  posted: { run: postedCommand, flags: [], args: null },
  candidates: { run: candidatesCommand, flags: ['count'], args: 0 },
  batch: { run: batchCommand, flags: ['replace'], args: 1 },
  queue: { run: queueCommand, flags: ['limit', 'prepare'], args: null },
  sent: { run: sentCommand, flags: [], args: 3 },
};

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      count: { type: 'string' },
      replace: { type: 'boolean' },
      limit: { type: 'string' },
      prepare: { type: 'boolean' },
    },
  });
  const [name = '', ...args] = positionals;
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command) {
    throw new Error(`Usage: npm run social -- <${Object.keys(COMMANDS).join(' | ')}>`);
  }
  const stray = Object.keys(values).find((flag) => !command.flags.includes(flag));
  if (stray) throw new Error(`${name} does not take --${stray}`);
  if (command.args === null ? !args.length : args.length !== command.args) {
    throw new Error(
      `${name} takes ${command.args ?? 'at least 1'} argument(s), got ${args.length}`,
    );
  }
  await command.run(values, args);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
