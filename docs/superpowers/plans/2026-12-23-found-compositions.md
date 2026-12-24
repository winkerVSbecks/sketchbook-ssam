# Found Compositions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local browser page that finds a 16:9 composition in any image, fills its shapes with two or three flat CSS colours, and names it.

**Architecture:** Pure functions turn pixels into regions, scored frames and traced shapes. They run in a module worker in the browser and directly in Node for tests. `paint.js` turns shapes into fills, SVG and a name. `stage.js` owns the DOM, animation and saving.

**Tech Stack:** Plain JavaScript ES modules with JSDoc types, SVG, OffscreenCanvas, one Web Worker. Node with `tsx` and `sharp` (both in the repo) for tests and the bench only.

**Spec:** `docs/superpowers/specs/2026-12-23-found-compositions-design.md`

## Global Constraints

- No runtime dependencies, build step or network requests. Images never leave the browser.
- No `Math.random`, no dates, no AI model. Every tie breaks by lowest index.
- Two to five shapes, two or three colours, solid fills. No outlines, shadows, opacity or texture.
- No lettering at any size, including cropped pieces of giant letters.
- Frames are 16:9. Shape paths are in 1280 × 720 space. PNG output is 3840 × 2160.
- Weights, palettes and naming words live only in `taste.js`. Algorithm constants are named, beside their code.
- Under 1.5 s for a 1600 px screenshot, under 3 s for a 12-megapixel photo, drop to ranked five.
- Local desktop browser only: no hosting, no phone layout.
- Fixtures are never committed; the repo is public.
- Before every commit: `npm run format -- <changed files>`, then `npm run test && npm run typecheck`. Commits end with the `Co-Authored-By` line in force for the session.
- Verify in a browser on `npx vite --port 5190 --strictPort` with `BROWSER=none`. Never touch :5173. Stop only the server you started.

## Review Focus

1. A second image dropped while the first is still being searched: the first result must never appear. (Task 9)
2. A transparent PNG logo: transparency reads as white, not black. (Task 1)
3. An image where no 16:9 frame fits, such as 2000 × 40 or 1 × 1: the no-composition message, not a crash. (Task 3)
4. A dropped PDF, or dragged text with no file: a plain message, and the current screen stays. (Task 9)
5. A phone photo over 24 megapixels: scaled down on decode so the tab survives. (Task 9)

## File structure

The spec's `detect.js` stays the only entry point, but its four steps get a file each, because together they would be too long to edit safely.

| File in `found-compositions/`                      | Responsibility                                        |
| -------------------------------------------------- | ----------------------------------------------------- |
| `flatten.js`                                       | Resize, OKLab, texture measure, smoothing, k-means    |
| `regions.js`                                       | Region growing, text marking, merging                 |
| `score.js`                                         | Window sweep, both scores, shortlist                  |
| `trace.js`                                         | Shared borders, line/arc/curve fitting, shape records |
| `detect.js`                                        | Runs the steps, retry, result                         |
| `worker.js`                                        | Message wrapper round `detect`                        |
| `taste.js`, `paint.js`                             | Taste data; colour assignment, SVG, naming            |
| `intake.js`                                        | File, paste and drop to pixels                        |
| `index.html`, `stage.js`, `debug.html`, `debug.js` | The two pages                                         |

Tests go in `scripts/found-compositions-smoke.ts` (same `test()` helper and `N passed` last line as `scripts/cusphanger-smoke.ts`). Run it alone with `npx tsx scripts/found-compositions-smoke.ts`. The bench is `scripts/found-compositions-bench.ts`.

Synthetic images in tests come from a helper in the smoke file: `scene(width, height, paint: (x, y) => [r, g, b, a?]): Pixels`.

## Shared types (JSDoc in `detect.js`)

```ts
Pixels      = { data: Uint8ClampedArray, width: number, height: number }        // RGBA
Flat        = { lab: Float32Array, labels: Uint8Array, palette: [L,a,b][], width, height, texture: number }
Region      = { id: number, area: number, colour: [L,a,b], x0, y0, x1, y1, text: boolean } // area in px
RegionMap   = { ids: Int32Array, regions: Region[], textMask: Uint8Array, lab: Float32Array, width, height }
Frame       = { x: number, y: number, w: number, h: number }                    // source image px
Candidate   = { frame: Frame, score: number, parts: Parts }
Parts       = { few, clean, crop, imbalance, hard, tension }                    // each 0..1
Edge        = { kind: 'line'|'arc'|'curve', from: [x,y], to: [x,y], length: number, onFrame: boolean, r?: number, sweep?: 0|1, large?: 0|1, c1?: [x,y], c2?: [x,y] }
Shape       = { path: string, area: number, touches: ('top'|'right'|'bottom'|'left')[], neighbours: number[], sourceColour: string, edges: Edge[] }
Border      = { path: string, shapes: [number, number] }
Composition = { frame: Frame, score: number, parts: Parts, shapes: Shape[], borders: Border[] } // shapes largest first
Result      = { compositions: Composition[], candidates: Candidate[], searched: Frame[], reason: null|'none', timings: Record<string, number> }
```

---

### Task 1: Flatten

**Files:** Create `found-compositions/flatten.js`, `found-compositions/taste.js`, `scripts/found-compositions-smoke.ts`. Modify `.gitignore`.

**Interfaces — Produces:**

- `resize(pixels: Pixels, frame: Frame, width: number, height: number): Pixels` — area average down, bilinear up; composites on white
- `workingCopy(pixels: Pixels): { pixels: Pixels, scale: number }` — longest side at most 1600, `scale` = working / source
- `textureOf(lab: Float32Array, width, height): Float32Array` — 0..1 per 16 px block
- `flatten(pixels: Pixels, options?: { smoothing?: number, colours?: number }): Flat` — defaults 1 and 12
- `rgbToOklab(r, g, b): [L,a,b]`, `oklabToHex(lab): string`
- `WEIGHTS` and `FEW_SHAPES` from `taste.js`

- [ ] **Step 1: Write failing tests**

```ts
test('the working copy caps the longest side at 1600 and never enlarges', () => {
  assert.equal(workingCopy(scene(3200, 1000, () => [9, 9, 9])).pixels.width, 1600);
  assert.equal(workingCopy(scene(400, 300, () => [9, 9, 9])).pixels.width, 400);
});
test('transparent pixels read as white', () => {
  const p = resize(
    scene(8, 8, () => [0, 0, 0, 0]),
    { x: 0, y: 0, w: 8, h: 8 },
    4,
    4,
  );
  assert.deepEqual([...p.data.slice(0, 4)], [255, 255, 255, 255]);
});
test('a hard edge survives smoothing in place', () => {
  const f = flatten(scene(64, 64, (x) => (x < 32 ? [200, 30, 20] : [20, 40, 200])));
  for (let y = 0; y < 64; y++) assert.notEqual(f.labels[y * 64 + 31], f.labels[y * 64 + 32]);
});
test('dither reads as one tone', () => {
  const f = flatten(scene(128, 128, (x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0])));
  const inner = new Set<number>();
  for (let y = 16; y < 112; y++) for (let x = 16; x < 112; x++) inner.add(f.labels[y * 128 + x]);
  assert.equal(inner.size, 1);
});
test('flattening is repeatable and uses at most 12 colours', () => {
  const s = scene(200, 120, (x, y) => [x, y * 2, (x * y) % 256]);
  assert.deepEqual(flatten(s).labels, flatten(s).labels);
  assert.ok(flatten(s).palette.length <= 12);
});
```

- [ ] **Step 2:** Run the suite. Expected: fails, module not found.
- [ ] **Step 3: Implement `flatten.js`.** `textureOf` is the share of pixels that are a local light/dark extreme against both horizontal or both vertical neighbours, with a lightness difference over 0.08. Blocks over `TEXTURE_MIN = 0.35` get a Gaussian blur with sigma `3 * smoothing`, blended across block borders; text sits well under that share, so it stays sharp for Task 2. Then two passes of a 5 × 5 bilateral filter, colour sigma `0.05 * smoothing`. K-means samples every fourth pixel: first seed is the sample nearest the mean, each next seed is the farthest from all chosen, stop seeding when that distance is under 0.02, 8 iterations.
- [ ] **Step 4: Create `taste.js`** with the header `// DRAFT by Claude. Varun: edit freely, then delete this line.` and:

```js
export const WEIGHTS = {
  few: 0.25,
  clean: 0.2,
  crop: 0.15,
  imbalance: 0.15,
  hard: 0.15,
  tension: 0.1,
};
export const FEW_SHAPES = { 2: 0.8, 3: 1, 4: 0.8, 5: 0.5, 6: 0.3 };
export const MIN_SCORE = 0.45;
```

- [ ] **Step 5:** Add `found-compositions/fixtures/` to `.gitignore`. Download `img/{chromatic,genuary,nasa,varun,wiki,yale}.jpg` there from artifact `f4021093-f831-4eb9-862e-525bf4054cd0`. `git status` must not list them.
- [ ] **Step 6:** Run the suite: 5 passed. Commit `feat(found-compositions): flatten an image to twelve colours`.

### Task 2: Regions and text

**Files:** Create `found-compositions/regions.js`. Test: the smoke suite.

**Interfaces**

- Consumes: `Flat`
- Produces: `buildRegions(flat: Flat, options?: { textMask?: Uint8Array, maxRegions?: number }): RegionMap & { forced: number }`. `forced` is the share of pixels that changed region after the natural stop, 0 unless `maxRegions` is given. A supplied `textMask` replaces text detection.

- [ ] **Step 1: Write failing tests**

```ts
test('noise specks merge away and a clear edge stays', …)
  // red/blue halves, 40 stray 2×2 grey specks → regions.length === 2, both areas within 1% of half
test('a row of glyphs is marked and dissolved at 12 px and at 300 px tall', …)
  // seven U, L, T and H shapes on a baseline, white on black, at both sizes
  // → regions.length === 1 and textMask covers over 90% of glyph pixels
test('rows of plain rectangles and of circles are not text', …)
  // five equal bars; five equal discs → six regions each, textMask all zero
test('a supplied text mask dissolves a lone cropped letter', …)
  // one U, no row; mask covering it → regions.length === 1
test('maxRegions forces merging and reports how much', …)
  // eight vivid vertical stripes, maxRegions 5 → regions.length === 5, forced > 0
```

Write each `…` body as the scene and assertions its comment states.

- [ ] **Step 2:** Run. Expected: the five new tests fail.
- [ ] **Step 3: Implement.** Four-connected flood fill by label. A text row is three or more regions of one label, heights within 35% of their median (allowing descenders), bottoms within 20% of that height, gaps under 1.5 heights, all enclosed by the same region, contrast over 0.2 in L. The row is exempt when every member fills over 92% of its bounding box, or every member matches its inscribed ellipse within 6%. Tiny regions inside a marked glyph's box (counters, antialiasing) are marked too. Marked pixels take the surrounding region. Merge with a priority queue keyed `(cost, idA, idB)`: OKLab distance × smaller area as a share of the image × mean colour step across the shared border. Regions under 0.02% of the image always merge. Stop at `MERGE_STOP`, tuned so the tests pass.
- [ ] **Step 4:** Run: 10 passed. Commit `feat(found-compositions): regions, with lettering dissolved`.

### Task 3: First score and shortlist

**Files:** Create `found-compositions/score.js`. Test: the smoke suite.

**Interfaces**

- Consumes: `RegionMap`, `WEIGHTS`, `FEW_SHAPES`
- Produces:
  - `windowSizes(imageWidth, imageHeight, sourceWidth): number[]` — widths in working px
  - `scoreFrames(map: RegionMap, scale: number): { ranked: Candidate[], searched: Frame[], count: number }` — frames in source px; `searched` is up to 120 accepted frames in scoring order, evenly sampled
  - `overlap(a: Frame, b: Frame): number` — intersection over union
  - `shortlist(ranked: Candidate[], n: number): Candidate[]` — skips overlap over 0.3
  - `total(parts: Parts): number`

- [ ] **Step 1: Write failing tests**

```ts
test('ten sizes from 8% to 60%, evenly spaced by ratio', () => {
  const s = windowSizes(1600, 900, 1600);
  assert.equal(s.length, 10);
  assert.ok(Math.abs(s[0] - 128) < 1 && Math.abs(s[9] - 960) < 1);
  assert.ok(Math.abs(s[1] / s[0] - s[9] / s[8]) < 0.02);
});
test('a 16:9 image gives about 21,000 frames', …)          // count between 19,000 and 23,000
test('small sources only use frames at least 160 px wide', …) // windowSizes(300, 200, 300) all >= 160
test('no frame fits: 2000×40 and 1×1 return nothing, without throwing', …)
test('flat colour is rejected', …)                          // ranked.length === 0
test('a frame over marked text is rejected', …)             // mask over 6% of every frame → none ranked
test('three cropped shapes with a diagonal beat a centred box', …)
  // two images; best total of the first > best total of the second
test('overlap is intersection over union', () => {
  assert.equal(overlap({ x: 0, y: 0, w: 16, h: 9 }, { x: 8, y: 0, w: 16, h: 9 }), 1 / 3);
});
test('the shortlist keeps the better of two overlapping frames', …)
```

Write each `…` body from its comment.

- [ ] **Step 2:** Run. Expected: the new tests fail.
- [ ] **Step 3: Implement** on a 64 × 36 sample grid, with the spec's rejections (under 2 or over 6 regions of at least 3%; one over 85%; text over 5%). Parts: `few` from `FEW_SHAPES`; `clean` = area in regions of at least 3%; `crop` = min(1, regions touching the frame / 2), not counting the largest; `imbalance` = half for the largest region's area (1 inside 0.4–0.7, falling to 0 at 0.2 and 0.85), half for its centroid's distance from centre, full at 15% of the frame width; `hard` = mean colour step across region borders in the unsmoothed working copy, full at 0.25; `tension` = 1 when a border has a straight run 10° to 80° off horizontal, or a steady bend, at least a quarter of the frame height long. Sort by score, then scoring order.
- [ ] **Step 4:** Run: 19 passed. Commit `feat(found-compositions): score every frame`.

### Task 4: Worker, debug view and bench

**Files:** Create `found-compositions/detect.js`, `worker.js`, `intake.js`, `debug.html`, `debug.js`, `scripts/found-compositions-bench.ts`.

**Interfaces — Produces:**

- `detect(pixels: Pixels, options?: { debug?: boolean, weights?: object }): Result` — for now `compositions` is empty and `candidates` is the best 20, de-duplicated. With `debug`, the result also carries `map: RegionMap`.
- Worker messages: in `{ id, pixels, options }`; out `{ id, type: 'searched', frames }`, then `{ id, type: 'result', result }` or `{ id, type: 'error', message }`
- `intake.js`: `readImage(file: Blob): Promise<{ pixels: Pixels, bitmap: ImageBitmap }>` using `createImageBitmap(file, { imageOrientation: 'from-image' })`, scaled so it stays within `MAX_PIXELS = 24e6`; `fileFrom(event: DragEvent | ClipboardEvent): File | null`
- `scoreFrames` gains an optional third argument `weights`, so the debug sliders can rescore without editing the file

- [ ] **Step 1: Write failing tests**

```ts
test('the same pixels give the same result twice', …)  // deepEqual of detect(scene), ignoring timings
test('candidates never overlap by more than 30%', …)   // all pairs of result.candidates
```

- [ ] **Step 2:** Run (fail), implement `detect.js`, run: 21 passed.
- [ ] **Step 3: Build the debug page.** Fixture buttons plus drop and browse; the source with region outlines, the text mask tinted, and the top five frames numbered; a table of the top 20 with total and all six parts; one slider per weight that rescores live; a "Copy weights" button that copies a `WEIGHTS` line for `taste.js`. Plain system type, `#111` on `#fff`.
- [ ] **Step 4: Build the bench.** For each file in `fixtures/`: total and per-step time, whether two runs match, and the best overlap of any top-20 candidate with each of the spec's nine prototype frames (clamped to the image). Last line: `prototype frames matched: N/9`.
- [ ] **Step 5: Verify.** Run `npx tsx scripts/found-compositions-bench.ts`: every image repeatable, at least 4/9 matched. Open `http://localhost:5190/found-compositions/debug.html` and load all six fixtures with no console errors. If under 4/9, tune the constants in `regions.js` and `score.js` before touching the weights, and report what changed.
- [ ] **Step 6:** Commit `feat(found-compositions): debug view and bench`.
- [ ] **Step 7: STOP.** Give Varun the debug URL, the bench output and your own read of each image's top three. Continue only when they are happy with the frames. Commit any weights they send.

### Task 5: Trace

**Files:** Create `found-compositions/trace.js`. Test: the smoke suite.

**Interfaces**

- Consumes: `RegionMap` at 1280 × 720 with at most five regions
- Produces:
  - `traceShapes(map: RegionMap): { shapes: Shape[], borders: Border[] }`
  - `isColourable(neighbours: number[][], colours: number): boolean`

- [ ] **Step 1: Write failing tests**

```ts
test('a straight edge is one line', …)            // vertical split → the border path has one L
test('a line 1.5° off vertical snaps; 4° does not', …)  // x equal at both ends; x differs
test('a circle is arcs only, within 3 px', …)     // r 150 → every edge 'arc', each r within 3 of 150
test('a wavy border falls back to curves within 3 px', …)
test('both sides of a border use identical coordinates', …)
  // the border's fitted points appear, reversed, in the neighbouring shape's edges
test('shapes that touch the frame run past it', …) // left shape's path has an x below 0
test('areas add up to one and touches are right', …)
  // sum within 0.005 of 1; a top-left block touches exactly ['top', 'left']
test('a hole stays a hole', …)                    // ring round a disc: ring path has two subpaths
test('four mutually touching shapes need four colours', () => {
  assert.equal(isColourable([[1, 2, 3], [0, 2, 3], [0, 1, 3], [0, 1, 2]], 3), false);
});
```

Write each `…` body from its comment.

- [ ] **Step 2:** Run. Expected: the new tests fail.
- [ ] **Step 3: Implement.**
  1. Walk pixel-corner edges between differing regions into chains that end at junctions (three or more regions, or the frame) or close into loops. Each chain is stored once and shared.
  2. Fit greedily from the chain start: take the longest run a line fits within 3 px. If an arc fits a run at least 1.5 times longer, take it. If both are under 24 px, take the longest run one cubic fits. Start closed loops at their sharpest corner; a loop with none is tested as a full circle first and written as two arcs.
  3. Where two fitted lines meet, move the shared point to their intersection when that is within 6 px.
  4. Snap lines within 2° of an axis about their midpoint and carry neighbouring ends along, including at junctions. The 3 px limit applies before snapping. Undo a snap that changes any shape's area by over 5%.
  5. Move ends that sit on the frame 8 px beyond it, along the edge's direction, and close through the outside corners. Frame segments get `onFrame: true`.
  6. Neighbours share a border at least 8 px long; meeting at a point does not count.
- [ ] **Step 4:** Run: 30 passed. Commit `feat(found-compositions): trace shared borders as lines, arcs and curves`.

### Task 6: Second score and full detection

**Files:** Modify `found-compositions/score.js`, `detect.js`, `debug.js`, `scripts/found-compositions-bench.ts`.

**Interfaces — Produces:**

- `scoreShapes(shapes: Shape[], hard: number, forced: number, weights?): { score: number, parts: Parts }` — `clean` is `1 - forced`; `tension` comes from the fitted edges
- `detect` now fills `compositions` (up to five, best first) and sets `reason: 'none'` when there are none

- [ ] **Step 1: Write failing tests**

```ts
test('a composition has two to five shapes and can be coloured with three', …)
test('a frame that needed force-merging scores below a clean one', …)  // forced 0.3 vs 0
test('flat colour gives no composition and a reason', …)    // [] and 'none'
test('a letter cropped from a giant headline never becomes a shape', …)
  // a row of 300 px glyphs beside a red block → no shape has the glyph colour
test('full detection is repeatable', …)                     // deepEqual, ignoring timings
```

- [ ] **Step 2:** Run. Expected: the new tests fail.
- [ ] **Step 3: Implement.** `SHORTLIST = 12`. For each: `resize` the frame from the source to 1280 × 720, `flatten`, `buildRegions` with the text mask resampled from the working copy and `maxRegions: 5`, `traceShapes`. While `isColourable(…, 3)` is false, merge the smallest shape and trace again. Drop frames left with fewer than two shapes. Rescore, sort, remove overlaps over 0.3 again, keep five at `MIN_SCORE` or above. If none, rerun everything once with `smoothing: 2`.
- [ ] **Step 4:** Add traced shapes over the enlarged source to the debug page, with first and second scores side by side. Add a second-score column to the bench.
- [ ] **Step 5: Meet the speed targets.** Add a synthetic 4000 × 3000 case to the bench. Measure in the browser through the debug page, from drop to result. If over, in this order: segment frames at 640 × 360 and refine borders at 1280 × 720; then lower `SHORTLIST`, never below 5. Record the numbers in the commit message.
- [ ] **Step 6:** Run: 35 passed, and `prototype frames matched` still at least 4/9. Commit `feat(found-compositions): rank frames on their traced shapes`.
- [ ] **Step 7: STOP.** Show Varun the traced shapes in the debug view. Continue when they are happy.

### Task 7: Colour

**Files:** Create `found-compositions/paint.js`. Modify `taste.js`. Test: the smoke suite.

**Interfaces**

- Consumes: `Composition`
- Produces:
  - `rankPaintings(composition: Composition): Painting[]` with `Painting = { palette: string[], fills: string[] }`, `fills` parallel to `shapes`, closest first, unusable palettes left out
  - `toSVG(composition: Composition, painting: Painting, options?: { width?: number, height?: number, visible?: number }): string` — `visible` = how many shapes are filled, smallest first; default all
  - `PALETTES: string[][]` and `CSS_COLOURS: Record<string, { hex: string, words: string }>` in `taste.js`, the latter covering every name used plus `rebeccapurple`

- [ ] **Step 1: Write failing tests**

```ts
test('there are 24 palettes of two or three known names', …)
test('neighbours never match and every palette colour is used', …) // all paintings of a 5-shape scene
test('fills follow the light and dark order of the source', …)
  // dark, mid and light shapes with [tomato, gold, black] → black, tomato, gold
test('two shapes only get two-colour palettes', …)
test('a greyscale source ranks by lightness alone', …)
  // hue-shifting a palette at equal L does not change its distance
test('the SVG has solid fills only', …)  // no opacity, filter, gradient or image
test('visible: 1 paints only the smallest shape', …)
```

- [ ] **Step 2:** Run. Expected: the new tests fail.
- [ ] **Step 3: Add the draft palettes** to `taste.js`:

```js
export const PALETTES = [
  ['tomato', 'gold', 'black'],
  ['royalblue', 'tomato', 'white'],
  ['black', 'white'],
  ['seagreen', 'white', 'black'],
  ['gold', 'royalblue', 'white'],
  ['orangered', 'midnightblue'],
  ['yellow', 'black'],
  ['crimson', 'pink', 'white'],
  ['darkorange', 'navy', 'ivory'],
  ['dodgerblue', 'forestgreen'],
  ['hotpink', 'orangered'],
  ['rebeccapurple', 'gold', 'white'],
  ['chocolate', 'khaki', 'black'],
  ['firebrick', 'lightgrey'],
  ['dimgray', 'whitesmoke', 'black'],
  ['steelblue', 'linen', 'black'],
  ['olivedrab', 'gold', 'ivory'],
  ['lightskyblue', 'white', 'tomato'],
  ['teal', 'salmon', 'white'],
  ['slategray', 'white', 'crimson'],
  ['indigo', 'orange'],
  ['limegreen', 'blue', 'white'],
  ['darkslategray', 'wheat', 'orangered'],
  ['mediumvioletred', 'lightpink', 'black'],
];
```

- [ ] **Step 4: Implement `paint.js`.** For each palette, try every assignment that uses all its colours with no matching neighbours. Placement cost is the area-weighted squared difference in lightness, with source and palette lightness each stretched to 0..1. Palette distance is the area-weighted OKLab distance between each shape and its fill (L only when every source chroma is under 0.03). Ties break by palette order. The SVG viewBox is `0 0 1280 720`: a full rectangle in the largest shape's fill, then shapes largest to smallest. Beneath each smaller shape, stroke its shared borders 4 px wide in the larger neighbour's own fill, so the smaller shape covers half and no seam shows; it reads as fill, not outline.
- [ ] **Step 5:** Add a seam check to the bench: render each fixture's SVG with `sharp` at 3840 × 2160, and confirm that every pixel is a palette colour or a blend of the two colours meeting there. Expected: 0 stray pixels.
- [ ] **Step 6:** Run: 42 passed. Commit `feat(found-compositions): fill shapes from hand-kept palettes`.

### Task 8: Naming

**Files:** Modify `found-compositions/paint.js`, `taste.js`. Test: the smoke suite.

**Interfaces — Produces:**

- `formOf(shape: Shape): 'Disc'|'Curve'|'Diagonal'|'Band'|'Corner'|'Panel'|'Form'`
- `titleOf(composition: Composition, painting: Painting): string`
- `createNamer(): (key: string, title: string) => string` — adds numerals; the same key keeps its name
- `fileNameOf(title: string): string` — `tomato-curve-with-gold-and-black`
- `FORMS` in `taste.js`: the form words in the spec's table order

- [ ] **Step 1: Write failing tests**

```ts
test('each form in the table is recognised', …)  // one traced scene per row, Disc to Form
test('three discs are Discs', …)                 // title starts '{Colour} Discs with'
test('the title reads as the spec does', …)      // 'Tomato Curve with Gold and Black'
test('two colours drop the and', …)              // 'Yellow Panel with Black'
test('the background never names the piece', …)  // curved background, square panel → Panel
test('rebeccapurple reads as Rebecca Purple', …)
test('a repeated title gets a numeral and a revisit keeps its own', () => {
  const name = createNamer();
  assert.equal(name('a', 'Gold Panel with Black'), 'Gold Panel with Black');
  assert.equal(name('b', 'Gold Panel with Black'), 'Gold Panel with Black II');
  assert.equal(name('a', 'Gold Panel with Black'), 'Gold Panel with Black');
});
```

- [ ] **Step 2:** Run (fail), then implement from the spec's table. Edge shares count only edges with `onFrame: false`. A near-perfect circle is all arcs, with radii and centres agreeing within 4% of the radius. Band thickness is measured across its span. If the main form's colour is also used elsewhere, it is not repeated after "with".
- [ ] **Step 3:** Run: 49 passed. Commit `feat(found-compositions): name the paintings`.

### Task 9: The page, without animation

**Files:** Create `found-compositions/index.html`, `stage.js`, `found-compositions/example.json`. Modify `intake.js`, `scripts/found-compositions-bench.ts`.

**Interfaces**

- Consumes: the worker messages, `readImage`, `fileFrom`, `rankPaintings`, `toSVG`, `titleOf`, `createNamer`, `fileNameOf`
- Produces: `show(state)` in `stage.js`, where state is `'drop' | 'searching' | 'painting' | 'source' | 'message'`; Task 10 animates between them

- [ ] **Step 1:** Add a `--example` flag to the bench that writes the varun.ca fixture's best composition and painting to `example.json`. Run it.
- [ ] **Step 2: Write a failing test** for `createLatest(): { next(): number, isCurrent(id: number): boolean }` in `intake.js`: after two `next()` calls the first id is not current. Implement; every worker message with a stale id is ignored.
- [ ] **Step 3: Build the page.** The stage is the largest 16:9 box that fits. Beneath it: title (`#111`, 600), provenance in small `#767676` tabular text (`photo.jpg, 783, 641, 112 × 63`), and buttons Next, Repaint, Reveal, Save, New image. Drop anywhere, paste, and click to browse all lead to `readImage`. Exact copy:
  - Drop screen: `Drop an image`
  - No composition: `No composition here. Try something with harder edges.`
  - Not decodable: `This browser can’t open that file. Try a JPEG, PNG or WebP.`
  - No file in the drop or paste: `That wasn’t an image file.`

  The last two leave the current screen as it is. Next wraps after the last composition, Repaint after the last painting. Reveal toggles to "Close in". Buttons are real `<button>`s with visible focus, and the title is an `aria-live="polite"` region.

- [ ] **Step 4: Save** downloads `<fileNameOf(title)>.svg` and `.png`. The PNG draws the SVG to a 3840 × 2160 canvas.
- [ ] **Step 5: Verify in the browser** on :5190: all six fixtures by drop, browse and paste; every button; a second drop mid-search shows only the second image; a PDF and a dragged text selection show their messages; an EXIF-rotated JPEG is upright; a generated 6000 × 5000 image completes; saved files have the right size and name; the network panel shows only local files.
- [ ] **Step 6:** Run: 50 passed. Commit `feat(found-compositions): the page`.

### Task 10: Animation

**Files:** Modify `found-compositions/stage.js`, `index.html`.

- [ ] **Step 1: Search.** The image fills the screen. The `searched` frames flash in scoring order over 2 s, one outline at a time. If detection takes longer, the last frame holds; no invented frames.
- [ ] **Step 2: Find.** The winner holds 0.5 s, the rest dims, then the view moves in over 1.4 s, ease in-out, until the frame fills the stage.
- [ ] **Step 3: Fill.** `toSVG` with `visible` 1 to n, 0.35 s apart, hard cuts, background last. Then the title.
- [ ] **Step 4: Reveal** runs it backwards: colour drains largest first in hard cuts, then zooms out. Next and Repaint cut straight to the painting.
- [ ] **Step 5:** With `prefers-reduced-motion: reduce`, skip from image to finished painting, and Reveal cuts.
- [ ] **Step 6: Verify in the browser:** full run on two fixtures; reduced motion emulated; New image and a fresh drop in the middle of each phase leave no stray timers or overlays.
- [ ] **Step 7:** Commit `feat(found-compositions): show the search and the fill`.

### Task 11: Acceptance and docs

**Files:** Modify `AGENTS.md`. Create `found-compositions/README.md`.

- [ ] **Step 1:** Ask Varun for the six photos if they are not in `fixtures/`.
- [ ] **Step 2:** Work through the spec's "Done when" list on all 12 images. Report each line with its evidence. Whether frames are worth keeping, and whether any lettering got through, are Varun's to judge.
- [ ] **Step 3:** Write a short README (run it, debug view, bench, how to edit `taste.js`) and an `AGENTS.md` reference section pointing to it, noting that `verify-sketch` does not apply because it is not an ssam sketch.
- [ ] **Step 4:** Commit `docs(found-compositions): how to run and tune it`.
