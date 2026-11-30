# serac-pipes-dense

A still landscape made of pipes. A seeded height field becomes a stepped terrain, and Nalee walkers
lay long straight strokes over its surface, each one running down or up the slope until it has to
turn, then stopping. The pixel engine draws the strokes as shaded cylinders on solid ground boxes,
and colour, shadow and haze passes make it read like a photograph of a mountain massif.

```sh
VITE_SKETCH="sketches/serac/serac-pipes-dense" npm run dev
```

The canvas is 1080 × 1080 and does not animate. Each change in the panel rebuilds only the stages
it affects, a slice at a time, so the tab stays responsive; the previous frame stays on screen
until the new one is finished.

Two environment variables exist for renders (`npm run cloud:render`):

- `VITE_PIPES_SEED=<seed>` pins the seed.
- `VITE_PIPES_CONFIG='{"colour":{"haze":{"amount":0}}}'` merges JSON into the config at load,
  objects key by key and arrays by index, so a render can use panel settings without the panel.

With either set, the sketch neither reads nor writes saved panel values, and it builds the frame
in one go so `/export` gets the finished picture. Vite reads env variables when it starts, so run
`npm run cloud:stop` between renders with different values.

## How a frame is made

A frame is built in five stages, in order. A panel change restarts from the stage it belongs to:
a stroke setting reruns strokes, colour and draw, but keeps the terrain and view.

```mermaid
flowchart LR
  terrain --> view --> strokes --> colour --> draw
  draw --> ground --> pipes --> edges --> shadow --> haze --> present
```

**Terrain.** A height per column of an 80 × 80 footprint. The default `massif` style is one
noise-warped cone stretched into a long crest, with ridged spurs slanting down its flanks (the
troughs between them are the gullies), a rough crest and low foothills. The `hills` style sums
three noise layers (broad hills, ridged ridges, fine detail) and 24 Gaussian peaks. Either way the
height is stretched to whole lattice levels (30 for the massif, 16 for hills), and the slope at
each column is kept for later stages. The seed's three colour draws are taken here too, after the
terrain's, so a seed keeps its colours whatever the terrain settings.

**View.** A fixed isometric camera at a fixed zoom (`px per cell`). The frame is placed like a
landscape photograph: it searches positions over the footprint and puts the highest point of the
skyline at a set place in the frame, keeping only positions where the terrain runs off the left,
right and bottom edges. Only columns within 1.5 cells of the frame are built from here on.

**Strokes.** The lattice is only the terrain's skin: each column's top cell plus the riser cells
down to its lowest neighbour's top. Walkers move on this skin. Each stroke picks the grid axis
nearest the fall line where it starts (on nearly flat ground a noise flow field takes over),
keeps that heading, steps up or down risers on the way, and stops where the slope has swung
toward the other axis or the way ahead is taken. New strokes start where the longest stroke would
fit, so long strokes are laid first and short stubs and single balls fill what is left.

**Colour.** Each cell gets a colour band. By default the band comes from the ground's material:
steep ground goes to the dark end of the ramp, gentle ground to the middle, and drainage lines
(where much uphill ground drains through) to the pale end. This field is computed on a fixed grid
at density 1, so it is the same at every density. Over the band, a hillshade lifts or drops
lightness by which way the slope faces, and each stroke gets a small fixed shift in lightness and
hue from a streak field, so side-by-side strokes read as streaked scree. The stage ends with every
pipe as a list of cylinders and balls, sorted nearest first.

**Draw.** The parts, in order:

- **ground**: one box per visible column, coloured as a darker shade of the band at each pixel's
  height, so the gaps between pipes read as shading on the slope.
- **pipes**: every cylinder and ball, nearest first; a piece whose screen box is already covered
  by something nearer in the depth buffer is skipped.
- **edges**: the engine's `shadeEdges`, which darkens depth breaks so overlapping pipes separate.
- **shadow**: cast shadows from a low sun turned 90° from the engine's light, plus one broad soft
  shadow band across the terrain. Shade darkens a pixel and keeps a little more of its blue and
  green.
- **haze**: pixels are mixed toward the sky colour by depth, from 35% of the way back to the
  farthest pixel.
- **present**: the buffer goes onto the canvas, scaled up by the buffer scale with no smoothing.

## How it uses Nalee

The walker rules are Nalee's: walkers move one cell at a time to a free neighbour on a 3D lattice,
a cell is taken once, all walkers step together each tick, new walkers spawn on free cells when
none can move, and the run stops at the fill target or a step cap. The sketch adds a steer rule
on top: a walker takes its stroke's next cell when that is free.

From `../nalee/nalee-3d` it imports only `DIRECTIONS` (the six neighbour offsets, whose order
decides ties), `makeWalker3`, and the `Node3`, `Rng` and `Walker3` types. It does not call
`createNalee3dSystem`. Instead it runs its own loop on the compact skin, written to reproduce that
system step for step as `serac-pipes` drives it: the same spawns, ticks, respawns, fill target,
step cap and tie picks. The loop is faster because a tick visits only the walkers still alive and
the next cell of each stroke is cached.

## Density

The `density` slider (0.5 to 24, default 3) sets how many cells make up one density-1 cell. The
footprint, height and frame are stretched by the same factor, and every other setting keeps its
density-1 meaning (noise is sampled at density-1 coordinates, band edges and the material field
come from density-1 data, slopes stay in levels per density-1 cell). So the same mountain sits in
the same place at every density; only the cells and strokes get smaller.

At density 3 a pipe is about 3.4 buffer pixels across. As density rises, pipes thin and less bare
ground shows between them; the readout's `ground shows` line gives the share of the frame and
adds "solid bands" once it falls under 1%. Past that point the weave is gone and the picture is
bands of colour.

Pipes are never drawn thinner than 1.5 pixels across (`MIN_PIPE_PX`, a 0.75 px radius), so a
lone stroke stays a connected line. With the default zoom and pipe radius this minimum takes over
from about density 6.7.

The clamp keeps a rebuild within about ten seconds. Before building, the sketch counts the skin
at density 1 and predicts the dense count; it lowers the density 0.01 at a time until the
predicted skin is at most 3.4 M cells, the terrain work at most 110 M terms and the footprint at
most 4 M columns. Density 1 and below is never lowered. When the clamp acts, the `density
(lattice)` readout says "held from" the requested value.

## The panel

Values that differ from the defaults (the seed included) are saved in localStorage under
`sketchbook-ssam:serac-pipes-dense:v11` and restored on reload. **Reset to defaults** restores
everything except the seed.

- **density**: see above.
- **Seed**: the seed text and **New seed**.
- **Terrain**: `style` (`massif (photo)` or `hills (before)`), footprint size and skirt base.
  - **massif**: height levels, where the summit sits across the frame and in the footprint,
    crest length, flank width, profile, gully depth, spur scale and slant, crest jag, foothills
    and outline warp.
  - **hills**, **ridges**, **detail**, **peaks** (hills style only): each layer's scale and
    strength; the peaks' count, radius, strength and edge inset.
- **Strokes**: start walkers, respawn count, fill share, the slope at which the fall line takes
  over from the flow field, flow scale, heading hold (how far the slope may swing before a stroke
  ends) and pipe radius.
- **Colour**:
  - `mode`: `ramp` (one rampensau ramp, dark basins to pale peaks) or `pico8 sweep` (five PICO-8
    colours picked per seed by a hue sweep, as in `serac-pipes`).
  - `colour by`: `material (photo)` or `height (before)`, plain bands by height.
  - **material**: the slopes counted as gentle and steep (the massif has its own pair), the tone
    each gets, slope reach, the drainage area that counts as half pale, its softness and strength,
    and a final blur.
  - **ramp**: `preset` (`muted (photo)`, `vivid (before)`, or `custom` once moved), band count,
    the per-seed start-hue range or a pinned hue, hue turns, saturation and lightness at each end
    with their easings, and whether the ramp is read as OKLCH or HSL.
  - **pico8 sweep**: start hue, step per seed or pinned, the steps to pick from, the chroma
    cut-off, and colours to exclude.
  - `terrain darken` and `terrain floor L`: how much darker the ground is than its band.
  - **slope shade**: `preset` (`broad (photo)` or `subtle (before)`), steps, lightness per step,
    the slope that gets full shade, reach, and whether the sun or the engine's light lights it.
  - **shadow**: strength, sun turn and height, softness, reach and coolness; **band**: the
    cloud-shadow band's strength, width and angle. Both strengths at 0 turn the pass off.
  - **streaks**: lightness and hue range, streak width and length, and each stroke's own share.
  - `ground` on or off, and `ground colour`: `by band` or `single shade` (the earlier look, the
    whole ground in the darkest band's shade).
  - `sky`: `from palette` (a pale tint of the bands; `sky hue`, `sky light` and `sky chroma` set
    it), `colour` (a fixed colour, by default the photo's cream) or `from ground` (the earlier
    sky, derived from the ground shade).
  - **haze**: amount (0 turns it off) and where it starts.
- **View**: px per cell (zoom), `peak across (hills)`, `peak down`, and the buffer scale (1× is
  the finest; 2× and up give chunkier pixels).
- **Readout**: progress, band colours, material shares, terrain and sky colours, the effective
  density, pipe width in pixels, how much ground shows, and timings per stage.

To get back the looks before the photo work, use `vivid (before)`, `pico8 sweep`,
`height (before)`, `hills (before)`, `subtle (before)` with both shadow strengths at 0, streak
amounts at 0, haze at 0, `single shade` ground, and the `colour` or `from ground` sky.

## Lineage

- `../nalee/sketches/pipes-3d.ts`: Nalee walkers as pipes in a 16-cell cube, after the Windows
  3D Pipes screensaver; animated growth, hold and dissolve, with a random palette.
- `serac-pipes.ts`: the walkers move onto a terrain's skin as long straight strokes following the
  slope, coloured by height in PICO-8; a still image at density 1 (range 0.5 to 3), driven through
  `createNalee3dSystem`, with a new seed on every reload.
  Run it with `VITE_SKETCH="sketches/serac/serac-pipes" npm run dev`.
- `serac-pipes-dense.ts`: a fork of `serac-pipes` with its own faster walker loop and a chunked
  build, density up to 24 at one canvas pixel per buffer pixel, ramp and material colour, slope
  shade, cast shadow, streaks, haze, the massif terrain, and saved panel values.

## Credits

- The idea of strokes following a terrain comes from Matt DesLauriers' Serac
  (https://mattdesl.substack.com/p/serac).
- The pixel engine in `src/pixel-engine` is ported from pixel-plays
  (https://github.com/winkerVSbecks/pixel-plays), MIT licence.
- Colour ramps come from meodai's rampensau (`generateColorRamp`).
- The `pico8 sweep` mode uses the PICO-8 palette (from `src/colors/found`).

## Known limits

- Strokes follow the grid's two axes, not the true fall line: a stroke runs along whichever axis
  is nearer the slope and ends rather than bend.
- Every surface has the same weave: rock, scree and gullies differ only in colour.
- The engine's own shading pulls shadows toward violet and lit faces toward warm yellow, so the
  rendered colours drift from the ramp, and bright crest highlights can come out lighter than the
  sky.
- The default massif frame is dark overall, because steep ground shows mostly riser walls and
  shaded faces.
- The sketch has no smoke test of its own. Check changes by rendering a fixed seed before and
  after.
