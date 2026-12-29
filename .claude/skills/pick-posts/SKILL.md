---
name: pick-posts
description: >
  Picks about 30 renders from output/ for Varun to review before they are posted
  to X, Bluesky and Threads. Use when the user says "pick some renders to post",
  "make a new post batch", "what should I post", "refill the post queue", or when
  the weekly sketch-post-batch task runs. Prepares a batch only; it never posts.
---

# pick-posts

Prepare a batch of renders for Varun to mark at `/posts` in the Companion.

**Never upload, create or schedule anything in Typefully as part of this skill.** Scheduling is the `queue-posts` skill, and only when Varun asks for it in the current conversation.

## Steps

1. **History.** `output/.review/social-history.json` holds the filenames of past posts looked up so far, and `candidates` leaves those out. Past posts are only looked up near approved renders, so a candidate may still have been posted before. The `queue-posts` skill checks again before anything is scheduled.

2. **Taste.** Before looking at candidates, look at:
   - about 12 renders already posted: names are in `output/.review/social-history.json`, files in `output/`
   - every render marked `no` in `output/.review/post-marks.json` and `output/.review/post-test.json`, with its note

3. **Candidates.** Run `npm run social -- candidates`. It writes numbered sheets and `candidates.json` (number, name, group) to `output/.review/candidates/`. Videos show three frames, at 10, 50 and 90%.

4. **Look at every sheet.** Open the full render whenever a tile is too small to judge.

5. **Choose about 30**, with at most two from one group. Fewer is fine when fewer are good enough.
   - Judge the system first: is there a clear idea that the whole image follows? Then the palette.
   - Do not use keeper stars or how dense an image is. Neither predicted the answers so far.
   - Leave out blank or broken renders, near-duplicates, and one-offs made for a website or talk.
   - Mix stills and videos, and older and newer work.

6. **Alt text.** Write one factual sentence for each: what is visible, with its colours. No title, mood or opinion.

7. **Save.** Write a JSON list of `{ "name", "alt" }` to a temporary file and run `npm run social -- batch <file>`. It names every pick it cannot use; fix those and run it again. If it says the current batch still has unmarked renders, stop and tell Varun how many. Use `--replace` only if asked to.

8. **Report.** Say how many stills and videos are ready, and that to review them, run `npm run companion` (unless it is already running) and open `http://localhost:5180/posts`. Say that nothing has been posted.
