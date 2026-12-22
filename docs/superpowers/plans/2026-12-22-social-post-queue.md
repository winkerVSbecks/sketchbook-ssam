# Social Post Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Changed 2026-12-22:** Varun chose the Typefully MCP over an API key. The API client (Task 2),
> `--send` (Task 4) and the button (Task 7) were dropped. See the revision note in the spec.

**Goal:** Review ~30 Claude-picked renders at a time and queue the approved ones to Varun's own X, Bluesky and Threads accounts, one a day.

**Architecture:** Pure rules (sessions, eligibility, dates) live in one module shared by the CLI and the Light Table. The CLI `scripts/social.ts` talks to Typefully; the review page only writes marks. Each JSON file has one writer process, so the page and the CLI never overwrite each other.

**Tech Stack:** TypeScript, tsx, React 19 on the existing Vite review server, sharp, `@ffmpeg-installer/ffmpeg`, native `fetch`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-22-social-post-queue-design.md`

## Global Constraints

- Account: social set id `101486`, username `winkerVSbecks`. Handles: X `winkerVSbecks`, Bluesky `varun.ca`, Threads `vvvrnv`. Any mismatch stops the run before an upload.
- Every draft enables exactly `x`, `bluesky`, `threads`; `linkedin`, `mastodon`, `substack` are `{ enabled: false }`. No flag, env var or config changes this.
- Post text is always `""`. Time is 12:00 America/Toronto, one a day, starting tomorrow.
- Nothing is uploaded or scheduled without `--send`. Files in `output/` are never modified.
- `TYPEFULLY_API_KEY` comes from `.env`; never print it. Tests never touch the network.
- Media limits. Video: H.264 yuv420p MP4, at most 1920px wide, 95 MB (Bluesky's 100 MB less margin), 0.5–180 s. Image: at most 5 MB. (Typefully help article 8717768 and Threads docs; Bluesky's duration limit was not found, so 180 s is our own cap.)
- Work on branch `social-post-queue`, in place. Never touch :5173 or :5180; check the page on :5190.
- Before each commit: `npm run test && npm run typecheck`, plus `npx tsc --noEmit -p archive-app` when `archive-app/` changed. Format only changed files. End commit messages with the session's attribution line.

## Review Focus

1. The run dies after Typefully creates a draft but before the state is saved: a rerun must not post twice (Task 4).
2. A clip was renamed or converted on upload, or an old post used another extension: still recognised as posted (Task 1).
3. Noon across a daylight-saving change stays noon in Toronto (Task 1).
4. An approved render was deleted from `output/` before queueing: skip it, say so, continue (Task 4).
5. `X` on a big series such as `nalee` would hide hundreds of renders: the page shows the count first, and it can be undone (Task 3).

## Files

| File                                          | Responsibility                                        |
| --------------------------------------------- | ----------------------------------------------------- |
| `archive-app/src/review/posts.ts`             | Shared types and pure rules                           |
| `archive-app/src/review/server/post-marks.ts` | Serialised writes of marks                            |
| `archive-app/src/review/posts-sheet.tsx`      | The `/posts` page                                     |
| `scripts/social/typefully.ts`                 | API client and account check                          |
| `scripts/social/media.ts`                     | Probe, convert, contact sheets                        |
| `scripts/social/run.ts`                       | History sync and queue, with injected dependencies    |
| `scripts/social.ts`                           | CLI: `history`, `candidates`, `batch`, `queue`        |
| `scripts/social-smoke.ts`                     | All tests, in the style of `output-sketches-smoke.ts` |
| `.claude/skills/pick-posts/SKILL.md`          | How Claude picks a batch                              |

State, all in `output/.review/`: `posts.json` (current batch, CLI), `post-marks.json` (page), `social-history.json` and `social-queue.json` (CLI). This splits the spec's single `social.json` so that each file has one writer.

---

### Task 1: Shared rules

**Files:** Create `archive-app/src/review/posts.ts`, `scripts/social-smoke.ts`

**Interfaces — Produces:**

```ts
export type Pick = { name: string; alt: string; group: Group };
export type Group = { kind: 'series' | 'session'; key: string };
export type Mark = { verdict: 'post' | 'no'; note: string; at: string };
export type PostMarks = { marks: Record<string, Mark>; rejected: Group[] };
export type Session = { key: string; names: string[] }; // key = first filename
export const stemOf: (name: string) => string; // stamp + hash if present, else the sanitised basename
export function sessionsOf(names: string[]): Session[]; // a gap over 45 min starts a new session
export function groupOf(name: string, sessions: Session[], files: AttributionFile['files']): Group;
export function eligible(
  names: string[],
  posted: Set<string>,
  marks: PostMarks,
  sessions: Session[],
  files: AttributionFile['files'],
): string[];
export function nextNoons(now: Date, takenDays: Set<string>, count: number): string[]; // ISO UTC
export function torontoDay(at: Date): string; // YYYY-MM-DD
```

`stemOf` uses the stamp from `parseName` in `model.ts`, keeping any sketch prefix. `posted` holds stems. `groupOf` uses `seriesKeyOf`, falling back to the session.

- [ ] **Step 1: Write failing tests**

```ts
test('stemOf ignores extension and unsafe characters', () => {
  assert.equal(stemOf('2026.12.20-09.06.43.mp4'), stemOf('2026.12.20-09.06.43.jpg'));
  assert.equal(stemOf('Frame 1.png'), stemOf('Frame-1.png'));
  assert.notEqual(stemOf('arcs-2026.01.01-10.00.00.png'), stemOf('2026.01.01-10.00.00.png'));
});
test('sessions split after 45 minutes and skip undated files', () => {
  const s = sessionsOf([
    '2026.01.01-10.00.00.png',
    '2026.01.01-10.45.00.png',
    '2026.01.01-11.30.01.png',
    'x.png',
  ]);
  assert.deepEqual(
    s.map((x) => x.names.length),
    [2, 1],
  );
});
test('eligible drops posted, marked and rejected groups', () => {
  // four single-file sessions a..d: a posted (as .jpg), b marked no, c in a rejected session
  assert.deepEqual(eligible([a, b, c, d], new Set([stemOf(aJpg)]), marks, sessions, {}), [d]);
});
test('a rejected series drops every session with that label', () => {
  assert.deepEqual(eligible([n1, n2, d], new Set(), rejectNalee, sessions, naleeFiles), [d]);
});
test('noons start tomorrow, skip taken days and survive DST', () => {
  assert.deepEqual(nextNoons(new Date('2027-03-12T15:00:00Z'), new Set(['2027-03-14']), 2), [
    '2027-03-13T17:00:00.000Z',
    '2027-03-15T16:00:00.000Z',
  ]);
});
```

- [ ] **Step 2:** Run `npx tsx scripts/social-smoke.ts`. Expected: fails, `posts.ts` not found.
- [ ] **Step 3:** Implement the interface. Get the Toronto offset from `Intl.DateTimeFormat` with `timeZone: 'America/Toronto'`.
- [ ] **Step 4:** Run the suite again. Expected: `5 tests passed`.
- [ ] **Step 5:** Commit `feat(social): rules for picking and dating posts`.

### Task 2: Typefully client and posting history

**Files:** Create `scripts/social/typefully.ts`, `scripts/social/run.ts`, `scripts/social.ts`. Modify `package.json` (`"social": "tsx scripts/social.ts"`), `scripts/social-smoke.ts`

**Interfaces — Produces:**

```ts
export type DraftSummary = {
  id: number;
  title: string | null;
  status: string;
  scheduledDate: string | null;
};
export type Typefully = {
  assertAccount(): Promise<void>;
  listDrafts(status: 'published' | 'scheduled' | 'planned'): Promise<DraftSummary[]>; // all pages, limit 50
  draftMedia(id: number): Promise<string[]>; // unique media ids over every platform and post
  mediaInfo(id: string): Promise<{ fileName: string; status: string; error: string | null }>;
  upload(path: string, fileName: string, alt: string): Promise<string>; // resolves once status is ready
  schedule(mediaId: string, title: string, publishAt: string): Promise<number>; // draft id
};
export function makeTypefully(
  key: string,
  fetchFn?: typeof fetch,
  sleep?: (ms: number) => Promise<void>,
): Typefully;
export type History = { drafts: Record<string, string[]> }; // draft id → filenames
export function syncHistory(
  api: Typefully,
  stored: History,
  save: (h: History) => void,
): Promise<History>;
```

Base URL `https://api.typefully.com/v2/social-sets/101486`, Bearer auth. The presigned `PUT` sends raw bytes with **no** headers, or S3 returns 403. On 429, wait until the `X-RateLimit-*-Reset` header for the exhausted limit (60 s if missing), at most 5 tries. Confirm that header's format on the first live call. Never retry `schedule` on a network error or 5xx: Task 4 reconciles it.

- [ ] **Step 1: Write failing tests** against a fake `fetch` that records requests:

```ts
test('schedule targets only the three allowed platforms', async () => {
  await api.schedule('m1', '2026.12.20-09.06.43.mp4', '2027-01-02T17:00:00.000Z');
  const { platforms, publish_at, draft_title } = lastBody();
  const enabled = Object.keys(platforms).filter((k) => platforms[k].enabled).sort();
  assert.deepEqual(enabled, ['bluesky', 'threads', 'x']);
  for (const k of enabled) assert.deepEqual(platforms[k].posts, [{ text: '', media_ids: ['m1'] }]);
  for (const k of ['linkedin', 'mastodon', 'substack']) assert.deepEqual(platforms[k], { enabled: false });
  assert.equal(publish_at, '2027-01-02T17:00:00.000Z');
  assert.equal(draft_title, '2026.12.20-09.06.43.mp4');
});
test('assertAccount rejects any wrong username or handle', async () => {
  for (const bad of [wrongUsername, wrongX, wrongBluesky, wrongThreads, missingThreads])
    await assert.rejects(clientFor(bad).assertAccount(), /winkerVSbecks|varun\.ca|vvvrnv/);
});
test('upload PUTs without headers and waits for ready', ...); // processing, then ready → resolves 'm1'; failed → rejects with error_reason
test('a 429 waits and retries; a 500 on schedule is not retried', ...); // request counts 2 and 1
test('history is incremental and saved as it goes', ...); // two drafts, second run fetches 0; a failure on draft 2 leaves draft 1 saved
```

- [ ] **Step 2:** Run the suite. Expected: the new tests fail.
- [ ] **Step 3:** Implement the client, `syncHistory` and `npm run social -- history`. With no key, exit 1 with `TYPEFULLY_API_KEY not set. Create one in Typefully → Settings → API and add it to .env`. The command prints posts read, files matched in `output/`, and how many of the 23 `post` answers in `post-test.json` were already posted.
- [ ] **Step 4:** Run the suite. Expected: all pass.
- [ ] **Step 5:** Commit `feat(social): read posting history from Typefully`.
- [ ] **Step 6: Needs Varun:** they add `TYPEFULLY_API_KEY` to `.env`. Then run `npm run social -- history` (read-only) and report the numbers.

### Task 3: Review page

**Files:** Create `archive-app/src/review/server/post-marks.ts`, `archive-app/src/review/posts-sheet.tsx`. Modify `server/plugin.ts`, `app.tsx` (route `/posts` beside `/pilot`), `review.css`, `scripts/social-smoke.ts`

**Interfaces — Produces:**

```ts
export function readPostMarks(path: string): Promise<PostMarks | null>; // missing → empty, malformed → null
export function setMark(path: string, name: string, mark: Mark | null): Promise<boolean>;
export function setRejected(path: string, group: Group, rejected: boolean): Promise<boolean>;
```

Routes: `GET /api/posts` → `{ picks: Pick[], marks: PostMarks, groupSizes: Record<string, number> }`; `POST /api/post-marks` `{ name, verdict: 'post' | 'no' | null, note }`; `POST /api/post-rejects` `{ group, rejected }`. Follow `pilot-truth.ts` for queued, atomic writes and refusal to overwrite a malformed file.

- [ ] **Step 1: Write failing tests**

```ts
test('twenty concurrent marks all land', ...); // Object.keys(marks).length === 20
test('rejecting is idempotent and can be undone', ...); // twice → length 1; undo → length 0
test('a malformed marks file is never overwritten', ...); // returns false, bytes unchanged
```

- [ ] **Step 2:** Run the suite. Expected: the new tests fail.
- [ ] **Step 3:** Implement storage and routes. Reject names failing `safeOutputPath` and names not in the batch with 400.
- [ ] **Step 4:** Build the page: one render at a time, videos muted, looping and autoplaying, alt text underneath, optional reason box. Keys: `P` post, `N` no, `X` reject group, `←`/`→` move, ignored while typing. The `X` button reads `Reject all of nalee (212 renders)`; once rejected it reads `Undo`. `X` also marks the current render `no`. The end screen is a grid of all picks with their verdicts. Reuse the Light Table's styles.
- [ ] **Step 5:** Run the suite and both typechecks. Expected: pass.
- [ ] **Step 6:** Serve on :5190 (`npm run review -w archive-app -- --port 5190 --strictPort --open false`) with a temporary three-item batch. Check marking, notes, reject and undo, reload, and the empty state. Restore any state files that existed before; stop only this server.
- [ ] **Step 7:** Commit `feat(review): /posts page for marking post candidates`.

### Task 4: Media conversion and queue

**Files:** Create `scripts/social/media.ts`. Modify `scripts/social/run.ts`, `scripts/social.ts`, `scripts/social-smoke.ts`

**Interfaces — Consumes:** `Typefully`, `nextNoons`, `stemOf`, `PostMarks`. **Produces:**

```ts
export function probe(
  path: string,
): Promise<{ codec: string; pixFmt: string; width: number; seconds: number }>; // parses `ffmpeg -i`; no ffprobe
export function prepare(path: string, tmpDir: string): Promise<{ path: string; fileName: string }>; // original path if within limits
export type QueueEntry = {
  name: string;
  state: 'uploaded' | 'scheduling' | 'scheduled';
  mediaId: string;
  publishAt?: string;
  draftId?: number;
};
export type QueueDeps = {
  api: Typefully;
  prepare: typeof prepare;
  exists(name: string): boolean;
  save(q: QueueEntry[]): void;
  now: Date;
  log(s: string): void;
};
export function planQueue(
  marks: PostMarks,
  posted: Set<string>,
  queue: QueueEntry[],
  taken: Set<string>,
  now: Date,
): { name: string; publishAt: string }[];
export function sendQueue(
  deps: QueueDeps,
  marks: PostMarks,
  posted: Set<string>,
  queue: QueueEntry[],
  alts: Record<string, string>,
  limit?: number,
): Promise<QueueEntry[]>;
```

Order for each render: prepare, upload, save `uploaded`, save `scheduling`, schedule, save `scheduled`. On start, an entry in `scheduling` is matched against scheduled, planned and published drafts by `draft_title`: if found, adopt its id; if not, schedule it with the stored `mediaId`. Entries go out in the order they were marked. Videos re-encode at `min(10 Mbps, 90 MB / duration)`; images over 5 MB become JPEG quality 92, at most 2160px, keeping the ICC profile.

- [ ] **Step 1: Write failing tests**

```ts
test('one a day, skipping days with scheduled or planned posts', ...); // exact ISO dates
test('posted, queued and no-marked renders are not planned', ...);
test('account check fails → no upload and no schedule call', ...);
test('crash after the draft was created does not post twice', async () => {
  // fake api: schedule() stores the draft, then throws once
  await assert.rejects(sendQueue(...));
  await sendQueue(...); // rerun with the saved state
  assert.equal(fake.drafts.length, 1);
});
test('a missing file is logged and skipped; the next one is still scheduled', ...);
test('--limit 1 schedules exactly one', ...);
test('prepare leaves a small H.264 clip alone and shrinks a 2160px one', ...); // 1 s ffmpeg testsrc clips; width 1920, source bytes unchanged
test('a clip over 180 s is refused with its name in the message', ...); // logged and skipped by sendQueue
```

- [ ] **Step 2:** Run the suite. Expected: the new tests fail.
- [ ] **Step 3:** Implement. `npm run social -- queue` syncs history, then prints each render, its date and `X, Bluesky, Threads`, and ends `Dry run. Add --send to schedule.` `--send` and `--limit N` are its only flags. Hold a `proper-lockfile` lock on `social-queue.json` while sending.
- [ ] **Step 4:** Run the suite. Expected: all pass, with the generated clips keeping it under a minute.
- [ ] **Step 5:** Commit `feat(social): queue approved renders to Typefully`.

### Task 5: Picking skill and docs

**Files:** Create `.claude/skills/pick-posts/SKILL.md`. Modify `scripts/social/media.ts`, `scripts/social.ts`, `scripts/social-smoke.ts`, `AGENTS.md`

**Interfaces — Produces:** `npm run social -- candidates [--count 200]` writes numbered contact sheets and `candidates.json` to `output/.review/candidates/`, with videos shown at 10, 50 and 90%. It takes at most two renders per session (last export, last video), spread evenly over time. `npm run social -- batch <file>` validates `{ name, alt }[]` and writes `posts.json`; it refuses to replace a batch with unmarked picks unless given `--replace`.

- [ ] **Step 1: Write failing tests**

```ts
test('candidates take at most two per session and only eligible files', ...);
test('batch rejects unknown, ineligible and duplicate names and empty alt text', ...); // message lists each
test('batch refuses to replace an unfinished batch', ...);
```

- [ ] **Step 2:** Run the suite. Expected: the new tests fail.
- [ ] **Step 3:** Implement both commands. Run the suite. Expected: pass.
- [ ] **Step 4:** Write the skill: run `history`, then `candidates`; look at a sample of past posts and past no's with their reasons; view every sheet; choose ~30 with at most two per group; judge the system first, then the palette; do not use stars or density; skip blank or broken renders and one-offs made for a site or talk; write one factual sentence of alt text each; run `batch`; tell Varun to open `/posts`. **It never runs `queue --send`** unless they ask for it in that conversation.
- [ ] **Step 5:** Add a short `Social posts` section and a skill-table row to `AGENTS.md`, including that `--send` publishes publicly and must never run unasked.
- [ ] **Step 6:** Commit `feat(social): pick-posts skill and docs`.

### Task 6: First real batch (with Varun)

- [ ] **Step 1:** Copy the 23 `post` and 7 `no` answers from `post-test.json` into `post-marks.json`, with their notes, after checking it holds no marks. Write alt text for the 23.
- [ ] **Step 2:** Run `npm run social -- queue` and show Varun the list, including any dropped as already posted.
- [ ] **Step 3: Needs Varun's yes:** run `npm run social -- queue --send --limit 1`. He opens that post in Typefully and checks the image, the date and the three accounts.
- [ ] **Step 4: Needs Varun's yes:** run `npm run social -- queue --send` for the rest, then read the scheduled drafts back and confirm there is one a day on the three platforms.

### Task 7: Schedule button and weekly picks

Replaces the public `--send` step for normal use. Build after Task 6 has gone through.

**Files:** Modify `scripts/social.ts`, `scripts/social-smoke.ts`, `archive-app/src/review/server/plugin.ts`, `archive-app/src/review/posts-sheet.tsx`, `.claude/skills/pick-posts/SKILL.md`, `AGENTS.md`

**Interfaces — Produces:** `GET /api/post-queue` returns the dry-run plan and a one-time `token` for that exact list. `POST /api/post-queue` `{ token }` spawns the queue CLI with `--send` and streams its log. A token expires after 10 minutes and once used. From here on, `queue --send` refuses to run unless the page's server started it.

- [ ] **Step 1: Write failing tests**

```ts
test('send without a token, or with a used, expired or stale one, is refused', ...); // 403, nothing spawned
test('a mark changed after the list was shown makes the token stale', ...);
test('queue --send outside the page exits 1 and makes no request', ...);
```

- [ ] **Step 2:** Run the suite. Expected: the new tests fail.
- [ ] **Step 3:** Implement. The end screen gets `Schedule approved posts`, which lists each render, its date and `X, Bluesky, Threads`, then a second `Schedule N posts` button.
- [ ] **Step 4:** Run the suite and both typechecks, then check the flow on :5190 with a fake Typefully. Commit `feat(review): schedule approved posts from the page`.
- [ ] **Step 5:** The weekly picker is the Claude desktop task `sketch-post-batch` (Sundays, about 9:06), created 2026-12-22. Until this plan is built it only reports that there is nothing to run. Check its prompt still matches the final commands, then ask Varun to press "Run now" once and approve its tools.
