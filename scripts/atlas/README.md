# Atlas data pipeline

Works, the catalogue in the Companion (`npm run companion`, then `/works`; source
in `archive-app/src/atlas/`), reads `archive-app/atlas.json`. Series pages and
the Desk read it too. That file is assembled from three inputs, all kept
under `scripts/atlas/data/`:

1. **Per-sketch records** (`data/records/code-*.json`, `data/records/vision-*.json`)
   — agent-generated. Claude reads every sketch's source (tagging contract:
   `tagging/code-rules.md`) and its rendered thumbnail
   (`tagging/vision-rules.md`), ~24 sketches per agent. To re-tag after new
   sketches are archived, ask Claude to re-run the corpus analysis using those
   two rules files; only new/changed ids need tagging (records merge by id,
   last file wins).
2. **Visual metrics** (`data/visual-metrics.json`) — deterministic:
   `npx tsx scripts/atlas/visual-metrics.ts` (downloads 512px Cloudinary
   thumbs into a cache dir and measures color in OKLCH).
3. **Synthesis** (`data/synthesis/*.json`) — agent-generated: `taxonomy.json`
   (tag merges), `clusters.json` (clusters + threads), `insights.json`
   (ranked opportunities, merged from `insights-curator.json` and
   `insights-technician.json`). Threads follow `tagging/threads-rules.md`,
   insights `tagging/insights-rules.md`.

The whole refresh (tag new sketches, metrics, cluster newcomers, threads,
insights, assemble) is the `atlas-synthesis` project skill
(`.claude/skills/atlas-synthesis/`). Its mechanical half is
`npx tsx scripts/atlas/synthesis.ts status | digest | format <file...>`:
`status` lists what is stale and exits 1 when assembling now would turn
untagged sketches into placeholder clusters.

Then rebuild the app data (deterministic — similarity edges, tag counts,
cluster fallbacks, and the colour systems: `color-systems.ts` follows each
sketch's imports to the `src/colors` systems it uses and samples swatches from
every system, so a new system needs an entry in its catalog and module map):

```sh
npx tsx scripts/atlas/assemble.ts \
  --records scripts/atlas/data/records \
  --metrics scripts/atlas/data/visual-metrics.json \
  --synthesis scripts/atlas/data/synthesis
```
