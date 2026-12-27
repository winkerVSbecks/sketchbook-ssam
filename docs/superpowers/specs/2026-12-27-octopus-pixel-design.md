# Isometric pixel octopus

**Status:** approved 2026-12-27, built

## Intent

A pixel art version of `src/sketches/tentacle/octopus.ts`: isometric, in the look of
`src/pixel-engine`, but more detailed than what the engine has drawn so far. Varun's words:
"isometric. Similar to the engine I have. But more detailed."

New file: `src/sketches/tentacle/octopus-pixel.ts`. The original sketch is not changed.

## Goals

- One octopus resting on the seabed, all eight arms readable, built from true 3D geometry.
- The detail is in the animal: cups, mottling, a paler underside, eyes, arms shading each other.
- A seamless 8-second loop.

## Non-goals and anti-goals

- No scenery (sand, pebbles, diorama block), and no change to the shared engine.
- It must not look like a vector drawing with a dither filter over it (`standard-dither.ts`).

## Approaches

All three use the pixel engine, and differ in pose:

1. **On the seabed (picked by Varun).** Every arm shows, curls turn the cups to the viewer, and
   cast shadows give weight. Furthest from the original's hanging silhouette.
2. **Floating.** Closest to the original, but front arms hide back arms and fewer cups show.
3. **Diorama block.** Most detail, but the scenery competes with the animal.

## Design

- **Buffer:** 540 x 540 shown at 2x with nearest-neighbour sampling, as in the Serac sketches. A
  pane option switches to 360 (3x).
- **Arms:** eight, spaced round the body with seeded jitter. Each 3D spine leaves under the mantle,
  runs outward along the ground, then its tip lifts and rolls into a spiral. Reuses the original's
  length, curl, curl tightness, wobble and taper controls. Wobble is zero at the root and grows
  toward the tip. Drawn as closely spaced, tapering spheres.
- **Mantle:** a tall dome of stacked spheres, tilted slightly back, narrowing where it meets the
  arms, with a gentle bob. Two raised eyes face the viewer, with drifting pupils.
- **Cups:** two staggered rows along each arm's underside, shrinking toward the tip. Each is a rim
  and a dark hollow, and shows only where the arm turns its underside to the viewer.
- **Skin:** mottling fixed to the body, so it travels with the arm and does not shimmer.
- **Colour:** `cuspPalette` as in the original: its ground tints the seabed, one hue leads the skin
  and the others accent it. Stay in P3 if the buffer allows, otherwise use sRGB.
- **Light:** engine ramps, Bayer dither, depth edges and cast shadows, plus darkening where arms
  cross or touch the body.
- **Motion:** every moving term repeats a whole number of times per loop. Frame stepping is a pane
  control, 12 fps by default.
- **Pane:** the original's controls where they still apply, plus resolution, frame rate and seed.

## Checks

`verify-sketch` on stills at several points in the loop and with several seeds, first frame against
last for the loop, frame time in the browser, then `npm run test && npm run typecheck`.

## Left to the builder

Exact proportions, mottling pattern, ramp tuning, and how cups are rasterised.
