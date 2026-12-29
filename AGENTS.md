# Sketchbook-SSAM

A generative art sketchbook built on [ssam](https://github.com/cdaein/ssam).
The sections down to [Archive](#archive) are the contract — what you must do.
Everything from there on is reference: what the tools are and where things live.

## Commands

- Run a sketch: `VITE_SKETCH="sketches/<sketch_path>" npm run dev`
- Build: `npm run build`
- Preview: `npm run preview`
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

`npm run archive`, `npm run cloud:render` and the archive site's play button
all spawn a **detached** Vite dev server on **:6173** (`scripts/vite-runner.ts`)
and write `.cloud-render/vite.pid` (plus `vite.log`). That server outlives the
command that started it.

- **:5173 belongs to the human's `npm run dev`. Never start, stop, probe or
  kill anything on it.**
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

- `npm run archive` — incremental: renders only sketches whose last git commit changed (or new ones), uploads PNGs to Cloudinary, regenerates `archive-app/archive.json` + the site in `archive-app/dist/`.
- `npm run archive:site` — regenerate the static site from existing `archive.json` only (no rendering or uploads). Useful for tweaking HTML/CSS.
- `npm run archive:dev` — rebuild the site and serve it locally (opens the browser; `/` = by year, `/series/` = by series).
- `npm run archive:force` — re-render and re-upload every sketch.
- `npm run archive -- --only <pattern>` — restrict to sketches whose id contains the pattern or starts with it as a folder prefix (`--only sketches/canvas-ui`, `--only canvas-ui`).
- `npm run archive -- --dry-run` — print the plan without rendering.
- Requires `.env` at repo root with `CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>`.
- Rendering runs its own detached Vite on :6173 — see [Rendering has side effects outside the working tree](#rendering-has-side-effects-outside-the-working-tree).

## Output attribution (`tag:output`)

- `npm run tag:output` — incremental: labels each `output/` file with the sketch series that rendered it (git history shortlist, then TypeSafe's Jev picks from the archive renders) into `output/.review/sketches.json`. Skips stored files except `error` ones; exports younger than 3 days and videos without a thumbnail wait for a later run.
- Requires `TYPESAFE_API_KEY=<key>` in the repo-root `.env`. Calls a paid API: never run it (or `--pilot N`) without being asked.
- Flags: `--threshold 0.x` and `--threshold-year YYYY=0.x` (stored; the run refuses without one), `--rethreshold` (re-apply to stored answers, no API), `--force` (re-tag everything), `--limit N`, `--pilot N` (scored sample into `pilot-*.json`, never `sketches.json`), `--pilot-report` (re-print it, no API).
- Pilot workflow: `--pilot N`, hand-label at `/pilot` on the Light Table, `--pilot-report`, look at `/?pilot=<t>`, then the full run with the chosen `--threshold`.

## Light Table (output review)

- `npm run review` — local-only, keyboard-first review of everything in `output/`, grouped by day (port 5180; `?` shows shortcuts). Loupe + `g` contact sheet; `s` stars keepers, `S` filters to them; `v` by day / by series (labels from `sketches.json`), `n` sorts the series ledger.
- `/pilot` hand-labels the attribution pilot; `/?pilot=<t>` shows the stored pilot answers labelled at threshold `t` instead of `sketches.json`.
- Source: `archive-app/src/review/` (client app + Vite dev-server plugin). Never part of the deployed archive build.
- Cache/state: `output/.review/` (thumbnails + `keepers.json`, gitignored with `output/`). Thumbnails prewarm on server start (sharp for images, repo ffmpeg for video first-frames).

## Social posts

- **Scheduling publishes to Varun's public accounts. Only the `queue-posts` skill does it, through the Typefully MCP, and only after Varun says yes to the exact list in the current conversation.** Only social set `101486` (winkerVSbecks), and only X, Bluesky and Threads. The same login reaches work accounts: never use them.
- Flow: `pick-posts` saves a batch, Varun marks it at `/posts` on the Light Table, then `queue-posts` schedules what was approved, one a day at noon Toronto.
- `npm run social -- <command>` never touches the network: `nearby` and `posted` (find repeats), `candidates` and `batch` (pick), `queue` (plan, and convert files with `--prepare`), `sent` (record). Usage is at the top of `scripts/social.ts`.
- State lives in `output/.review/`: `posts.json`, `post-marks.json`, `post-alts.json`, `social-history.json`, `social-queue.json`, `outbox/`.

## Atlas (map of the work)

- `npm run atlas` — local-only card catalogue of every archived sketch (port 5182; `?` shows shortcuts). Three fixed columns, no pan or zoom: the ledger (left) holds a sketches-per-month histogram, clusters and colour systems with count bars (a pick inks its share on the other lists), and folded threads and insights; one pick at a time sets the centre, which shows that set at one size grouped by cluster, series, month or colour system (`1`–`4`), Sheet or Plates (`p`); selecting a sketch opens the drawer (right) with tags, kin across series, its thread, its colour system and a copyable run command. Arrows move the selection, `/` searches, `esc` steps back; the view lives in the URL hash.
- Source: `archive-app/src/atlas/` (pure client app, no server plugin). Never part of the deployed archive build. Data: `archive-app/atlas.json` (tracked).
- Data pipeline: `scripts/atlas/` — per-sketch code + vision records are agent-generated (tagging contracts in `scripts/atlas/tagging/`), color metrics are computed by `visual-metrics.ts`, `color-systems.ts` reads which `src/colors` system each sketch imports (and samples swatches per system), and `assemble.ts` deterministically rebuilds `atlas.json` (similarity edges, tag counts). After archiving new sketches, refresh it with the `atlas-synthesis` skill (`npx tsx scripts/atlas/synthesis.ts status` shows what is stale); see `scripts/atlas/README.md`.

## Raycast (local servers)

- `raycast/*.sh` — script commands that start and stop Archive Site (:4173), Light Table (:5180) and Atlas (:5182) through `_service.sh`, which only signals process groups it recorded in `.raycast/`.
- `raycast/extension/` — a private Raycast widget over the same scripts, with its own `node_modules` (not a workspace). `npm install && npm run dev` there loads it into Raycast; `npm run build` type-checks it. `src/services.ts` is covered by `scripts/raycast-widget-smoke.ts`; its table of ports must match the scripts. Keep at least one command in the manifest: the widget did not show in Manage Widgets until `stop-all` was added.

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

- `PRODUCT.md` (repo root) holds the design strategy: register, users, brand personality ("quiet, precise, systematic"), anti-references, and principles. `DESIGN.md` holds the visual system ("The Flat File": achromatic chrome, hairlines, tabular numerals).
- Register split: the archive site is **brand** (design is the presentation of the art); dev tooling (`gallery.html`, sketch runner) is **product**.
- The archive site is generated by the `archive-app` npm workspace (React SSG): everything in `archive-app/dist/` is build output (gitignored) — edit `archive-app/src/`, then run `npm run archive:site`. The data lives at `archive-app/archive.json` (tracked).
