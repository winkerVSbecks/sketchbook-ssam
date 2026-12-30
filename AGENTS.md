# Sketchbook-SSAM

A generative art sketchbook built on [ssam](https://github.com/cdaein/ssam).
The sections down to [Archive](#archive) are the contract — what you must do.
Everything from there on is reference: what the tools are and where things live.

## Commands

- Run a sketch: `VITE_SKETCH="sketches/<sketch_path>" npm run dev`
- Build: `npm run build`
- Preview: `npm run preview`
- Browse, review and plan the work: `npm run companion` (the [Companion](#companion-the-one-local-app), :5180)
- Verify: `npm run test && npm run typecheck`
- Format: `npm run format -- <files you changed>`

## Verify before every commit

```sh
npm run test && npm run typecheck
```

That is the whole ritual. `npm run test` (`scripts/run-smoke-suites.ts`) runs
every Node smoke suite in `scripts/` — discovered by filename as
`scripts/*smoke*.ts`, so a new suite needs no registration — and prints a
per-suite table. `npm run typecheck` is `tsc --noEmit` on the whole tree and is
expected to be green. Never hand-roll a list of suites and never grep `tsc`
output for "your" files — if either command is red, the tree is red.

`npm run cloud:smoke` (`scripts/cloud-render-smoke.ts`) is the one suite kept
out of `test`: it needs Playwright + Chromium and spawns the detached Vite on
:6173. Run it when you touch `scripts/cloud-render.ts`, `scripts/vite-runner.ts`
or the archive renderer.

## Commit each unit as soon as it verifies

The moment a logical unit passes the pair above, commit it. Do not batch
several units into one commit and do not hold verified work for a final
sweep: verified-but-uncommitted work is lost when a session is killed.

## Rendering has side effects outside the working tree

`npm run archive`, `npm run cloud:render` and the Companion's Play buttons
all spawn a **detached** Vite dev server on **:6173** (`scripts/vite-runner.ts`)
and write `.cloud-render/vite.pid` (plus `vite.log`). That server outlives the
command that started it.

- **:5173 belongs to the human's `npm run dev`. Never start, stop, probe or
  kill anything on it.**
- **:5180 is the Companion, and usually the human's too. :5190 and :5191 often
  are as well.** Preview your own changes to it on :5193 or higher, as
  [Companion](#companion-the-one-local-app) shows, and never signal a process
  you did not start.
- The runner only ever signals a process it recorded in
  `.cloud-render/vite.pid`. If :6173 is held by anything else it refuses and
  says so — do not "free the port" yourself.
- `npm run cloud:stop` is the cleanup. Run it when you are done rendering.

## Format with the repo config

```sh
npm run format -- <files you changed>
```

Prettier reads the repo `.prettierrc` (single quotes, semicolons, width 100,
trailing commas). Never run Prettier with its defaults and never reformat
files you did not change. `src/sketches` is ignored on purpose: sketches are
formatted by hand.

## Sketch work goes through the skills

After any code change to a sketch, use the `verify-sketch` skill (LSP
diagnostics + render a frame via `/export`) — not Playwright, not a manually
invented curl/browser flow. It is proactive: invoke it after `implement-sketch`,
`clrs`, `fork-sketch`, `create-sketch`, or any other edit that changes visual
output, without waiting to be asked.

The entries in `.claude/skills/` are the source of truth for their flows.
Follow them instead of reconstructing the steps:

| Skill               | Use it when                                                      |
| ------------------- | ---------------------------------------------------------------- |
| `verify-sketch`     | after any change to a sketch — diagnostics plus a rendered frame |
| `render-sketch`     | you need to see what a running sketch looks like                 |
| `create-sketch`     | a new plain ssam sketch                                          |
| `create-ui-sketch`  | a new sketch on the canvas-UI shell (`src/ui`)                   |
| `create-tui-sketch` | a new sketch on the terminal desktop (`src/tui`)                 |
| `fork-sketch`       | a variant of an existing sketch                                  |
| `implement-sketch`  | turning an idea into code in an existing sketch                  |
| `atlas-synthesis`   | the Atlas data is behind the archive: tag, threads, insights     |
| `pick-posts`        | choosing renders for Varun to review before they are posted      |
| `queue-posts`       | scheduling the renders Varun approved, through Typefully         |

## Archive

- `npm run archive` — incremental: renders only sketches whose last git commit changed (or new ones), uploads PNGs to Cloudinary and records them in `archive-app/archive.json` (tracked), which the Companion reads. There is no public site: Works is where the archive is browsed.
- `npm run archive:force` — re-render and re-upload every sketch.
- `npm run archive -- --only <pattern>` — restrict to sketches whose id contains the pattern or starts with it as a folder prefix (`--only sketches/canvas-ui`, `--only canvas-ui`).
- `npm run archive -- --dry-run` — print the plan without rendering.
- A sketch whose opening shows too little gets a time in `src/stills.ts`, in seconds. The archive and the gallery both play it to there, faster than real time, and hold it. Then re-render it with `--only <id> --force`.
- Requires `.env` at repo root with `CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>`.
- Rendering runs its own detached Vite on :6173 — see [Rendering has side effects outside the working tree](#rendering-has-side-effects-outside-the-working-tree).

## Output attribution (`tag:output`)

- `npm run tag:output` — incremental: labels each `output/` file with the sketch series that rendered it (git history shortlist, then TypeSafe's Jev picks from the archive renders) into `output/.review/sketches.json`. Renders, Series pages and the Desk read it. Skips stored files except `error` ones; exports younger than 3 days and videos without a thumbnail wait for a later run.
- Requires `TYPESAFE_API_KEY=<key>` in the repo-root `.env`. Calls a paid API: never run it (or `--pilot N`) without being asked.
- Flags: `--threshold 0.x` and `--threshold-year YYYY=0.x` (stored; the run refuses without one), `--rethreshold` (re-apply to stored answers, no API), `--force` (re-tag everything), `--limit N`, `--pilot N` (scored sample into `pilot-*.json`, never `sketches.json`), `--pilot-report` (re-print it, no API).
- Pilot workflow: `--pilot N`, hand-label at `/renders/pilot` in the Companion, `--pilot-report`, look at `/renders?pilot=<t>`, then the full run with the chosen `--threshold`.

## Companion (the one local app)

`npm run companion` starts one local-only server on **:5180** with every view of the work. It replaced the Light Table, the Atlas and the public archive site. `npm run review` and `npm run atlas` are aliases that open it at `/renders` and `/works`; old `/pilot`, `/?pilot=<t>` and `/#…` links redirect.

| Place     | Address        | What it is                                                                                |
| --------- | -------------- | ----------------------------------------------------------------------------------------- |
| Desk      | `/`            | what is new since the last visit, what has gone stale, the next posts, a year of activity |
| Renders   | `/renders`     | keyboard-first review of everything in `output/`                                          |
| Works     | `/works`       | card catalogue of every archived sketch                                                   |
| Series    | `/series/<id>` | one series end to end; reached from Renders, Works, Posts and search (`/series/nalee`)    |
| Posts     | `/posts`       | the batch to mark, the queue (`/posts#queue`) and what went out (`/posts#history`)        |
| Galleries | `/galleries`   | named sets of sketches from `galleries.json`                                              |

- **Keys everywhere:** `/` or `⌘K` searches places, series, sketches and days (on Works `/` searches the catalogue, so use `⌘K`); `g` then `d` `r` `w` `p` `l` jumps to Desk, Renders, Works, Posts or Galleries; `?` lists every key, the current place's first. A place lists its own keys with `usePlaceKeys` (`archive-app/src/app/keys.ts`) and never draws its own sheet.
- **It shows and copies pipeline commands; it never runs them.** No page may render an archive, upload, call a paid API or schedule a post. Keep it that way. Play is the one thing it starts: the sketch server on :6173.
- **To preview a change on another port**, run this from `archive-app/`: `BROWSER=none npx vite --config vite.companion.config.ts --port 5193 --strictPort`. `npm run companion -- --port <n>` does **not** pass the port on, and starts on :5180.
- Source, under `archive-app/src/`: `app/` (masthead, router, search, keys; `routes.tsx` is the route table), one folder per place (`desk/`, `review/` is Renders, `atlas/` is Works, `series/`, `posts/`, `galleries/`), `data/` (the joined model behind `/api/status` and `/api/series/<id>`), `runner/` (Play), `system/` (the design system; style guide at `/styleguide`, rules in `DESIGN.md`). The server is `archive-app/vite.companion.config.ts`: dev server only, never built or deployed.
- After changing it, also run `npx tsc -p archive-app`: the root `typecheck` covers only `src/` and what it imports. Tests are `scripts/companion-*-smoke.ts` and `scripts/galleries-smoke.ts`, under `npm run test`.
- Opening the Desk or marking anything writes to the real `output/.review/`. When testing in a browser, intercept the writes (every `POST` to `/api/`).

### Desk

- Counts new renders since the last visit, and says in one line each what is behind: sketches to archive, the Atlas, series labels, the post queue. Each stale item has the command that fixes it, to copy.
- The last visit is kept in `output/.review/desk-visit.json`. Loads less than an hour apart are one visit. Deleting it only restarts the count.

### Renders

- Loupe plus `g` contact sheet; `s` stars keepers, `S` filters to them; `v` groups by day or by series (labels from `sketches.json`), `n` sorts the series ledger. `/renders?by=series` opens on the ledger.
- By day, a labelled render shows its series next to its filename, as a link to the series page; `e` opens it too, from the loupe or the sheet. An unlabelled render shows nothing there, and `e` does nothing.
- Select several on the contact sheet: drag a rectangle over them (hold `⇧` as the drag starts to add to the selection), `⌘` click or `⇧` click adds or removes one, `⇧` + arrows extends it. `s`, or the button in the bar, then stars them all, or un-stars them if every one is starred. `esc` goes back and forth between the sheet and the loupe on the current render, but with a selection the first press only clears it; a plain click, or moving to another day, clears it too. `u` goes from a series back to the ledger. In the sheet, change day with `[` and `]`: `⇧←` and `⇧→` do that only in the loupe.
- `/renders/pilot` hand-labels the attribution pilot; `/renders?pilot=<t>` shows the stored pilot answers labelled at threshold `t` instead of `sketches.json`.
- State in `output/.review/` (gitignored with `output/`): thumbnails and `keepers.json`. Thumbnails prewarm on server start (sharp for images, repo ffmpeg for video first-frames).

### Works

- Three fixed columns, no pan or zoom. The ledger (left) holds a sketches-per-month histogram, clusters and colour systems with count bars (a pick fills its share on the other lists), and folded threads and insights. One pick at a time sets the centre, grouped by cluster, series, month, colour system or year (`1`–`5`), as Sheet or Plates (`p`). Selecting a sketch opens the drawer (right): Play, add to a gallery, its series, tags, the run command, kin across series, its thread and its colour system. Arrows move the selection, `esc` steps back, and the view lives in the URL hash.
- Data: `archive-app/atlas.json` (tracked), from the pipeline in `scripts/atlas/`. Per-sketch code + vision records are agent-generated (tagging contracts in `scripts/atlas/tagging/`), color metrics are computed by `visual-metrics.ts`, `color-systems.ts` reads which `src/colors` system each sketch imports (and samples swatches per system), and `assemble.ts` deterministically rebuilds `atlas.json` (similarity edges, tag counts). After archiving new sketches, refresh it with the `atlas-synthesis` skill (`npx tsx scripts/atlas/synthesis.ts status` shows what is stale); see `scripts/atlas/README.md`.

### Series

- One series whole: its archived plates, every render by day with the keepers, kin, threads, colour systems, post history and the run command. Renders appear once `tag:output` has labelled them.
- Plate numbers (`P0446`) and series numbers (`S012`) are counted by first commit date, so they can shift when an old sketch is archived late. Never store one as an id.

### Galleries (`galleries.json`)

A tracked file at the repo root holds named, ordered sets of sketches. Edit it at `/galleries`, with "Add to gallery" in the Works drawer or on a Series page (which adds its latest sketch), or by hand; Varun commits it.

```json
{
  "galleries": [
    {
      "id": "january",
      "title": "January",
      "note": "optional, private",
      "entries": [
        {
          "path": "sketches/jali/hankin",
          "date": "2027-01-03",
          "note": "optional, private",
          "caption": "optional, text to reuse when posting"
        }
      ]
    }
  ]
}
```

- `id` is lower-case letters, digits and hyphens. `path` is a sketch, a folder (the sketches directly in it) or a standalone page (`/found-compositions/`), at most once per gallery. The shape and its checks are in `archive-app/src/galleries/model.ts`.
- `gallery.html?set=<id>` on the root dev server opens a set: `npm run dev -- --open "/gallery.html?set=january"`. Each sketch draws its first frame and stops (or the moment set for it in `src/stills.ts`); click its label to see it move. `VITE_GALLERY` (a comma-separated list of paths) still works for a one-off set.
- Both ways of editing are safe together: the app re-reads the file before every write, asks when a text changed underneath it, and refuses to write to a file it cannot read. After a hand edit, `npm run format -- galleries.json`.
- A renamed or deleted sketch shows as missing. Correct its path by hand.
- Captions are stored and copied only. Nothing here posts.

## Social posts

- **Scheduling publishes to Varun's public accounts. Only the `queue-posts` skill does it, through the Typefully MCP, and only after Varun says yes to the exact list in the current conversation.** Only social set `101486` (winkerVSbecks), and only X, Bluesky and Threads. The same login reaches work accounts: never use them.
- Flow: `pick-posts` saves a batch, Varun marks it at `/posts` in the Companion, then `queue-posts` schedules what was approved, one a day at noon Toronto.
- `npm run social -- <command>` never touches the network: `nearby` and `posted` (find repeats), `candidates` and `batch` (pick), `queue` (plan, and convert files with `--prepare`), `sent` (record). Usage is at the top of `scripts/social.ts`.
- State lives in `output/.review/`: `posts.json`, `post-marks.json`, `post-alts.json`, `social-history.json`, `social-queue.json`, `outbox/`.
- `/posts` also shows the queue as a calendar and what was sent, from those files alone: an edit made in Typefully does not show there.

## Raycast (the Companion from the launcher)

- `raycast/toggle-companion.sh` starts the Companion (:5180), or stops it if Raycast started it, through `_service.sh`, which only signals process groups it recorded in `.raycast/`. `sketchbook-status.sh` shows whether it is up.
- `raycast/extension/` — a private Raycast widget over the same scripts, with its own `node_modules` (not a workspace): a power row, then Desk, Renders, Works, Posts and Galleries, which start the server if it is off. `npm install && npm run dev` there loads it into Raycast; `npm run build` type-checks it. `src/services.ts` is covered by `scripts/raycast-widget-smoke.ts`; its port must match the script, and its places the masthead's (`archive-app/src/app/routes.tsx`). Keep at least one command in the manifest: the widget did not show in Manage Widgets until `stop-all` was added.
- Stop All also stops a leftover Archive Site, Light Table or Atlas that the old scripts recorded.

## Canvas UI (sketch chrome)

- `src/ui/` — dependency-free canvas controls in "The Flat File" aesthetic: grid rulers with world-coordinate graduations (`drawGridMarkers`), camera (`createCamera`), windows (`createWindow`), toggle groups (`createToggleGroup`), ranges (`createRange`), magnifying-glass loupe (`createLoupe`), and `createShell` which wires them all so a sketch only supplies `drawScene(ctx, cam, view)`.
- Full example: `src/sketches/canvas-ui/controls-demo.ts` (`VITE_SKETCH="sketches/canvas-ui/controls-demo" npm run dev`).
- New sketch with the shell: use the `create-ui-sketch` skill (template + scaffold live in `.claude/skills/create-ui-sketch/`).

## Terminal UI (character-grid desktop)

- `src/tui/` — a second dependency-free canvas UI system in the terminal-chart aesthetic: a ROWS×COLS glyph buffer (`createGlyphBuffer`, `createMetrics`, `themeFromPalette`), box-drawing windows with `[–][□][×]`, title drag and corner resize (`createTuiWindow`), a system menu bar (`createMenuBar`), glyph controls (`createButton`, `createToggleGroup`, `createRange`), a settings popup menu hung off the bar (`createPopupMenu`), and `createDesktop` which wires them so a sketch only supplies `draw(buf, inner, win)` per window; `desktop.resize(width, height)` follows the viewport (wire to `wrap.resize`). Reuses `attachPointer`/`createUI` from `src/ui`.
- Full example: `src/sketches/terminal-ui/layered-compositions.ts` (`VITE_SKETCH="sketches/terminal-ui/layered-compositions" npm run dev`). Node smoke tests (`scripts/tui-smoke*.ts`, `scripts/growth-viewport-smoke.ts`) run under `npm run test`.
- Palette picker: `src/sketches/terminal-ui/palette-picker.ts` (`VITE_SKETCH="sketches/terminal-ui/palette-picker" npm run dev`) browses every colour system in `src/colors` (clrs, auto-albers, mindful, found, uchu, riso, oklch, hsluv) as desktop windows — systems → library → swatches (hex · OKLCH · contrast · theme role) → derived `TuiTheme` → copyable code — and retints the desktop with the pick. The system registry lives in `palette-systems.ts` beside it; add a system there.
- New sketch on the desktop: use the `create-tui-sketch` skill (template + scaffold live in `.claude/skills/create-tui-sketch/`).

## cusphanger colour system (P3 ground + contrast tiers)

- `src/colors/cusphanger.ts` — `cuspPalette({ hue?, angle?, count?, shuffle?, saturation?, coolWarm?, ground?, gamut? })` builds a tinted ground plus foreground colours grouped by WCAG contrast into `high` (≈9:1 ink), `mid` (≈4.5:1 accent) and `low` (≈1.6:1 wash) tiers. Hues come off a ring: from the base hue (which tints the ground) a hue every `angle` degrees round the wheel, shuffled, `count` taken and sorted — harmony is a dial (small angle ≈ analogous, 120 ≈ triad, 180 ≈ complement) and the shuffle leaves gaps instead of an arc (`shuffle: false` takes the first `count` in sequence); each hue's ramp is `cusphanger`'s Wijffelaars Bézier through the cusp, gamut-clamped by `nutelch` (`oklchP3` default). `colors` is the `[bg, ...fg]` array sketches expect, as `oklch()` strings — pair with `settings.attributes = { colorSpace: 'display-p3' }` for a P3 canvas. Smoke test (`scripts/cusphanger-smoke.ts`) runs under `npm run test`.
- Explorer: `src/sketches/terminal-ui/cusp-hanger.ts` (`VITE_SKETCH="sketches/terminal-ui/cusp-hanger" npm run dev`) — parameters, palette table, hue strip, the focused hue's chroma–lightness slice (sRGB shell solid, P3 reach hatched), a specimen on the palette's own ground and a copyable snippet; the chrome stays black and white so only the swatches carry colour. Also listed in the palette picker.

## Found compositions (image to flat colour painting)

- `found-compositions/` — a standalone local page in plain JavaScript, not an ssam sketch, so `verify-sketch` does not apply. Run `npx vite --port 5190 --strictPort` and open `/found-compositions/` (the piece) or `/found-compositions/debug.html` (regions, frames, scores, weight sliders).
- `taste.js` is Varun's: weights, palettes and naming words. Ask before changing it.
- Tests: `scripts/found-compositions-smoke.ts`, under `npm run test`. Bench: `npx tsx scripts/found-compositions-bench.ts` on `found-compositions/fixtures/` (gitignored: other people's images, never commit them). See `found-compositions/README.md`.

## Code Style Guidelines

Prettier owns formatting and `tsc --noEmit` under `strict` owns typing; neither is
restated here. What follows is what the tools cannot check for you.

- **Types**: Name complex shapes with a `type`/`interface` rather than repeating inline anonymous objects
- **Imports**: Group by external libraries first, then project modules
- **Naming**: camelCase for variables/functions, PascalCase for types/classes
- **Sketch Structure**: Follow patterns in existing sketches using ssam's `SketchProps` and `SketchSettings`
- **Nulls**: `strict` makes you handle them; prefer optional chaining and nullish coalescing over if-guards
- **Comments**: Document complex algorithms or non-obvious implementations
- **Color Management**: Use the existing palettes and helpers in `src/colors/` (clrs, auto-albers, mindful, uchu, riso, cusphanger, …) rather than hand-picked hex
- **Animation**: ssam drives the loop — animate inside `wrap.render` off `playhead`, never a hand-rolled `requestAnimationFrame`

ssam is a generative art framework — reference existing sketches when creating new ones.

## Design Context

- `PRODUCT.md` (repo root) holds the design strategy: register, users, brand personality ("quiet, precise, systematic"), anti-references, and principles. `DESIGN.md` holds the Companion's visual system: three inks, three typefaces, solid hairlines, hover by inversion. `src/ui` keeps the older "Flat File" look for sketch chrome.
- Everything here is **product** register: the Companion, `gallery.html` and the sketch runner are local tools. The public face of the work is Varun's own site, whose colophon the Companion's look comes from.
- `archive-app` is the Companion's npm workspace. It keeps the old name; nothing in it is built or deployed. Its data, `archive-app/archive.json` and `archive-app/atlas.json`, is tracked.
