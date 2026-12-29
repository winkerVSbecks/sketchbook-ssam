---
name: queue-posts
description: >
  Schedules the renders Varun approved at /posts in the Companion to X, Bluesky and
  Threads through the Typefully MCP, one a day at noon Toronto. Use only when the
  user asks to "schedule the approved posts", "queue my posts", "send the batch to
  Typefully", or similar. Publishes to public accounts, so it always asks first.
---

# queue-posts

## Limits

- **Account:** social set `101486` only. The same login can post to Chromatic and Storybook. Never use another id.
- **Platforms:** X, Bluesky and Threads only.
- **Ask first:** show the exact list and wait for a yes in this conversation before the first upload. A yes covers that list only. A scheduled task never gets that yes, so it never runs this skill.
- Never use `publish_at: "now"`, and never edit or delete drafts this skill did not create.

## Steps

1. **Account.** Call `get_social_set_details` for `101486`. The username must be `winkerVSbecks`, X `winkerVSbecks`, Bluesky `varun.ca` and Threads `vvvrnv`. If anything differs, stop and say what.

2. **Read Typefully.** Call `list_drafts` with `limit: 50` for each status: `scheduled`, `planned`, `publishing`, `error`, and `published` (with `order_by: -published_at`). Get every page of the first four. For `published`, go back past the date of the oldest approved render. Large pages are saved to files for you; save any page that comes back inline to a file yourself, unchanged. The commands below take all these files together as `<pages>`.

3. **Repeats.** Run `npm run social -- nearby <pages>`. For each id it prints, call `get_draft`, then `get_media_status` for each media id, and write `<post id> <filename>` lines (`<post id> NONE` for a post without media) to a temporary file. For more than about 15 ids, give the lookups to subagents on a small model, limited to those two read-only tools. Then run `npm run social -- posted <files>`.

4. **Prepare.** Run `npm run social -- queue <pages> --prepare`. It records posts left over from an interrupted run, skips days that are taken, converts files that are too large, and writes `output/.review/outbox/outbox.json`.

5. **Ask.** Show every entry in `outbox.json` with its date and the three accounts, and pass on everything the command said was left out or is no longer approved. Ask for a yes. Do not run `queue --prepare` again after the yes: it would rebuild the list. If the list has to change, or the first date has passed, prepare again and ask again.

6. **Send.** Uploads can run together; create each post only once its file is ready. For each entry in `outbox.json`:
   1. `create_media_upload` with `file_name` and `alt_text`.
   2. Upload the file at `path` with `curl -sS -f -T <path> '<upload_url>'`. Add no headers, or the upload is refused.
   3. `get_media_status` until `ready`. If it is `failed`, skip that render and report it.
   4. `create_draft` with `draft_title` set to `name`, `publish_at` set to `publishAt`, and `x`, `bluesky` and `threads` each `{ enabled: true, posts: [{ text: "", media_ids: [id] }] }`. Leave out every other platform.
   5. `npm run social -- sent <name> <draft id> <publishAt>`.

   If `create_draft` fails or times out, do not repeat it. Look for the title in the scheduled drafts first.

7. **Check.** List the scheduled drafts with `limit: 50`, every page, and confirm one a day, on the three platforms, matching the plan. Report what was scheduled and anything skipped, and that the queue shows at `/posts#queue` in the Companion. Then delete `output/.review/outbox/`.
