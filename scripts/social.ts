import 'dotenv/config';
/**
 * `npm run social -- <command>`: queue renders from `output/` to Varun's own X, Bluesky and Threads.
 *
 *   history   read which renders were already posted (read-only)
 *
 * State lives in `output/.review/`. See docs/superpowers/specs/2026-12-22-social-post-queue-design.md.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { stemOf, type PostMarks } from '../archive-app/src/review/posts.ts';
import { emptyHistory, postedStems, syncHistory, type History } from './social/run.ts';
import { makeTypefully, type Typefully } from './social/typefully.ts';

const OUTPUT_DIR = 'output';
const REVIEW_DIR = join(OUTPUT_DIR, '.review');
const HISTORY_JSON = join(REVIEW_DIR, 'social-history.json');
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

const COMMANDS: Record<string, () => Promise<void>> = { history: historyCommand };

const { positionals } = parseArgs({ allowPositionals: true });
const command = COMMANDS[positionals[0] ?? ''];
if (!command) {
  console.error(`Usage: npm run social -- <${Object.keys(COMMANDS).join(' | ')}>`);
  process.exit(1);
}
command().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
