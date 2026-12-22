# Social post queue: batch review into Typefully

Status: approved 2026-12-22, with the destination rule below

## Intent

Publish good renders from `output/` regularly without Varun digging through ~7,600 files, and without
anything going out that they haven't seen.

- **Goals:** a batch of ~30 picks takes a few minutes to mark; approved renders publish one a day.
- **Non-goals:** captions, LinkedIn, posting without review, replacing their own ad-hoc posts.
- **Anti-goals:** reposting something already posted; posting to the Chromatic or Storybook accounts.

## What we know

- Test, 2026-12-22: they would post 23 of 30 picks. The no's were about the system or the palette.
  Light Table stars and visual density did not predict their answers.
- Of their 25 most recent Typefully posts, 22 have no text (1 or more images, or a video). All 25 went
  to X, Threads and Bluesky; one also went to LinkedIn.
- Typefully keeps uploaded filenames, checked on two recent posts, so history maps back to `output/`.
- The login can also reach the Chromatic and Storybook social sets.
- Typefully's queue has 3–4 slots a day, including 1am and 5am, so "next free slot" is not one a day.

## Approaches

1. **Batch review (picked by Varun).** Nothing goes out unseen; costs minutes per batch.
2. Daily drafts in Typefully: no batches, but a daily chore and a poorer record of why they said no.
3. Fully automatic: no effort, but about one post in four would be one they dislike.

## Revision, 2026-12-22: MCP only

Varun chose the Typefully MCP over an API key. This replaces what the design below says about
history, sending, access and safety:

- No script talks to Typefully. Claude reads and schedules through the MCP, following the
  `queue-posts` skill, after a yes to the exact list. There is no button on `/posts`.
- The account and platform limits are now rules in that skill, not an allowlist in code.
- Past posts are checked only when made within 7 days of an approved render, because reading all of
  them takes over 1,000 calls. A render first posted later than that could be posted again.

## Design

1. **History.** `npm run social -- history` reads published and scheduled posts and stores their
   filenames in `output/.review/social.json`. Incremental after the first run.
2. **Pick.** A `pick-posts` skill has Claude choose ~30: group renders by session, drop anything
   posted, already marked, or from a rejected sketch, then look at the images. Videos are judged on
   several frames, not the first. Past posts and past no's are the taste reference.
3. **Review.** A `/posts` page on the Light Table, like `/pilot`: `P` post, `N` no with an optional
   reason, `X` reject the whole sketch. Where a render has no sketch label, `X` covers its session.
4. **Queue.** `npm run social -- queue` prints what would be posted and when. Adding `--send` uploads
   and schedules it: 12:00 Toronto, one a day, skipping days that already have a scheduled post. No
   text. X, Threads and Bluesky. Oversized videos are re-encoded; originals are never modified.

**Destinations (Varun's rule):** only their own Typefully account, and only X (@winkerVSbecks), Bluesky
(@varun.ca) and Threads (@vvvrnv). These three are an allowlist in code, with no flag or config to
widen it; every other platform is sent as disabled. All three handles are checked before every send,
and any mismatch stops the run.

**Safety:** the social set id (101486, winkerVSbecks) is fixed in code and its username is checked
before every send. Each render's state is saved after each step so a rerun cannot double-post.
Never sent without `--send`.

**Access:** the script uses `TYPEFULLY_API_KEY` in `.env`. Varun creates the key and adds it himself.

**Tests:** a Node smoke suite with a fake Typefully covers dedupe, date allocation, the account check
and resuming after a failure. The first real run schedules one post, which they check before the rest.

## Builder's calls

- The 23 approved renders become the first batch, minus any the history shows were already posted.
- Alt text: a short factual description written by Claude at pick time, shown on the review page.
- Per-platform video limits are to be confirmed before writing the re-encode step.
