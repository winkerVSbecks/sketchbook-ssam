# Found compositions: any image into a flat colour painting

Status: approved by Varun 2026-12-23. Source: Varun's "Found compositions: sketch spec",
2026-12-23. Items marked **(call)** were settled by Claude, not by Varun.

## Intent

A browser page that turns any image into a flat colour painting. Drop an image; code finds a 16:9
composition hiding in it, fills the shapes with two or three flat colours, and names it. Made for the
Genuary 2027 prompt "No AI could do this". The reference is Ellsworth Kelly: shapes noticed in the
world, then filled with colour and nothing else.

**Principles**

- Code finds, it does not invent. Every edge in the result exists in the source image.
- Same image, same result: same painting, same name. No randomness and no AI model at runtime.
- Less wins. Two to five shapes, two or three colours, no texture, gradients or readable text.
- Taste lives in one file, `taste.js`: scoring weights, palettes, naming words.

**Non-goals (version 1):** drawing or editing shapes, batch uploads, a gallery, accounts, shaped
canvases, frames other than 16:9, publishing or hosting, phone layouts, being an ssam sketch or appearing in the archive.

**Anti-goals:** asking the user to set a parameter; faking the search animation; sending an image
anywhere.

## Decisions

- **Authorship (Varun):** Claude drafts all of `taste.js`, Varun edits. The file opens with a comment
  saying it is a draft until Varun removes the comment.
- **Ranking (Varun):** score, trace, score again (approach 2 below).
- **Lettering (Varun):** none at any size, including cropped pieces of giant letters.
- **Where it runs (Varun):** locally, on a desktop browser. No deadline.
- **Palette source:** named CSS colours, as in the spec.
- **Form:** static page, plain JavaScript modules, no build step and no runtime dependencies.

## Approaches

1. Score on the rough map, trace the top five. Simplest and fastest, but a frame that scored well can
   trace badly.
2. **Score, trace, score again (picked by Varun).** Trace a shortlist of about 12, rescore on the real
   traced shapes, keep the best five. Ranks what the viewer sees; costs extra tracing time.
3. Trace straight from the rough map. Shapes always match the score, but an 8% frame is 128 px wide
   there, so small finds get coarse edges.

## Files

All in `found-compositions/` at the repo root **(call)**. The sketch runner only loads `.ts` ssam
modules from `src/`, and a root folder is served as it stands by any Vite or static server.

| File                     | Job                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| `index.html`, `stage.js` | Drop, animation, controls, saving                                                            |
| `worker.js`              | Runs detection off the main thread, posts progress                                           |
| `detect.js`              | Flatten, regions, score, trace. Pixels in, compositions out. No DOM, so it runs in Node      |
| `paint.js`               | Colour assignment, naming, SVG output. No DOM except PNG rasterising, which is in `stage.js` |
| `taste.js`               | Weights, palettes, naming words                                                              |
| `debug.html`, `debug.js` | Regions, candidate frames, scores, traced shapes                                             |
| `fixtures/`              | Test images. Gitignored **(call)**: the repo is public and they are other people's sites     |

`scripts/found-compositions-smoke.ts` tests the logic on synthetic images under `npm run test`.
`scripts/found-compositions-bench.ts` runs the local fixtures and reports timings, determinism and
overlap with the prototype frames. It decodes with `sharp`, already in the repo.

Detection returns, best first:

```js
{ frame: { x, y, w, h },            // source image pixels
  score: 0.81,                      // the second score, on traced shapes
  shapes: [{ path, area, touches, neighbours, sourceColour, edges }] }
```

`path` is in 1280 × 720 space. `area` is 0 to 1. `neighbours` are shape indexes. `edges` is the fitted
lines, arcs and curves **(call)**, because naming needs them.

## Detection

**1. Flatten.** Scale so the longest side is 1600 px; never enlarge **(call)**. Keep the original for
tracing. Convert to OKLab. Measure fine texture first and widen the smoothing for dithered or patterned
images. Smooth with an edge-preserving filter. Reduce to 12 colours with k-means, seeded by farthest
distance. Transparent pixels are composited on white **(call)**.

**2. Regions.** Group touching pixels of one colour. Mark likely text (rows of small, high-contrast
regions of similar height) and dissolve it into the region behind. Merge neighbours cheapest first:
colour difference × smaller region's size × edge strength. Stop when the cheapest merge would remove a
clearly visible edge. All ties break by region index, so results repeat.

Lettering is banned at every size, so the row test has no upper size limit **(call)**: regions of one
colour and similar height, sharing a baseline on one background, are text whether they are 10 px or
300 px tall. A row made only of plain rectangles or circles is not text, or windows, stripes and dots
would be lost. When unsure, treat it as text. The search is over the whole image, and tracing reuses its
text mask, because a cropped letter no longer has a row around it to give it away.

Known limit: a letter or logo standing alone has no row, and telling it from a shape needs a recognition
model, which the principles rule out. These are checked by eye in the debug view.

**3. First score.** Slide a 16:9 window at ten sizes, evenly spaced by ratio **(call)**, from 8% to 60%
of image width, moving an eighth of a window. Skip sizes taller than the image. Sample each on a 64 × 36
grid. If the image is under 320 px wide, only use frames at least 160 px wide.

Reject a frame with fewer than two or more than six regions of at least 3% area, one region over 85%,
or marked text over 5%. Score the rest:

| Measure        | Weight | Full marks when                                     |
| -------------- | ------ | --------------------------------------------------- |
| Few shapes     | 0.25   | Three. Two or four score 0.8, five 0.5, six 0.3     |
| Clean coverage | 0.20   | Main shapes fill the frame, no scraps               |
| Cropping       | 0.15   | At least two shapes are cut by the frame edge       |
| Imbalance      | 0.15   | Largest shape covers 40% to 70% and sits off centre |
| Hard edges     | 0.15   | Borders between shapes are sharp in the source      |
| Tension        | 0.10   | At least one edge is a curve or a diagonal          |

**4. Shortlist.** Best 12, skipping any that overlap a better one by more than 30%. Overlap is
intersection over union **(call)**, here and in the acceptance check.

**5. Trace.** For each shortlisted frame, cut it from the original, scale to 1280 × 720, repeat steps 1
and 2 inside it, and merge until two to five shapes remain. Trace each border between two shapes once
and share it. Fit straight lines, then arcs, then smooth curves, within 3 px of the source edge. Snap
lines within 2° of horizontal or vertical. Extend shapes that touch the frame past its edge.

**6. Second score.** Same table, on the traced shapes. Clean coverage becomes the share of the frame
that did not have to be force-merged to reach five shapes **(call)**. Keep the best five. If the best
is under 0.45 there is no composition: double the smoothing, retry once, then say so.

If the shortlist misses the speed targets, shorten it; never below five.

## Colour

- `taste.js` holds about 24 sets of two or three CSS colour names. Code chooses, never builds one.
- Rank sets by OKLab distance to the frame's own colours, weighted by area. Greyscale frames match on
  lightness alone.
- Try every arrangement and keep the one closest to the source's light-to-dark order. Neighbours never
  share a colour; with four or five shapes, colours repeat only on shapes that do not touch. Every
  colour in the set is used **(call)**.
- If no set can colour the shapes, merge the smallest shape into its neighbour and try again.
- **Repaint** keeps the shapes, so it skips sets that cannot colour them **(call)**. It wraps round.
- Fills are solid. No outlines, shadows, opacity or texture. Larger shapes sit beneath smaller ones and
  run under their shared borders **(call)**, so antialiasing cannot show a seam.

## Naming

`{colour} {form} with {colour} and {colour}`: the main form, its colour, then the others from largest to
smallest. Two colours drop the "and". The background is the largest shape **(call)** and never counts.
The main form matches the highest row; ties go to the larger shape.

| Form     | Rule                                                          |
| -------- | ------------------------------------------------------------- |
| Discs    | Three or more shapes are near-perfect circles                 |
| Disc     | One or two are                                                |
| Curve    | Arcs are at least 25% of its edge inside the frame            |
| Diagonal | Lines 10° to 80° off horizontal are at least 30% of that edge |
| Band     | Spans two opposite sides and is thinner than 35% of the frame |
| Corner   | Touches exactly two adjacent sides                            |
| Panel    | Straight edges, nothing above                                 |
| Form     | Everything else                                               |

CSS names split by lookup: `rebeccapurple` is Rebecca Purple. A name already used in the session gets a
numeral (Gold Panel with Black II); returning to the same painting keeps its name **(call)**. File name
and frame position sit under the title in small text.

## The page

One screen, one action.

1. **Drop.** A finished painting and "Drop an image". Click to browse and paste also work. The painting
   is a saved result from the varun.ca screenshot **(call)**.
2. **Search.** The image fills the screen. Real candidate frames flash over it in the order
   they were scored. Scoring may finish too fast to see, so the recorded frames play back over about two
   seconds **(call)**. Nothing is shown that was not scored.
3. **Find.** The winner holds, the rest dims, the view moves in until the frame fills the stage.
4. **Fill.** Shapes flood one at a time, smallest first, background last. Hard cuts, no fades.
5. **Name.** The title appears beneath, like a wall label.

| Control   | Does                                                                            |
| --------- | ------------------------------------------------------------------------------- |
| Next      | Next best composition, up to five, then back to the first **(call)**            |
| Repaint   | Next best palette, and so a new name                                            |
| Reveal    | Drains the colour, zooms out to the source. Pressing again closes in **(call)** |
| Save      | 3840 × 2160 PNG and an SVG, named after the title                               |
| New image | Back to the drop screen. Dropping a file at any time also works                 |

With reduced motion, cut straight from image to finished painting. Page chrome follows `DESIGN.md`:
achromatic and quiet, system fonts, no network requests **(call)**.

Accept JPEG, PNG, WebP, the first frame of a GIF, and HEIC where the browser decodes it. Respect
rotation data. A file that will not decode says so and stays on the drop screen **(call)**. No
composition says "No composition here. Try something with harder edges." A page of text has its text
dissolved and the remaining blocks searched. Tall images search as normal.

## Build order

1. Detection and the debug view. **Stop: Varun judges the frames and tunes the weights.**
2. Tracing and the second score, checked against source edges. **Second look in the debug view.**
3. Colour and naming.
4. The stage, animation and saving.

## Done when

Test set: the six screenshots from the prototype, plus six photos of streets, buildings and shadows that
Varun supplies. The screenshots are `img/{chromatic,genuary,nasa,varun,wiki,yale}.jpg` in the prototype
artifact (`f4021093-f831-4eb9-862e-525bf4054cd0`), the files the coordinates below refer to; download
them to `fixtures/`. Work can start without the photos; the first and last checks cannot finish.

- [ ] For at least 10 of 12 images, one of the top three frames is worth keeping, by Varun's eye.
- [ ] At least four of the nine prototype frames overlap a top-20 candidate by 30% or more. Checked on
      the first score's de-duplicated ranking **(call)**, since only 12 are traced.
- [ ] Every painting has two to five shapes, two or three colours, and no matching neighbours.
- [ ] No letters or pieces of letters, checked by eye, and no gaps between shapes at 3840 × 2160.
- [ ] The same file gives an identical result twice in a row.
- [ ] Under 1.5 s for a 1600 px screenshot, under 3 s for a 12-megapixel photo, on a recent laptop.
      Measured in the browser, from drop to the ranked five, without the animation **(call)**.

Prototype frames, in pixels of the 1280 px wide screenshots (height is width × 9 / 16):

| Image     | x, y, width                        |
| --------- | ---------------------------------- |
| yale      | 824.3, 4.5, 140 and 1119, 192, 170 |
| nasa      | 218, 470, 240 and 1080, 340, 192   |
| wiki      | 783, 641, 112 and 652, 222, 236    |
| varun     | 797, 430, 320                      |
| chromatic | 860, 470, 220                      |
| genuary   | 960, 60, 160                       |

The second yale frame runs 9 px past the image edge; clamp it to the image **(call)**. The second wiki
frame has seven regions over 3%, so that exact frame is rejected by the rules.

The six screenshots are 1280 × 720, so a 112 px wide frame is enlarged about 11 times before tracing.
The prototype's own shapes were drawn by hand over separate high-zoom captures, which the detector will
not have. "Within 3 px of the source edge" is therefore measured against the enlarged cut **(call)**, and
corners in small frames will be softer than the prototype's. Retina screenshots would trace better.

## Left to the builder

The smoothing filter, text heuristics, merge threshold, curve fitting method and animation timings.
These live as named constants beside the code that uses them, not in `taste.js`.
