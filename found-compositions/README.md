# Found compositions

Drop an image. Code finds a 16:9 composition in it, fills the shapes with two or three flat CSS colours, and names it. No AI runs, nothing is random, and images never leave the browser.

## Run it

```sh
npx vite --port 5190 --strictPort
```

- The piece: <http://localhost:5190/found-compositions/>
- Debug view: <http://localhost:5190/found-compositions/debug.html>

## Edit the taste

`taste.js` holds every artistic choice: score weights, palettes, colour names and form words. The debug view has a slider for each weight, and "Copy weights" gives a line to paste over `WEIGHTS`. Colours in a palette must be listed in `CSS_COLOURS`.

## Files

| File                                  | Does                                                 |
| ------------------------------------- | ---------------------------------------------------- |
| `detect.js`                           | Runs the four steps below; `worker.js` wraps it      |
| `flatten.js`                          | Melts texture, smooths, reduces to twelve colours    |
| `regions.js`                          | Joins colours into regions and dissolves lettering   |
| `score.js`                            | Scores every frame, then the traced shapes           |
| `trace.js`                            | Turns borders into shared lines, arcs and curves     |
| `paint.js`                            | Chooses palettes, writes the SVG, names the painting |
| `index.html`, `stage.js`, `intake.js` | The page                                             |
| `example.json`                        | The painting on the empty screen                     |

## Check it

```sh
npx tsx scripts/found-compositions-smoke.ts   # tests, also part of npm run test
npx tsx scripts/found-compositions-bench.ts   # timings, repeatability, seams
```

The bench reads images from `fixtures/`, which is not committed because the images belong to other people.

Known limit: one large letter or logo standing alone can be taken for a shape.
