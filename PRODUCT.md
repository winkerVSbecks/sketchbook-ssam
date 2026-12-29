# Product

## Register

product

## Users

Varun himself: a generative artist working through ideas in code. Three contexts:

- **Sketching** (daily): running a single sketch on the Vite dev server, or scanning many at once in `gallery.html`. Speed of iteration is everything; the tools are scaffolding.
- **Going through the work** (daily to weekly): opening the Companion to see what is new, star keepers, find a past piece, follow a series or put a set together.
- **Sharing** (weekly): marking a batch of renders for posting and checking the queue.

Nobody else uses these tools. The public face of the work is Varun's own site and his social accounts. The sketchbook no longer publishes a site of its own.

## Product Purpose

A personal generative-art sketchbook built on ssam (446 archived sketches at the end of 2026: canvas, shaders, WebGPU, pen-plotter work). The repo is the studio; the Companion (`npm run companion`) is the record and the workbench.

The work moves in one line: render, review, catalogue, post. The Companion follows it with six places: Desk, Renders, Works, Series, Posts and Galleries. The series is the real unit of work, so one page shows a series whole.

The Companion shows what is behind and the command that fixes it. It never renders an archive, uploads, spends money or posts by itself.

Success looks like: sketching stays frictionless, nothing goes stale without saying so, and any piece can be found in seconds, without the presentation ever becoming the point.

## Brand Personality

Quiet, precise, systematic. Quiet here means plain, not faint: black on white, one line weight, no decoration, and the sketches as the only colour. The interface extends the project's art philosophy (digital minimalism, specific objects, anti-compositional method: Judd, Kelly, LeWitt) rather than commenting on it. Emotional goal: calm, unhurried looking, and a clear answer to "where was I?"

## Anti-references

- **Creative-coder maximalism** — dark neon backgrounds, glitch/CRT/terminal aesthetics, cursor trails. The default genre look for generative-art sites; explicitly not this.
- **Template portfolio** — hero sections, card grids with badges, eyebrow labels, testimonial grammar. Nothing here is being sold.
- **Social-feed dynamics** — masonry walls, infinite scroll, engagement chrome. The work is a record, not content.
- **Art-world pretension** — splash screens, slow fade-ins on everything, scroll-jacking. Solemnity as decoration is still decoration.

## Design Principles

1. **The chrome disappears.** Every interface decision defers to the sketches. If an element competes with the art for attention, remove it.
2. **Color belongs to the work.** Interface surfaces are black, white and hairlines. The sketches supply all the color on any page.
3. **Systematic, like the art.** Grids, catalogue numbers, consistent rhythm. Arrangement comes from rules applied uniformly, not per-page taste — the same anti-compositional stance the sketches take.
4. **A record, not a pitch.** Chronology over curation. Dates, completeness, and findability are the point; never persuade.
5. **Tools stay fast.** Every surface (Companion, gallery, runner) optimizes for iteration speed and legibility at a glance; function decides every trade-off.

## Accessibility & Inclusion

Best effort, no formal WCAG audit. Concretely: all text is full ink on its ground, everything in the Companion works from the keyboard and says where focus is, motion (where it exists at all) honors `prefers-reduced-motion`, and pictures of sketches carry a text name.
