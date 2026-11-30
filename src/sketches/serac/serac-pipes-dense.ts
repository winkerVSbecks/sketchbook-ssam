import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { clampChroma, clampRgb, formatHex, oklch } from 'culori';
import { generateColorRamp } from 'rampensau';
import { Pane } from 'tweakpane';
import { logColors } from '../../colors';
import { pico8 } from '../../colors/found';
import {
  bayerAt,
  clamp,
  clear,
  COS,
  createTarget,
  cylinder,
  hexColor,
  noise,
  present,
  project,
  R2,
  rampOf,
  rgb,
  shadeEdges,
  SIN,
  sphere,
} from '../../pixel-engine';
import type { Color, PixelTarget, Vec3 } from '../../pixel-engine';
import { DIRECTIONS, makeWalker3 } from '../nalee/nalee-3d';
import type { Node3, Rng, Walker3 } from '../nalee/nalee-3d';

/**
 * Nalee pipes over a layered-noise landscape, after Matt DesLauriers' Serac:
 * strokes trace a 3D terrain along its slope and hide behind its hills.
 *
 * A height field is summed from three seeded noise layers (broad hills, ridged
 * mid-scale ridges, fine detail) plus a few emphasised peaks, then quantised to
 * whole lattice levels. The lattice is only the terrain's skin: the top cell of
 * every column, plus the riser cells down to its lowest neighbour's top, so the
 * skin is six-connected and a walker can climb or drop a step. Each walker is
 * one long straight stroke: it holds the grid axis nearest the fall line (a
 * gentle noise flow field where the ground is nearly flat), climbs or drops the
 * risers on its way, and stops rather than turns. Strokes are laid longest
 * first; once no long one fits, short stubs and lone balls fill every cell left.
 *
 * Colour is elevation, in the PICO-8 palette: five of its hued colours, picked
 * per seed by a hue sweep (see `config.colour`), take height bands by lightness: dark
 * low, light high, always. The sweep only chooses which colours a seed gets;
 * they are sorted by OKLCH lightness, darkest in the basins and lightest on the
 * peaks (bands split at quantiles of the column heights, so each colour covers
 * a like share of the ground). Colour is set per cell, so a stroke changes colour as it climbs
 * through a band edge, halfway between the two cells. Over that, a hillshade:
 * each cell's colour is lifted or dropped a little in OKLCH lightness by which
 * way its hill's slope faces the engine's light, so hills get a lit side and a
 * shaded side without losing their bands.
 *
 * Fixed isometric view, cropped like a landscape photograph: the footprint is
 * larger than the frame, so the terrain runs off the left, right and bottom
 * edges, and the view is placed on the skyline's highest point near the back,
 * so ridges and peaks stand against empty sky in the upper part (see `config.view`).
 * Only columns in or near the frame join the lattice and the ground. The pixel
 * engine draws cylinders and ball joints into a 540² depth-buffered buffer
 * shown at 2× with nearest-neighbour sampling (see `config.view`). The ground itself is
 * solid: one box per column (lit top, two shaded sides) drawn first, each
 * pixel a deeper shade of the band at its height (see `config.colour.groundMode`
 * and `darken`), dark enough that the pipes stand out, light enough that its
 * three faces read as three tones; a hill hides the pipes and ground behind it.
 * Pipes rest on the box tops, and riser pipes run down the step faces.
 *
 * A still image: every stroke is drawn fully grown, once.
 *
 * This fork adds a second colour mode, the default: `ramp`, where the bands
 * come off one rampensau ramp (`generateColorRamp`) run dark to light from the
 * basins up, so at high density many thin bands read as a hypsometric gradient
 * (see `config.colour.ramp`). `pico8` is the parent's hue sweep, unchanged.
 * The ramp opens on the `muted` preset, the colour world of a photograph of a
 * mountain massif: a narrow, low-chroma sweep from warm rust-grey basins to
 * pale sage-grey peaks under a pale sky tinted from the ramp itself, so it
 * changes with each seed's colours (`config.colour.sky`; the photo's fixed
 * cream is the `colour` option); the `vivid` preset and the `from ground` sky
 * give back the look before it. By default a cell's place on the ramp is
 * its material, not its height: steep rock dark, gentle ground mid, and
 * drainage lines and the fans under long slopes palest, as in the photo
 * (`config.colour.source`; `height` gives back the bands by height). Each stroke's
 * colour is then moved a little in lightness and hue, the same all along the
 * stroke, by a streak field that strokes side by side share, plus a grain of
 * their own, so slopes read as streaked scree down the fall line
 * (`config.colour.streaks`; amount 0 is the look before). Last, distant
 * terrain fades toward the sky colour by its depth, as far ridges do in haze
 * (`config.colour.haze`; amount 0 is the look before). Before the haze,
 * slopes take a broad hillshade and the terrain casts soft shadows from a low
 * sun, with one broad shadow band across it, darkening and cooling a little
 * as the photo's shade does (`config.colour.shadow`; the `subtle` slope shade
 * and both strengths 0 are the look before).
 *
 * The high-density fork of `serac-pipes.ts`: it opens at density 3 with one
 * canvas pixel per buffer pixel (pipes ~1.7 px across, the weave), keeps the
 * pane's values (seed included) across reloads in localStorage, with a reset
 * to defaults, and reads out how long each build and draw stage takes.
 */

/** PICO-8's official names, in index order (as noted in `found.ts`). */
const PICO8_NAMES = [
  'black', 'dark-blue', 'dark-purple', 'dark-green', 'brown', 'dark-grey', 'light-grey', 'white',
  'red', 'orange', 'yellow', 'green', 'blue', 'lavender', 'pink', 'light-peach',
];

/** The canvas is SIZE² canvas px. */
const SIZE = 1080;

type ColourMode = 'ramp' | 'pico8';
type GroundMode = 'band' | 'single';
type RampSpace = 'oklch' | 'hsl';
type SkyMode = 'palette' | 'colour' | 'derived';
/** Which band's hue the `palette` sky takes (see `paletteSky`). */
type SkyHue = 'dark' | 'light' | 'complement';
/** What picks a cell's place on the ramp: its material (slope and drainage) or its height. */
type ColourSource = 'material' | 'height';
/** A named set of ramp values, or `custom` once any of them is moved off every preset. */
type RampPresetName = 'muted' | 'vivid' | 'custom';

/** The ramp's easing choices, all rising from 0 to 1, so a rising range stays rising. */
const EASINGS = {
  linear: (x: number) => x,
  'in 1.5': (x: number) => x ** 1.5,
  'in 2': (x: number) => x * x,
  'out 2': (x: number) => 1 - (1 - x) ** 2,
  'in-out sine': (x: number) => -(Math.cos(Math.PI * x) - 1) / 2,
};
type EasingName = keyof typeof EASINGS;

/** The ramp values a preset sets; bands and the pinned start hue are left alone. */
type RampPreset = {
  hueFrom: number;
  hueTo: number;
  hueCycles: number;
  hueEasing: EasingName;
  satStart: number;
  satEnd: number;
  satEasing: EasingName;
  lightStart: number;
  lightEnd: number;
  lightEasing: EasingName;
  space: RampSpace;
};

/**
 * `muted` is read off the reference photograph (OKLCH, rock below the sky
 * line): its pixels sit at hue 60–130 (three quarters of them 75–120), chroma
 * 0.01–0.03, L 0.40 (deciles' darkest) to 0.74 (lightest), the darks warm
 * (rust-grey, h ~65–85) and the mid and pale rock cooler (sage-grey, h ~95–115).
 * The engine's own shading then pulls every shadow toward violet and every
 * highlight toward a warm yellow (a drawn sage at h 120 reads near h 100), so
 * the ramp is aimed past the photo's hues: the seed's start hue is held to
 * 60–80 (rust-grey) and the ramp turns +79° (0.22 of a turn) to the peaks
 * (139–159, sage to teal-green): every seed stays in that one family.
 * Chroma 0.084 → 0.108 (sat × 0.4), about three and a half times the
 * photo's, at the user's request for more colour: low ground reads rust-olive
 * and high ground teal-sage, two clearly different colours (the wider sweep
 * keeps them apart; at 0.17 both ends drift to olive). The palette is
 * greener and richer than the photo on purpose. Light 0.46 → 0.78 is the photo's rock range; the engine's
 * shading still widens it (rendered L ~0.26–0.87), and the peaks stay under
 * the sky (L 0.91).
 *
 * `vivid` is the ramp as it was before the preset: the whole wheel for the
 * start hue, a third of a turn, rich lowlands to pale near-white peaks.
 */
const RAMP_PRESETS: Record<Exclude<RampPresetName, 'custom'>, RampPreset> = {
  muted: {
    hueFrom: 60,
    hueTo: 80,
    hueCycles: 0.22,
    hueEasing: 'linear',
    satStart: 0.21,
    satEnd: 0.27,
    satEasing: 'linear',
    lightStart: 0.46,
    lightEnd: 0.78,
    lightEasing: 'linear',
    space: 'oklch',
  },
  vivid: {
    hueFrom: 0,
    hueTo: 360,
    hueCycles: 1 / 3,
    hueEasing: 'linear',
    satStart: 0.36,
    satEnd: 0.12,
    satEasing: 'linear',
    lightStart: 0.45,
    lightEnd: 0.95,
    lightEasing: 'linear',
    space: 'oklch',
  },
};

/** The preset whose every value `ramp` holds, or `custom`. */
function presetOf(ramp: RampPreset): RampPresetName {
  const names = Object.keys(RAMP_PRESETS) as Exclude<RampPresetName, 'custom'>[];
  const keys = Object.keys(RAMP_PRESETS.muted) as (keyof RampPreset)[];
  return names.find((name) => keys.every((k) => RAMP_PRESETS[name][k] === ramp[k])) ?? 'custom';
}

/** A named set of slope-shade values, or `custom` once any of them is moved off every preset. */
type ShadePresetName = 'broad' | 'subtle' | 'custom';

/**
 * The hillshade's values (see `hillshade`): reach in density-1 cells, full-shade
 * slope, steps, L per step, and whether its light turns with the cast shadow's sun.
 */
type ShadePreset = {
  shadeReach: number;
  shadeFull: number;
  shadeSteps: number;
  shadeStep: number;
  shadeSun: boolean;
};

/**
 * `subtle` is the hillshade as it was: slopes read over ±2 cells, ±0.06 L in
 * all, lit from the engine's own light. `broad` reads them over ±5 cells, so
 * whole flanks shade as one rather than each knoll, spans ±0.15 L, so a flank
 * turned from the light reads as in shade, as in the reference photograph,
 * and is lit from the cast shadow's sun (`config.colour.shadow.sun`), so
 * slope shade and cast shadow agree.
 */
const SHADE_PRESETS: Record<Exclude<ShadePresetName, 'custom'>, ShadePreset> = {
  broad: { shadeReach: 5, shadeFull: 0.6, shadeSteps: 6, shadeStep: 0.025, shadeSun: true },
  subtle: { shadeReach: 2, shadeFull: 0.5, shadeSteps: 3, shadeStep: 0.02, shadeSun: false },
};

/** The shade preset whose every value `c` holds, or `custom`. */
function shadePresetOf(c: ShadePreset): ShadePresetName {
  const names = Object.keys(SHADE_PRESETS) as Exclude<ShadePresetName, 'custom'>[];
  const keys = Object.keys(SHADE_PRESETS.broad) as (keyof ShadePreset)[];
  return names.find((name) => keys.every((k) => SHADE_PRESETS[name][k] === c[k])) ?? 'custom';
}

/** The cream of the reference photograph's sky: the mean of its sky pixels, OKLCH L 0.91, C 0.026, h 79. */
const PHOTO_SKY = '#ebe0cf';

/** One octave of the height field; its term is `amp × n(x·freq, y·freq)`, n in [-1, 1]. */
type NoiseLayer = {
  name: string;
  /** Cycles per lattice cell. */
  freq: number;
  amp: number;
  /** Ridged: 1 − 2|n|, sharp crests along the noise's zero lines. */
  ridged: boolean;
  /** Noise-space offset so layers sharing the seeded noise don't correlate. */
  offset: number;
};

/**
 * The terrain's shape: `massif` (default), one dominant mountain with a
 * jagged crest, spurs and gullies down its flanks and lower ridges in front,
 * after the reference photo (see `MassifLayer`); `hills`, the layered noise
 * and scattered peaks before it.
 */
type TerrainStyle = 'massif' | 'hills';

/**
 * One massif, in density-1 cells. Its body is a cone, stretched along the
 * frame's horizontal into a long crest that falls slowly to either side, and
 * falling fast toward the viewer and away; the cone's outline is warped by
 * noise so it is not an ellipse. Spurs are ridged noise stretched down the
 * fall line (and slanted, so they run diagonally down the face): crests are
 * the spurs, the troughs between them the gullies, and they cut the body by
 * up to `spurs` of its height. A finer ridged noise roughens the crest, more
 * near the top; `foothills` adds low ridged noise everywhere, which makes the
 * lower ridges in front.
 */
type MassifLayer = {
  /** Height levels the massif is stretched to (the hills' `levels` stays theirs). */
  levels: number;
  /** Where the summit sits across the frame, as a share from the left (the hills use `view.peakX`). */
  across: number;
  /** The summit's place in the footprint, as shares of it along x and y (jittered a little per seed). */
  x: number;
  y: number;
  /** Half the crest's length and half the flanks' width, in cells. */
  length: number;
  width: number;
  /** The cone's profile: 1 straight flanks, over 1 steep top and spreading foot. */
  shape: number;
  /** How deep the gullies between spurs cut, as a share of the height there. */
  spurs: number;
  /** Spur spacing across the fall line, cycles per cell. */
  spurScale: number;
  /** Spurs' slant off the fall line (cells across per cell down); its sign is per seed. */
  slant: number;
  /** Crest roughness, as a share of the summit's height. */
  jag: number;
  /** Low ridges everywhere, as a share of the summit's height. */
  foothills: number;
  /** Outline warp, in cells. */
  warp: number;
};

type PeakLayer = {
  count: number;
  /** Gaussian radius in cells. */
  radius: number;
  amp: number;
  /** Peaks keep this many cells away from the edge. */
  inset: number;
};

/**
 * Every tuneable value, grouped as the pane shows them. Changing a group
 * rebuilds from its stage on: terrain → view → strokes → colour → draw (see
 * `start` in the sketch).
 */
const config = {
  /** Seeds the terrain, the strokes and the colour draws. */
  seed: '',
  /**
   * Cells per density-1 cell: the same hills, in the same places and at the
   * same size in the frame, drawn with more, smaller cells and strokes. Every
   * other value keeps meaning "at density 1"; `densityScale` applies it when
   * the stages are built.
   */
  density: 3,
  terrain: {
    /**
     * Columns along x and y of the ground plane. Larger than the frame: at the
     * default zoom the frame is ~47 cells wide, and the footprint must reach
     * past its left, right and bottom edges wherever the skyline anchor lands.
     */
    grid: 80,
    /** Height levels: the lattice is grid × grid × levels. */
    levels: 16,
    /** The ground's far-edge skirt runs down to this level, so the block reads as solid. */
    base: -1.5,
    /** Summed in height units, then the total is stretched to the lattice levels. */
    layers: [
      { name: 'hills', freq: 0.045, amp: 1, ridged: false, offset: 0 },
      { name: 'ridges', freq: 0.09, amp: 0.35, ridged: true, offset: 37.1 },
      { name: 'detail', freq: 0.22, amp: 0.14, ridged: false, offset: 71.3 },
    ] as NoiseLayer[],
    // 24 is 3 peaks per 28 × 28 columns at grid 80
    peaks: { count: 24, radius: 3.2, amp: 0.9, inset: 5 } as PeakLayer,
    /** `massif` (default) or `hills` (the layers and peaks above, as before). */
    style: 'massif' as TerrainStyle,
    massif: {
      levels: 30,
      across: 0.52,
      x: 0.32,
      y: 0.32,
      length: 55,
      width: 26,
      shape: 1.3,
      spurs: 0.35,
      spurScale: 0.11,
      slant: 0.5,
      jag: 0.08,
      foothills: 0.12,
      warp: 6,
    } as MassifLayer,
  },
  strokes: {
    /** Walkers spawned at the start, and after every walker has stopped. */
    walkers: 1,
    respawn: 1,
    /** Share of the skin to cover; 1 fills every cell with stubs and lone balls at the end. */
    fill: 1,
    /** Gradient (levels per cell) at which the slope fully takes over from the flow field. */
    flat: 0.35,
    /** Flow-field frequency (cycles per cell). */
    flowFreq: 0.04,
    /**
     * Hysteresis on the heading: a stroke holds its grid axis until the other
     * axis's share of the wanted direction is this many times larger (1 would end
     * it the moment the fall line passes 45°; 1.3 lets it ride to ~52°).
     */
    hold: 1.3,
    /** In cells; ~5 buffer px across at the default zoom. Joints and caps match. */
    pipeRadius: 0.22,
  },
  /**
   * The height bands' colours come off a hue sweep, like `slashes.ts`: a start
   * hue stepped round the wheel by a fixed offset per band, each target matched
   * to the nearest unused PICO-8 colour by OKLCH hue. The sweep picks the set;
   * the band order is by lightness (see `pico8Palette`). Band 0 is the basins.
   */
  colour: {
    /** `ramp` (a rampensau ramp, see `ramp`) or `pico8` (the hue sweep below). */
    mode: 'ramp' as ColourMode,
    /**
     * Ramp mode: one `generateColorRamp` from the basins (band 0) to the peaks.
     * Hue starts at the start hue at the basins and travels `hueCycles` turns
     * (signed) by the peaks; saturation and lightness run from their start to
     * their end value, each through its easing. `space` reads the ramp's
     * [h, s, l] as OKLCH (l = L, s × 0.4 = chroma: lightness is perceptual, so
     * dark-to-light stays dark-to-light at any hue) or as HSL (rampensau's own
     * reading, where yellows are far lighter than blues at the same l). Either
     * way the bands are made non-decreasing in OKLCH L after conversion (see
     * `rampPalette`). Bands split at quantiles of the continuous height, so any
     * count gets like shares of the ground.
     *
     * Defaults: 12 bands and the `muted` preset (see `RAMP_PRESETS`): the
     * seeded start hue lands in `hueFrom`–`hueTo` (the seed's draw scaled
     * into that range; 0–360 is the whole wheel, as the `vivid` preset and
     * the ramp before it), so every seed opens in one muted family. Band 0 at
     * L 0.46 leaves the ground its full 0.12 darken above the 0.30 floor.
     * `preset` names the preset the values match, `custom` once moved off.
     */
    ramp: {
      preset: 'muted' as RampPresetName,
      bands: 12,
      seededHue: true,
      startHue: 140,
      ...RAMP_PRESETS.muted,
    },
    bands: 5,
    /** Start hue drawn per seed, or pinned to `startHue`. */
    seededHue: true,
    startHue: 0,
    /** Step drawn per seed from `steps` with a seeded sign, or pinned to `step` (signed). */
    seededStep: true,
    step: 45,
    /** Degrees per band the seed picks from, comma separated. */
    steps: '30, 45, 60, 72',
    /** OKLCH chroma below which a colour's hue means nothing: black, the greys, white. */
    minChroma: 0.04,
    /**
     * PICO-8 colours never picked, though hued: dark-blue (1, L 0.30) is so
     * dark that, as band 0, no deeper shade of it keeps the ground's three faces apart.
     */
    exclude: Object.fromEntries(PICO8_NAMES.map((name, i) => [name, i === 1])) as Record<string, boolean>,
    /** A band pushed further than this from its target by the no-duplicates rule is logged. */
    warnDegrees: 40,
    /**
     * The solid ground's base: a deeper shade of the seed's darkest band (band
     * 0), same OKLCH hue and chroma, `darken` lower in L, so the basin pipes
     * stand out on it and it changes with the palette. The engine ramp shades a
     * box's top ×1–1.1 (warm) and its sides ×0.84 and ×0.62 pulled toward a navy
     * cool tone; below about L 0.3 the sides merge with each other and with that
     * navy. So L never goes under `minL`.
     */
    darken: 0.12,
    minL: 0.3,
    /**
     * Hillshade (see `SHADE_PRESETS`): `shadeReach` is the gradient reach in
     * cells, so slopes are read at hill scale, not cell noise; `shadeFull` the
     * slope (levels per cell) toward or away from the light that gets the full
     * shift; `shadeSteps` the steps either side of flat and `shadeStep` the
     * OKLCH lightness of one; `shadeSun` lights it from the shadow's sun, not
     * the engine's light. `shadePreset` names the preset they match.
     */
    shadePreset: 'broad' as ShadePresetName,
    ...SHADE_PRESETS.broad,
    /**
     * Cast shadow, a pass over the finished buffer before the haze (so far
     * shadows fade with distance). A sun `sun` degrees round from the engine's
     * own light (0: shadows fall where the engine already shades; 90, the
     * default, a side light that leaves whole flanks in shade) and `height`
     * degrees up; a point is in shade when the terrain toward the sun, within
     * `reach` density-1 cells, rises above the sun's line. `softness` is the
     * penumbra as a slope (levels per cell) either side of the sun's: wide
     * and soft at 0.3, hard near 0. A slope turned from the sun more steeply
     * than its height shades itself, so whole flanks go dark. Shade multiplies
     * each pixel down by up to `strength` (ratios between pipes and ground
     * hold, so they stay apart) and keeps a little more of its blue and green
     * by `cool`, as the photo's shadows cool. `band` adds one broad soft
     * shadow across the terrain, as a passing cloud's: a low-frequency seeded
     * stripe `width` cells across, running `angle` degrees from the x axis
     * (0 runs down-right on screen), darkening by up to its own `strength`.
     * Both strengths 0 skip the pass: the look before.
     */
    shadow: {
      strength: 0.35,
      sun: 90,
      height: 24,
      softness: 0.25,
      reach: 24,
      cool: 0.1,
      band: { strength: 0.15, width: 10, angle: 0 },
    },
    /**
     * Streaks: every stroke's colour is moved by its own small, fixed amount,
     * the same all along the stroke, so neighbouring strokes differ and the
     * slopes read as streaked scree running down the fall line. The shift is
     * a streak field plus a per-stroke grain. The field is value noise read at
     * the stroke's middle, `width` density-1 cells across the stroke's axis and
     * `length` along it, so strokes side by side share a streak a few cells
     * wide at any density (a dense stroke alone is too thin to show). `grain`
     * is the share of each stroke's own random shift. `amount` is the largest
     * OKLCH lightness shift either way, `hue` the largest hue shift in
     * degrees; both 0 is the look before streaks. Field offsets and grain come
     * from a hash of the seed (see `streakShifts`), not the seeded streams, so
     * terrain, strokes and colours keep their draws.
     */
    streaks: { amount: 0.15, hue: 10, width: 2.5, length: 12, grain: 0.3 },
    /**
     * What sets a cell's band, its place along the ramp. `height` is the
     * bands by height, dark low and light high, as before. `material` (the
     * default) follows what the ground is made of, as in the reference
     * photograph: steep rock towards the dark end, gentle ground towards the
     * pale end, and drainage lines, where much uphill ground flows through,
     * palest. Ground and pipes read the same value. See `materialField`.
     */
    source: 'material' as ColourSource,
    /**
     * The material value, 0 (the ramp's dark end) to 1 (its pale end), on a
     * grid of density-1 quarter cells, so it is the same at every density.
     * Slope is levels per density-1 cell read over ±`reach` cells: below
     * `gentle` the ground is gentle and sits at `gentleTone`, above `steep`
     * it is rock and sits at `steepTone`, smoothly between. Drainage is the
     * uphill area, in density-1 cells, that flows through a point (water
     * split among the lower neighbours by slope, so it spreads on open
     * slopes and gathers in gullies); at `drainage` cells a point is
     * halfway to pale, over `drainSoft` doublings either side, and drainage
     * lifts it towards 1 by up to `drainStrength`. `soften` blurs the result
     * by that many density-1 cells, softening every transition. On the
     * default terrain slope runs ~0.3 (10th percentile) to ~1.5 (90th), so
     * about half the frame is steep; a point's own area is 1/16 cell and
     * ~3% of points gather over 3 cells, the gullies and the fans under
     * long slopes. Gentle tone 0.6 keeps summits and open ground mid-ramp,
     * so only drained ground reaches the pale end.
     */
    material: {
      gentle: 0.5,
      steep: 1.2,
      gentleTone: 0.6,
      steepTone: 0.05,
      reach: 1,
      drainage: 3,
      drainSoft: 1,
      drainStrength: 1,
      soften: 0.25,
      /**
       * The massif's own slope thresholds: it is about twice as steep as the
       * hills (30 levels to their 16), so at theirs 53–62% of the frame is
       * rock and it goes dark; at these 24–34% is (the hills: 42–52%), and
       * lit scree and gullies show between the rock faces. The tones and
       * drainage are shared.
       */
      massif: { gentle: 0.8, steep: 1.8 },
    },
    /** Draw the solid ground boxes. */
    ground: true,
    /**
     * `band`: each ground pixel is the band colour at its height, `darken`
     * lower (floor `minL`), banded exactly like the pipes on it, so the gaps
     * between pipes read as shading within the slope. A box's top takes its
     * column's band; its two walls take the band at each pixel's own height,
     * so a tall step or the skirt crosses bands as the riser pipes on it do.
     * `single`: every box in band 0's shade (the terrain readout), as before.
     */
    groundMode: 'band' as GroundMode,
    /**
     * The empty sky behind the terrain. `palette` (default): a pale tint of
     * the seed's own bands, OKLCH lightness `skyLight` and chroma `skyChroma`
     * at the hue `skyHue` picks (see `paletteSky`), so the sky follows the
     * palette in either colour mode and with any ramp. `colour`: `skyColour`,
     * its own colour (default the reference photo's cream). `derived`: as
     * before, pale or dark after band 0's ground shade, tinted with its hue
     * (see `backTone`).
     */
    sky: 'palette' as SkyMode,
    skyColour: PHOTO_SKY,
    skyHue: 'dark' as SkyHue,
    skyLight: 0.92,
    skyChroma: 0.03,
    /**
     * Haze: every drawn pixel (ground, pipes and their edges) is mixed toward
     * the sky colour by its distance from the viewer, the depth the engine
     * keeps per pixel. Distance is read as a share of the frame's own depth
     * range, 0 at the nearest drawn pixel and 1 at the farthest, so it means
     * the same at any density or zoom. Nothing is mixed nearer than `start`;
     * from there the mix rises linearly to `amount` at the farthest pixel.
     * `amount` 0 skips the pass: the look before haze. The sky is untouched.
     */
    haze: { amount: 0.4, start: 0.35 },
  },
  view: {
    /**
     * Buffer px per density-1 cell: 23 canvas px at pixel 1, the parent's zoom
     * (11.5 at pixel 2), so the frame crops the same landscape. A dense cell is
     * cell / density: ~7.7 px at density 3, pipes ~3.4 px across.
     */
    cell: 23,
    /**
     * Where the skyline's highest point sits in the frame, as shares of the
     * buffer from the left and from the top. The rest of the skyline falls away.
     */
    peakX: 0.65,
    peakY: 0.35,
    /** Canvas pixels per buffer pixel; SIZE is divisible by every option. 1 is the finest. */
    pixel: 1,
  },
};

/**
 * The density slider's range; the effective density is also held by
 * `densityScale`. At 24 the default settings take ~6–7 s to build and draw
 * (headless Chromium, seeds 424242 and 7), inside the ~10 s a redraw may take.
 */
const DENSITY = { min: 0.5, max: 24 };
/**
 * Limits that keep a build and draw within about ten seconds whatever the
 * other settings (measured in headless Chromium on the sliced build):
 *
 * - MAX_SKIN: skin cells in frame. Strokes, colour and pipes cost ~2.1–2.5 µs
 *   per cell, and they are most of the time. The count at a density is
 *   predicted before building, from a density-1 pass: in-frame skin per
 *   density-1 cell stays put as density rises (seed 424242: 4,740–4,760 × k²
 *   from density 3 to 24), so it is the density-1 count × k², plus 5%.
 * - MAX_TERRAIN: columns × (noise layers + peaks), the height field's work
 *   (~0.26 µs per column at 24 peaks, ~0.75 µs at 100).
 * - MAX_COLUMNS: the footprint's columns, for the per-column arrays' memory.
 *
 * The defaults at density 24: 2.74 M skin, 3.6 M columns, 97 M terrain
 * terms. The heaviest settings (footprint 160, 48 levels, view cell 4) hold at
 * about density 6. Density 1 or below is never held.
 */
const MAX_SKIN = 3.4e6;
const MAX_TERRAIN = 1.1e8;
const MAX_COLUMNS = 4e6;

/**
 * The thinnest a pipe is drawn, as a radius in buffer px: 1.5 px across. The
 * engine's `sphere` and `cylinder` already never cover less on screen, but
 * under it they disagree in depth (the cylinder fattens, the ball does not),
 * and the ground would sit a true radius under a fattened pipe and swallow its
 * lower edge. So the sketch draws every pipe at least this thick, and rests
 * it on the ground, lifts it off step faces and culls it at that radius.
 * A band 1.5 px across has a pixel centre in every 4-connected step along it
 * at any angle (√2 would do), so a lone pipe is a connected line however thin.
 */
const MIN_PIPE_PX = 0.75;

/** The pipe radius drawn, in dense cells: the configured one, but never under MIN_PIPE_PX on screen. */
function drawnRadius(k: number): number {
  return Math.max(config.strokes.pipeRadius, MIN_PIPE_PX / (config.view.cell / k));
}

/** The footprint and levels a build runs at, the cells per density-1 cell, and whether the density was held. */
type DensityScale = { k: number; grid: number; levels: number; held: boolean };

/**
 * The dense lattice for `config.density`. The footprint becomes
 * round((grid − 1) · d) + 1 columns, so its first and last columns stay on
 * the density-1 footprint's corners and `k = (dense grid − 1) / (grid − 1)` is
 * exact: dense column x is density-1 column x / k. The height is stretched by
 * the same k (not a separately rounded level count), so hills keep their
 * proportions; levels is whatever the stretched height needs. The density is
 * lowered, 0.01 at a time, until the predicted skin (`skin1`, the in-frame
 * skin at density 1, × k² × 1.05), the terrain work and the column count fit
 * MAX_SKIN, MAX_TERRAIN and MAX_COLUMNS.
 */
function densityScale(skin1: number): DensityScale {
  const { grid } = config.terrain;
  const levels = terrainLevels();
  const at = (d: number): DensityScale => {
    const dense = Math.max(2, Math.round((grid - 1) * d) + 1);
    const k = (dense - 1) / (grid - 1);
    return { k, grid: dense, levels: Math.round((levels - 1) * k) + 1, held: false };
  };
  const wanted = Math.min(Math.max(config.density, DENSITY.min), DENSITY.max);
  let d = wanted;
  let s = at(d);
  const terms =
    config.terrain.style === 'massif' ? MASSIF_TERMS : config.terrain.layers.length + config.terrain.peaks.count;
  const over = ({ k, grid: side }: DensityScale) =>
    skin1 * k * k * 1.05 > MAX_SKIN || side * side > MAX_COLUMNS || side * side * terms > MAX_TERRAIN;
  while (d > 1 && over(s)) s = at((d -= 0.01));
  return { ...s, held: d < wanted };
}

/** The height levels at density 1: the massif's own, or the hills' `levels`. */
function terrainLevels(): number {
  return config.terrain.style === 'massif' ? config.terrain.massif.levels : config.terrain.levels;
}

/** A massif column's noise reads, counted as terms against MAX_TERRAIN (each a little dearer than a peak). */
const MASSIF_TERMS = 10;

/**
 * The skin cells in frame at density 1, which `densityScale` scales up to
 * predict a dense build's size: the terrain, frame and skin built at k 1 on a
 * stream of their own (the seed's draws are untouched), ~10–30 ms.
 */
function inFrameSkinAtDensity1(seed: string): number {
  const rng = Random.createRandom(seed);
  rng.value();
  const { grid } = config.terrain;
  const levels = terrainLevels();
  const terrain = runToEnd(buildTerrain(rng, { k: 1, grid, levels, held: false }));
  const { visible } = runToEnd(viewFrame(terrain, SIZE / config.view.pixel));
  return createSkin(terrain, visible).count;
}

function terrainOf(darkestHex: string): string {
  const c = oklch(darkestHex)!;
  const { darken, minL } = config.colour;
  const l = Math.max(c.l - darken, minL);
  return formatHex(clampRgb({ ...c, l }));
}

/**
 * The empty background behind the terrain: pale (L 0.93) behind a dark
 * terrain, dark (L 0.16) behind a light one, tinted with the terrain's hue, so
 * the silhouette and ridge lines read against it.
 */
function backTone(terrainHex: string): string {
  const g = oklch(terrainHex)!;
  const [l, c] = g.l < 0.5 ? [0.93, 0.012] : [0.16, 0.02];
  return formatHex(clampRgb({ mode: 'oklch' as const, l, c, h: g.h ?? 0 }));
}

/** The `palette` sky stays at least this much OKLCH L over the lightest band. */
const SKY_GAP = 0.06;

/**
 * The `palette` sky: a pale, low-chroma tint of the bands (darkest first, as
 * both colour modes order them). Its hue is the darkest band's (`dark`: the
 * basins' hue, a warm cream on the muted ramp, the photo's own sky), the
 * lightest band's (`light`), or opposite the middle band's (`complement`, a
 * quiet complement). Its lightness is `skyLight`, raised to at least
 * `SKY_GAP` over the lightest band (and at most 0.99), so the peaks never
 * dissolve into it even on a ramp that runs near white; chroma is cut back
 * into sRGB at that lightness.
 */
function paletteSky(bandHex: string[]): string {
  const { skyHue, skyLight, skyChroma } = config.colour;
  const bands = bandHex.map((hex) => oklch(hex)!);
  const lightest = bands[bands.length - 1];
  const pick = {
    dark: bands[0].h,
    light: lightest.h,
    complement: (bands[Math.floor((bands.length - 1) / 2)].h ?? 0) + 180,
  }[skyHue];
  const l = Math.min(0.99, Math.max(skyLight, lightest.l + SKY_GAP));
  const h = (pick ?? 0) % 360;
  return formatHex(clampChroma({ mode: 'oklch' as const, l, c: skyChroma, h }, 'oklch'));
}

const hueGap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

/** The allowed hue steps, parsed from `config.colour.steps`; 45 if none parse. */
function stepList(): number[] {
  const steps = config.colour.steps
    .split(/[\s,]+/)
    .map(Number)
    .filter((v) => v !== 0 && Number.isFinite(v));
  return steps.length ? steps : [45];
}

/** The seed's three colour draws: start hue, step pick and step sign, as raw rng values. */
type ColourDraws = [number, number, number];

type Palette = {
  bandHex: string[];
  terrainHex: string;
  /** Band colours as `<index> <name>` for the pane. */
  bandNames: string[];
};

/**
 * The PICO-8 bands: the hue sweep picks the nearest unused hued colour per
 * target, then the picks are sorted by OKLCH lightness, ascending (ties by
 * PICO-8 index), so band 0, the basins, is the darkest and the peaks the
 * lightest: dark low, light high, always. The terrain is a deeper shade of
 * band 0 (see `config.colour.darken`).
 *
 * The draws are taken as raw values once per seed, and turned into the start
 * hue and step here exactly as `rng.range(0, 360)`, `rng.pick(steps)` and
 * `rng.sign()` would, so colour changes never re-run the terrain.
 */
function pico8Palette(draws: ColourDraws): Palette {
  const cfg = config.colour;
  const steps = stepList();
  const start = cfg.seededHue ? draws[0] * 360 : cfg.startHue;
  const step = cfg.seededStep
    ? steps[Math.floor(draws[1] * steps.length)] * (draws[2] > 0.5 ? 1 : -1)
    : cfg.step;
  const hued = pico8
    .map((hex, index) => ({ hex, index, c: oklch(hex)! }))
    .filter((p) => p.c.c >= cfg.minChroma && !cfg.exclude[PICO8_NAMES[p.index]]);
  if (hued.length === 0) hued.push({ hex: pico8[7], index: 7, c: oklch(pico8[7])! });
  // never more bands than colours left to pick
  const bandCount = Math.min(cfg.bands, hued.length);
  if (bandCount < cfg.bands) {
    console.warn(`serac-pipes: only ${hued.length} colours can be picked, so ${bandCount} bands`);
  }
  const taken = new Set<number>();
  const targets: number[] = [];
  const picks = Array.from({ length: bandCount }, (_, i) => {
    const target = (((start + i * step) % 360) + 360) % 360;
    targets.push(target);
    const pick = hued
      .filter((p) => !taken.has(p.index))
      .reduce((best, p) => (hueGap(p.c.h ?? 0, target) < hueGap(best.c.h ?? 0, target) ? p : best));
    taken.add(pick.index);
    const off = hueGap(pick.c.h ?? 0, target);
    if (off > cfg.warnDegrees) {
      console.warn(`serac-pipes band ${i}: ${PICO8_NAMES[pick.index]} is ${off.toFixed(0)}° from its target ${target.toFixed(0)}°`);
    }
    return pick;
  });
  // dark low, light high: band order is lightness, never sweep order
  const bands = [...picks].sort((a, b) => a.c.l - b.c.l || a.index - b.index);
  const bandHex = bands.map((p) => p.hex);
  console.log(
    'serac-pipes hue sweep: start', start.toFixed(1), 'step', step,
    'targets', targets.map((t) => t.toFixed(0)).join(' '),
    'picks', picks.map((p) => `${p.index} ${PICO8_NAMES[p.index]}`).join(', '),
  );
  console.log(
    'serac-pipes bands, basins → peaks, by OKLCH L:',
    bands.map((p) => `${p.index} ${PICO8_NAMES[p.index]} (L ${p.c.l.toFixed(3)})`).join(', '),
  );
  const terrainHex = terrainOf(bandHex[0]);
  console.log('serac-pipes terrain', terrainHex, `L ${oklch(terrainHex)!.l.toFixed(3)}`);
  logColors([terrainHex, ...bandHex]);
  const bandNames = bands.map((p) => `${p.index} ${PICO8_NAMES[p.index]} ${p.hex}`);
  return { bandHex, terrainHex, bandNames };
}

/** A ramp colour as OKLCH, before the lightness rule and the gamut. */
function rampColour([h, sat, l]: [number, number, number], space: RampSpace) {
  if (space === 'oklch') return { mode: 'oklch' as const, l, c: sat * 0.4, h };
  return oklch({ mode: 'hsl' as const, h, s: sat, l })!;
}

/**
 * The ramp bands: one `generateColorRamp`, band 0 (the basins) first. The
 * start hue is the seed's first colour draw (the sweep's start hue, so both
 * modes open on the same hue) scaled into `hueFrom`–`hueTo`, unless pinned;
 * the ramp draws nothing else.
 *
 * Dark low, light high, always: each band's OKLCH L is clamped up to the band
 * below's (a cumulative maximum, hue kept, never a re-sort, so the ramp's hue
 * order survives), then fitted into sRGB by lowering chroma only
 * (`clampChroma`, which keeps L). Hex rounding can still move L by ~0.002, so
 * a band that lands under the one below is nudged up until it does not. Lifts
 * are logged; OKLCH-space ramps with rising light never need one, HSL ones
 * often do (a yellow before a blue).
 */
function rampPalette(draws: ColourDraws): Palette {
  const cfg = config.colour.ramp;
  const total = Math.max(1, Math.round(cfg.bands));
  // 0–360 is draws[0] × 360 exactly, the start hue before the range existed
  const start = cfg.seededHue ? cfg.hueFrom + draws[0] * (cfg.hueTo - cfg.hueFrom) : cfg.startHue;
  const ramp = generateColorRamp({
    total,
    // hStartCenter 1 puts hStart on band 0, and the ramp then travels −hCycles
    hStart: start,
    hStartCenter: 1,
    hCycles: -cfg.hueCycles,
    hEasing: EASINGS[cfg.hueEasing] ?? EASINGS.linear,
    sRange: [cfg.satStart, cfg.satEnd],
    sEasing: EASINGS[cfg.satEasing] ?? EASINGS.linear,
    lRange: [cfg.lightStart, cfg.lightEnd],
    lEasing: EASINGS[cfg.lightEasing] ?? EASINGS.linear,
  });
  // one band: rampensau divides by total − 1, so take the start colour
  if (total === 1) ramp[0] = [start, cfg.satStart, cfg.lightStart];
  const bandHex: string[] = [];
  const bandL: number[] = [];
  const lifted: string[] = [];
  let floor = 0;
  ramp.forEach((hsl, i) => {
    const c = rampColour(hsl, cfg.space);
    if (c.l < floor - 1e-9) lifted.push(`${i} +${(floor - c.l).toFixed(3)}`);
    let l = Math.min(1, Math.max(c.l, floor));
    let hex = formatHex(clampChroma({ ...c, l }, 'oklch'));
    for (let n = 0; n < 50 && oklch(hex)!.l < floor; n++) {
      l = Math.min(1, l + 0.001);
      hex = formatHex(clampChroma({ ...c, l }, 'oklch'));
    }
    floor = oklch(hex)!.l;
    bandHex.push(hex);
    bandL.push(floor);
  });
  console.log(
    'serac-pipes ramp: start hue', start.toFixed(1), 'cycles', cfg.hueCycles, 'space', cfg.space,
    'bands', total, lifted.length ? `lifted to keep L rising: ${lifted.join(', ')}` : 'no band lifted',
  );
  if (lifted.length) console.warn(`serac-pipes ramp: ${lifted.length} band(s) lifted to keep lightness rising`);
  const terrainHex = terrainOf(bandHex[0]);
  logColors([terrainHex, ...bandHex]);
  const bandNames = bandHex.map((hex, i) => `${String(i).padStart(2)} ${hex} L ${bandL[i].toFixed(3)}`);
  if (lifted.length) bandNames.unshift(`(${lifted.length} lifted)`);
  return { bandHex, terrainHex, bandNames };
}

/**
 * Render-only override: `VITE_PIPES_SEED=<seed>` pins the seed (terrain and
 * pipes), so renders can compare the same landscape.
 */
const frozenSeed: string | undefined = import.meta.env.VITE_PIPES_SEED || undefined;

/**
 * Render-only override: `VITE_PIPES_CONFIG='{"colour":{"bands":7}}'` merges
 * into `config` at load (objects key by key, arrays by index), so `cloud:render`
 * can show pane settings without the pane.
 */
function mergeInto(into: Record<string, unknown>, from: Record<string, unknown>) {
  for (const [key, value] of Object.entries(from)) {
    const here = into[key];
    if (value && typeof value === 'object' && here && typeof here === 'object') {
      mergeInto(here as Record<string, unknown>, value as Record<string, unknown>);
    } else if (key in into && typeof value === typeof here) {
      // a value of another type (an old or hand-edited store) is skipped
      into[key] = value;
    }
  }
}

/** The defaults, before any stored or overridden value: what "Reset to defaults" restores. */
const DEFAULTS = structuredClone(config);

/**
 * The pane's values that differ from the defaults (the seed always does) are
 * kept in localStorage under this key and restored on load, so a reload shows
 * the same picture, and a changed default still reaches every value left
 * alone. A render-only override (`VITE_PIPES_CONFIG` or `VITE_PIPES_SEED`)
 * wins: with either set, nothing is read from or written to storage, so
 * renders are reproducible.
 *
 * v3 added the colour mode and `colour.ramp`. Every v2 key still means the
 * same thing, so a v2 store is read once when there is no v3 one (its values
 * kept; the colour mode it lacks starts at the new default, ramp) and the next
 * save writes v3. v4 added `colour.groundMode` the same way: an older store
 * is read once (the ground mode starts at the new default, by band) and the
 * next save writes v4. v5 added the ramp preset, the seeded hue range and
 * the sky; an older store is read once the same way. Its ramp values were
 * stored only where they differed from the old defaults (the `vivid` preset),
 * so they now land on the `muted` ones, and the sky starts at the cream.
 * v6 added `colour.streaks`; an older store is read once the same way, and
 * its strokes take the new default streaks. v7 added `colour.haze`; an older
 * store is read once the same way, and takes the new default haze. v8
 * added `colour.shadow` and `colour.shadePreset`, and the hillshade's
 * defaults moved to the `broad` preset; an older store is read once the same
 * way, and takes the new default shadow and slope shade. v9 added the
 * `palette` sky (its hue, lightness and chroma) as the default; an older store
 * is read once the same way, and opens on it unless it chose `from ground`.
 * v10 added `colour.source` and `colour.material`, colour by material as the
 * default; an older store is read once the same way, and opens on it.
 * v11 added `terrain.style` and `terrain.massif` (the massif as the
 * default) and `colour.material.massif`; an older store is read once the
 * same way, and opens on the massif.
 */
const STORAGE_KEY = 'sketchbook-ssam:serac-pipes-dense:v11';
const OLD_STORAGE_KEYS = [
  'sketchbook-ssam:serac-pipes-dense:v10',
  'sketchbook-ssam:serac-pipes-dense:v9',
  'sketchbook-ssam:serac-pipes-dense:v8',
  'sketchbook-ssam:serac-pipes-dense:v7',
  'sketchbook-ssam:serac-pipes-dense:v6',
  'sketchbook-ssam:serac-pipes-dense:v5',
  'sketchbook-ssam:serac-pipes-dense:v4',
  'sketchbook-ssam:serac-pipes-dense:v3',
  'sketchbook-ssam:serac-pipes-dense:v2',
];
const overridden = Boolean(import.meta.env.VITE_PIPES_CONFIG || frozenSeed);

function loadStored() {
  if (overridden) return;
  try {
    const key = [STORAGE_KEY, ...OLD_STORAGE_KEYS].find((k) => localStorage.getItem(k) !== null);
    const stored = key && localStorage.getItem(key);
    if (stored) mergeInto(config, JSON.parse(stored));
  } catch (err) {
    console.warn('serac-pipes-dense: stored settings ignored', err);
  }
}

function saveStored() {
  if (overridden) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(changedFrom(config, DEFAULTS) ?? {}));
  } catch (err) {
    console.warn('serac-pipes-dense: settings not saved', err);
  }
}

/**
 * The values in `now` that differ from `base`, nested the same way (arrays as
 * objects keyed by index, which `mergeInto` reads back), or undefined if none.
 */
function changedFrom(now: unknown, base: unknown): unknown {
  if (now && typeof now === 'object' && base && typeof base === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(now)) {
      const changed = changedFrom(value, (base as Record<string, unknown>)[key]);
      if (changed !== undefined) out[key] = changed;
    }
    return Object.keys(out).length ? out : undefined;
  }
  return now === base ? undefined : now;
}

loadStored();
if (import.meta.env.VITE_PIPES_CONFIG) mergeInto(config, JSON.parse(import.meta.env.VITE_PIPES_CONFIG));

type Terrain = {
  /** Columns per side and height levels it was built at (dense: see `densityScale`). */
  grid: number;
  levels: number;
  /** Dense cells per density-1 cell. */
  k: number;
  /** Continuous height in lattice levels, per column (x + grid × y). */
  height: Float32Array;
  /** Quantised top level per column. */
  top: Int32Array;
  /**
   * The tops a density-1 build has (its own grid, stretch and rounding), which
   * the band edges are taken from so they stay put at any density; `top` at k 1.
   */
  top1: Int32Array;
  /** Height gradient in levels per cell, per column. */
  gx: Float32Array;
  gy: Float32Array;
};

type Pipe = {
  /** Drawn points in world space, centred on the origin. */
  points: Vec3[];
  /** Colour of each point. */
  colors: Color[];
};

/** A lattice cell's position. */
type Cell = { x: number; y: number; z: number };

/**
 * Every primitive to draw, in flat arrays: a cylinder from a to b, or a ball
 * at a (b equal to a). `depth` is the sum of the two ends' depths, and `order`
 * lists them nearest first.
 */
type Primitives = {
  count: number;
  ax: Float64Array;
  ay: Float64Array;
  az: Float64Array;
  bx: Float64Array;
  by: Float64Array;
  bz: Float64Array;
  ball: Uint8Array;
  color: Color[];
  order: Uint32Array;
};

type Frame = { scale: number; originX: number; originY: number };

/**
 * A stage's work, run a slice at a time: it yields how far through it is
 * (0–1) every so often, so the runner can hand the tab back between slices,
 * show progress and drop a run a newer change has replaced. `runToEnd` runs one
 * straight through.
 */
type Work<T = void> = Generator<number, T, void>;

function runToEnd<T>(work: Work<T>): T {
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

export const sketch = ({ wrap, context, canvas, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'serac-pipes-dense' }) as any;
  pane.element.parentElement.style.zIndex = '1';
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }

  // a stored seed survives the reload; the first visit (or an empty seed) draws one
  config.seed = frozenSeed ?? (config.seed.trim() || Random.getRandomSeed());
  /** What the pane shows read-only. */
  const info = {
    progress: '',
    bands: '',
    material: '',
    terrain: '',
    sky: '',
    drawMs: 0,
    buildMs: 0,
    density: '',
    pipePx: 0,
    groundShows: '',
    stages: '',
  };
  /** Milliseconds of work per stage of the last build and draw, for the readout and the console. */
  const timing: Record<string, number> = {};
  canvas.style.imageRendering = 'pixelated';

  // Each stage's output; a change rebuilds from its stage on (see `start`).
  let terrain: Terrain;
  let draws: ColourDraws;
  let frame: Frame;
  let visible: Uint8Array;
  let buffer: HTMLCanvasElement;
  let target: PixelTarget;
  let skin: Skin;
  let walkers: Walker3[];
  let palette: Palette;
  let prims: Primitives;
  let groundColor: Color;
  /** The ground by band: the bands, and each band's ground shade. */
  let groundBands: GroundBands;
  /** The last finished frame, which the canvas shows while a new one is made. */
  let shown: HTMLCanvasElement | null = null;
  /** The timing key the work running now is counted under, and when it last started counting. */
  let phase = 'terrain';
  let mark = 0;
  /** Counts the time so far to the current phase and moves on to `next`. */
  const enter = (next: string) => {
    const t = performance.now();
    timing[phase] = (timing[phase] ?? 0) + t - mark;
    phase = next;
    mark = t;
  };
  /** Set once `wrap.render` exists, so a run that finishes at load does not render before it. */
  let canRender = false;

  /** Terrain stage: the height field, and the seed's colour draws. */
  function* buildTerrainStage(): Work {
    console.log('serac-pipes seed', config.seed);
    const rng = Random.createRandom(config.seed);
    // the draw that once picked the palette, kept so each seed keeps its landscape
    rng.value();
    const scale = densityScale(config.density > 1 ? inFrameSkinAtDensity1(config.seed) : 0);
    terrain = yield* buildTerrain(rng, scale);
    info.density = `${terrain.k.toFixed(3)} (${terrain.grid}² × ${terrain.levels})${
      scale.held ? `, held from ${config.density}` : ''
    }`;
    // the strokes draw nothing from `rng`, so these are the values the sweep has always used
    draws = [rng.value(), rng.value(), rng.value()];
  }

  /** View stage: the frame, the columns it shows, and a buffer of the right size. */
  function* buildViewStage(): Work {
    const size = SIZE / config.view.pixel;
    ({ frame, visible } = yield* viewFrame(terrain, size));
    info.pipePx = 2 * drawnRadius(terrain.k) * frame.scale;
    // a new buffer: the canvas keeps showing the old one until this run is done
    buffer = document.createElement('canvas');
    target = createTarget({
      width: size,
      height: size,
      scale: frame.scale,
      originX: frame.originX,
      originY: frame.originY,
      canvas: buffer,
    });
  }

  /** Stroke stage: the walkers on the in-frame skin. */
  function* buildStrokeStage(): Work {
    ({ skin, walkers } = yield* growStrokes(terrain, visible, config.seed));
  }

  /** Colour stage: the bands, the hillshade, and every pipe's primitives in draw order. */
  function* buildColourStage(): Work {
    const ramp = config.colour.mode === 'ramp';
    palette = ramp ? rampPalette(draws) : pico8Palette(draws);
    const { bandHex, terrainHex } = palette;
    const byMaterial = config.colour.source === 'material';
    const material = byMaterial ? materialField(terrain, visible) : null;
    const bands = material
      ? materialBands(material, terrain, bandHex.length)
      : heightBands(terrain, visible, bandHex.length, ramp);
    info.material = material
      ? `steep ${(100 * material.steepShare).toFixed(0)}% · drainage ${(100 * material.drainShare).toFixed(0)}%`
      : 'by height';
    yield 0.05;
    const lit = hillshade(terrain);
    yield 0.1;
    const { amount, hue } = config.colour.streaks;
    const streaky = amount !== 0 || hue !== 0;
    const shifts = streaky ? streakShifts(walkers, skin, terrain, config.seed) : null;
    yield 0.12;
    // keyed by colour, shade step and the two streak steps (each well inside 64 values);
    // bands that round to one hex share a key, so their pipes share one tuple and merge
    const shaded = new Map<number, Color>();
    const hexKey = bandHex.map((hex) => bandHex.indexOf(hex));
    const S = 2 * STREAK_LEVELS + 1;
    /** A cell's colour on stroke `w`: its band, hillshaded, then moved by the stroke's streak shift. */
    const colorOf = (n: Node3, w: number): Color => {
      const band = bands.of(n);
      const step = lit[n.x + terrain.grid * n.y];
      // quantised, so strokes share colour tuples (and `rampOf` caches them)
      const ql = shifts ? shifts.l[w] : 0;
      const qh = shifts ? shifts.h[w] : 0;
      const key = ((hexKey[band] * 64 + step + 32) * S + ql + STREAK_LEVELS) * S + qh + STREAK_LEVELS;
      let c = shaded.get(key);
      if (!c) {
        const hex = bandHex[band];
        const dl = step * config.colour.shadeStep;
        c = hexColor(
          shifts
            ? shiftColour(hex, dl + (ql / STREAK_LEVELS) * amount, (qh / STREAK_LEVELS) * hue)
            : shiftLightness(hex, dl),
        );
        shaded.set(key, c);
      }
      return c;
    };
    info.bands = palette.bandNames.join('\n');
    info.terrain = terrainHex;
    const making = primitivesOf(walkers.length, (n) =>
      toPipe(walkers[n], skin, terrain, (node) => colorOf(node, n)),
    );
    for (let r = making.next(); ; r = making.next()) {
      if (r.done) {
        prims = r.value;
        break;
      }
      yield 0.12 + 0.88 * r.value;
    }
    console.log('serac-pipes skin cells', skin.count, 'strokes', walkers.length);
    if (material) console.log('serac-pipes material', info.material);
    groundColor = hexColor(terrainHex);
    // band 0's shade is the terrain colour; each tuple made once, so `rampOf` caches it
    groundBands = { bands, colors: bandHex.map((hex) => hexColor(terrainOf(hex))), wallsByColumn: byMaterial };
  }

  /**
   * Draw stage: ground, pipes, edges, into the buffer; `present` puts the
   * buffer on its canvas only at the end, so a run cut short never shows.
   */
  function* drawStage(): Work {
    enter('clear');
    const { sky, skyColour } = config.colour;
    const backHex = {
      palette: () => paletteSky(palette.bandHex),
      colour: () => skyColour,
      derived: () => backTone(palette.terrainHex),
    }[sky]?.() ?? skyColour;
    info.sky = backHex;
    const backColor = hexColor(backHex);
    clear(target, rgb(backColor[0], backColor[1], backColor[2]));
    enter('ground');
    let groundZ: Float32Array | null = null;
    if (config.colour.ground) {
      const byBand = config.colour.groundMode === 'band';
      yield* drawGround(target, terrain, visible, byBand ? groundBands : groundColor);
      groundZ = target.zb.slice();
    }
    enter('pipes');
    yield* drawPipes();
    info.groundShows = groundZ ? groundShowing(target.zb, groundZ) : 'ground off';
    enter('edges');
    shadeEdges(target);
    enter('shadow');
    const { strength, cool, band } = config.colour.shadow;
    // before the haze, so far shadows fade with distance; both strengths 0 is the look before
    if (strength > 0 || band.strength > 0) shadeOver(target, terrain, shadeField(terrain, config.seed), cool);
    enter('haze');
    const { amount, start } = config.colour.haze;
    if (amount > 0) hazeOver(target, backColor, amount, start);
    enter('present');
    present(target);
  }

  type Stage = 'terrain' | 'view' | 'strokes' | 'colour' | 'draw';
  const order: Stage[] = ['terrain', 'view', 'strokes', 'colour', 'draw'];
  /** The draw stage's parts, timed apart. */
  const DRAW_PARTS = ['clear', 'ground', 'pipes', 'edges', 'shadow', 'haze', 'present'];
  const work: Record<Stage, () => Work> = {
    terrain: buildTerrainStage,
    view: buildViewStage,
    strokes: buildStrokeStage,
    colour: buildColourStage,
    draw: drawStage,
  };
  /** How many stages, from the first, hold their current result. */
  let valid = 0;
  /** The run in progress, or null; a newer run replaces it, and the old one stops at its next slice. */
  let running: { from: Stage; t0: number } | null = null;
  /** Called once the run in progress (if any) is done. */
  let idle: (() => void)[] = [];
  /** Render-only overrides build in one go at load, so `/export` gets the finished frame. */
  const inOneGo = overridden;
  /** Work per slice before the tab gets a turn, in ms. */
  const SLICE_MS = 40;

  /** Every stage from `begin` on, as one piece of work; each stage marks itself current when it finishes. */
  function* pipeline(begin: number): Generator<number, void, void> {
    for (let i = begin; i < order.length; i++) {
      // the draw stage times its own parts
      if (order[i] !== 'draw') enter(order[i]);
      const stage = work[order[i]]();
      for (let r = stage.next(); !r.done; r = stage.next()) yield (i + r.value) / order.length;
      valid = i + 1;
    }
  }

  /**
   * Runs `from` and every later stage (or from an earlier stage, if a run
   * cut short left it stale), a slice at a time, and shows the frame when it
   * is done. A run already going is dropped.
   */
  function start(from: Stage) {
    const begin = Math.min(order.indexOf(from), valid);
    valid = begin;
    const run = { from: order[begin], t0: performance.now() };
    running = run;
    for (const stage of order.slice(begin, 4)) timing[stage] = 0;
    for (const k of DRAW_PARTS) timing[k] = 0;
    phase = order[begin];
    const job = pipeline(begin);
    /** Runs the job until `until` (ms on the performance clock); true when it is finished. */
    const advance = (until: number): boolean => {
      for (;;) {
        mark = performance.now();
        if (mark >= until) return false;
        const r = job.next();
        timing[phase] = (timing[phase] ?? 0) + performance.now() - mark;
        if (r.done) return true;
        info.progress = `${order[Math.min(order.length - 1, Math.floor(r.value * order.length))]} ${Math.round(r.value * 100)}%`;
      }
    };
    const slice = () => {
      if (running !== run) return;
      if (!advance(performance.now() + SLICE_MS)) {
        const s = ((performance.now() - run.t0) / 1000).toFixed(1);
        pane.title = `serac-pipes-dense · ${info.progress} · ${s} s`;
        setTimeout(slice, 0);
        return;
      }
      finish(run);
    };
    if (inOneGo) {
      advance(Infinity);
      finish(run);
    } else {
      // each slice is a timer task, so input, the pane's readouts and painting get turns between them
      slice();
    }
  }

  /** The run is done: readouts, log, and the new frame on the canvas. */
  function finish(run: { from: Stage; t0: number }) {
    running = null;
    shown = buffer;
    const wall = performance.now() - run.t0;
    const build = order.slice(0, 4).reduce((sum, s) => sum + (timing[s] ?? 0), 0);
    const draw = DRAW_PARTS.reduce((sum, s) => sum + (timing[s] ?? 0), 0);
    info.buildMs = Math.round(build);
    info.drawMs = Math.round(draw);
    info.progress = `done in ${(wall / 1000).toFixed(1)} s`;
    pane.title = 'serac-pipes-dense';
    info.stages = Object.entries(timing)
      .map(([stage, ms]) => `${stage.padEnd(8)}${ms.toFixed(1).padStart(8)}`)
      .join('\n');
    console.log(
      'serac-pipes-dense done ms', Math.round(wall), 'from', run.from,
      'stages', JSON.stringify(timing, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)),
    );
    if (canRender) props.render();
    const waiting = idle;
    idle = [];
    waiting.forEach((resolve) => resolve());
  }

  /** Resolves when no run is in progress. */
  const whenIdle = () => new Promise<void>((resolve) => (running ? idle.push(resolve) : resolve()));

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      // drop the run in progress, so the old module stops working in the background
      running = null;
    });
  }
  import.meta.hot?.on('mcp:export', () => {
    void whenIdle().then(() => props.exportFrame());
  });

  start('terrain');
  saveStored();

  /**
   * Occlusion cull: true when every depth-buffer pixel under primitive k's
   * screen box is already nearer than its nearest point, or the box is off
   * the buffer. Exact: the box covers every pixel `cylinder` or `sphere` could
   * touch. (The ends are projected inline, as `project` does.)
   */
  function hidden(k: number): boolean {
    const { width: W, height: H, zb, originX, originY, scale } = target;
    const end = (x: number, y: number, z: number) => {
      const u = (x - y) / R2;
      const v = (x + y) / R2;
      return [originX + u * scale, originY + (v * SIN - z * COS) * scale, v * COS + z * SIN];
    };
    const [asx, asy, ad] = end(prims.ax[k], prims.ay[k], prims.az[k]);
    const [bsx, bsy, bd] = end(prims.bx[k], prims.by[k], prims.bz[k]);
    const r = drawnRadius(terrain.k);
    const rp = r * frame.scale + 1;
    const x0 = Math.max(0, Math.floor(Math.min(asx, bsx) - rp));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(asx, bsx) + rp));
    const y0 = Math.max(0, Math.floor(Math.min(asy, bsy) - rp));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(asy, bsy) + rp));
    // a hair over the radius: being on the safe side only ever draws a primitive that shows nothing
    const near = Math.max(ad, bd) + r + 1e-6;
    for (let iy = y0; iy <= y1; iy++) {
      for (let ix = x0; ix <= x1; ix++) if (zb[iy * W + ix] < near) return false;
    }
    return true;
  }

  /** Draws the primitives nearest first, so the depth buffer can cull hidden ones. */
  function* drawPipes(): Work {
    const { order: list, ax, ay, az, bx, by, bz, ball, color, count } = prims;
    const r = drawnRadius(terrain.k);
    for (let j = 0; j < count; j++) {
      if ((j & 2047) === 2047) yield j / count;
      const k = list[j];
      if (hidden(k)) continue;
      if (ball[k]) sphere(target, ax[k], ay[k], az[k], r, color[k]);
      else cylinder(target, [ax[k], ay[k], az[k]], [bx[k], by[k], bz[k]], r, color[k]);
    }
  }

  // ─── Pane ────────────────────────────────────────────────────────────────────

  // React to the editable inputs only, once a drag settles: the read-only
  // monitors poll, and a pane-wide 'change' listener would hear them too.
  // set while the pane is refreshed from code, so a refresh does not rebuild once per binding
  let muted = false;
  const refresh = () => {
    muted = true;
    pane.refresh();
    muted = false;
  };
  const onInput = (binding: any, from: Stage) =>
    binding.on('change', (ev: { last?: boolean }) => {
      if (muted || ev.last === false) return;
      if (!config.seed.trim()) {
        config.seed = Random.getRandomSeed();
        pane.refresh();
      }
      start(from);
      saveStored();
    });
  type Options = Record<string, unknown>;
  const bind = (folder: any, obj: object, key: string, from: Stage, opts: Options = {}) =>
    onInput(folder.addBinding(obj, key, opts), from);

  // density rebuilds everything; the other sliders keep their density-1 meaning
  bind(pane, config, 'density', 'terrain', { min: DENSITY.min, max: DENSITY.max, step: 0.05 });

  const seedFolder = pane.addFolder({ title: 'Seed' });
  bind(seedFolder, config, 'seed', 'terrain');
  seedFolder.addButton({ title: 'New seed' }).on('click', () => {
    config.seed = Random.getRandomSeed();
    refresh();
    start('terrain');
    saveStored();
  });
  // every value back to its default; the seed stays, so the same landscape comes back
  pane.addButton({ title: 'Reset to defaults' }).on('click', () => {
    const seed = config.seed;
    mergeInto(config, structuredClone(DEFAULTS));
    config.seed = seed;
    refresh();
    start('terrain');
    saveStored();
  });

  // Sizes are clamped here: grid 160 at the smallest zoom puts every column in
  // frame (~25k boxes, ~50k skin cells), about as far as a redraw stays under a few seconds.
  const terrainFolder = pane.addFolder({ title: 'Terrain', expanded: false });
  const t = config.terrain;
  const styleBinding = bind(terrainFolder, t, 'style', 'terrain', {
    options: { 'massif (photo)': 'massif', 'hills (before)': 'hills' },
  });
  bind(terrainFolder, t, 'grid', 'terrain', { min: 24, max: 160, step: 1, label: 'footprint' });
  const levelsBinding = bind(terrainFolder, t, 'levels', 'terrain', {
    min: 2,
    max: 48,
    step: 1,
    label: 'height levels',
  });
  bind(terrainFolder, t, 'base', 'view', { min: -8, max: 0, step: 0.5, label: 'skirt base' });
  // massif: no `step` on the fractional ones (a stepped slider snaps to a grid anchored on its opening value)
  const massifFolder = terrainFolder.addFolder({ title: 'massif' });
  const ms = t.massif;
  bind(massifFolder, ms, 'levels', 'terrain', { min: 2, max: 64, step: 1, label: 'height levels' });
  bind(massifFolder, ms, 'across', 'view', { min: 0, max: 1, label: 'summit across frame' });
  bind(massifFolder, ms, 'x', 'terrain', { min: 0, max: 1, label: 'summit x' });
  bind(massifFolder, ms, 'y', 'terrain', { min: 0, max: 1, label: 'summit y' });
  bind(massifFolder, ms, 'length', 'terrain', { min: 10, max: 200, label: 'crest (cells)' });
  bind(massifFolder, ms, 'width', 'terrain', { min: 5, max: 80, label: 'flanks (cells)' });
  bind(massifFolder, ms, 'shape', 'terrain', { min: 0.5, max: 3, label: 'profile' });
  bind(massifFolder, ms, 'spurs', 'terrain', { min: 0, max: 1, label: 'gully depth' });
  bind(massifFolder, ms, 'spurScale', 'terrain', { min: 0.02, max: 0.4, label: 'spur scale' });
  bind(massifFolder, ms, 'slant', 'terrain', { min: 0, max: 1.5, label: 'spur slant' });
  bind(massifFolder, ms, 'jag', 'terrain', { min: 0, max: 0.4, label: 'crest jag' });
  bind(massifFolder, ms, 'foothills', 'terrain', { min: 0, max: 0.6 });
  bind(massifFolder, ms, 'warp', 'terrain', { min: 0, max: 20, label: 'outline warp' });
  const hillsFolders: { hidden: boolean }[] = [];
  for (const layer of t.layers) {
    const f = terrainFolder.addFolder({ title: layer.name });
    hillsFolders.push(f);
    bind(f, layer, 'freq', 'terrain', { min: 0.005, max: 0.5, step: 0.005, label: 'scale (cyc/cell)' });
    bind(f, layer, 'amp', 'terrain', { min: 0, max: 2, step: 0.01, label: 'strength' });
    bind(f, layer, 'ridged', 'terrain');
  }
  const peaksFolder = terrainFolder.addFolder({ title: 'peaks' });
  bind(peaksFolder, t.peaks, 'count', 'terrain', { min: 0, max: 100, step: 1 });
  bind(peaksFolder, t.peaks, 'radius', 'terrain', { min: 0.5, max: 12, step: 0.1, label: 'radius (cells)' });
  bind(peaksFolder, t.peaks, 'amp', 'terrain', { min: 0, max: 3, step: 0.05, label: 'strength' });
  bind(peaksFolder, t.peaks, 'inset', 'terrain', { min: 0, max: 20, step: 1, label: 'edge inset' });
  hillsFolders.push(peaksFolder);

  const strokeFolder = pane.addFolder({ title: 'Strokes', expanded: false });
  const st = config.strokes;
  bind(strokeFolder, st, 'walkers', 'strokes', { min: 1, max: 16, step: 1, label: 'start walkers' });
  bind(strokeFolder, st, 'respawn', 'strokes', { min: 1, max: 16, step: 1 });
  bind(strokeFolder, st, 'fill', 'strokes', { min: 0.05, max: 1, step: 0.01 });
  bind(strokeFolder, st, 'flat', 'strokes', { min: 0.01, max: 2, step: 0.01, label: 'slope takes over' });
  bind(strokeFolder, st, 'flowFreq', 'strokes', { min: 0.005, max: 0.3, step: 0.005, label: 'flow scale' });
  bind(strokeFolder, st, 'hold', 'strokes', { min: 1, max: 4, step: 0.05, label: 'heading hold' });
  // the frame search and the riser faces use the radius, so it rebuilds the view
  bind(strokeFolder, st, 'pipeRadius', 'view', { min: 0.05, max: 0.5, step: 0.01, label: 'pipe radius' });

  const colourFolder = pane.addFolder({ title: 'Colour', expanded: false });
  const c = config.colour;
  const modeBinding = bind(colourFolder, c, 'mode', 'colour', {
    options: { ramp: 'ramp', 'pico8 sweep': 'pico8' },
  });
  // what places a cell on the ramp: its material (slope and drainage) or its height
  const sourceBinding = bind(colourFolder, c, 'source', 'colour', {
    options: { 'material (photo)': 'material', 'height (before)': 'height' },
    label: 'colour by',
  });
  // no `step` on the fractional ones: a stepped slider snaps to a grid anchored on its opening value
  const materialFolder = colourFolder.addFolder({ title: 'material' });
  const mat = c.material;
  const hillsGentle = bind(materialFolder, mat, 'gentle', 'colour', { min: 0, max: 2, label: 'gentle below' });
  const hillsSteep = bind(materialFolder, mat, 'steep', 'colour', { min: 0.05, max: 3, label: 'steep above' });
  // the massif's own thresholds; one pair shows, the terrain style's
  const massifGentle = bind(materialFolder, mat.massif, 'gentle', 'colour', {
    min: 0, max: 4,
    label: 'gentle below',
  });
  const massifSteep = bind(materialFolder, mat.massif, 'steep', 'colour', {
    min: 0.05, max: 6,
    label: 'steep above',
  });
  bind(materialFolder, mat, 'gentleTone', 'colour', { min: 0, max: 1, label: 'gentle tone' });
  bind(materialFolder, mat, 'steepTone', 'colour', { min: 0, max: 1, label: 'steep tone' });
  bind(materialFolder, mat, 'reach', 'colour', { min: 0.5, max: 6, label: 'slope reach' });
  bind(materialFolder, mat, 'drainage', 'colour', { min: 1, max: 400, label: 'drainage (cells)' });
  bind(materialFolder, mat, 'drainSoft', 'colour', { min: 0.1, max: 4, label: 'drainage soft' });
  bind(materialFolder, mat, 'drainStrength', 'colour', { min: 0, max: 1, label: 'drainage strength' });
  bind(materialFolder, mat, 'soften', 'colour', { min: 0, max: 4, label: 'soften (cells)' });
  const showSource = () => {
    materialFolder.hidden = c.source !== 'material';
  };
  showSource();
  sourceBinding.on('change', showSource);
  const showStyle = () => {
    const massif = t.style === 'massif';
    massifFolder.hidden = !massif;
    levelsBinding.hidden = massif;
    for (const f of hillsFolders) f.hidden = massif;
    hillsGentle.hidden = hillsSteep.hidden = massif;
    massifGentle.hidden = massifSteep.hidden = !massif;
  };
  showStyle();
  styleBinding.on('change', showStyle);
  // ramp mode: one rampensau ramp, basins dark to peaks light
  const rampFolder = colourFolder.addFolder({ title: 'ramp' });
  const r = c.ramp;
  const easings = { options: Object.fromEntries(Object.keys(EASINGS).map((name) => [name, name])) };
  // a preset writes its values into the controls below; moving one of them
  // off every preset shows `custom`, and picking `custom` changes nothing
  r.preset = presetOf(r);
  rampFolder
    .addBinding(r, 'preset', {
      options: { 'muted (photo)': 'muted', 'vivid (before)': 'vivid', custom: 'custom' },
    })
    .on('change', () => {
      if (muted || r.preset === 'custom') return;
      Object.assign(r, RAMP_PRESETS[r.preset]);
      refresh();
      start('colour');
      saveStored();
    });
  // No `step` on the preset's fractional values: Tweakpane snaps a stepped
  // value to a grid anchored on the value the pane opened with, and writes the
  // snapped value back on refresh, so picking `vivid` from `muted` would land
  // on 0.335 cycles, not 1/3, and no longer match the look before the preset.
  const bindRamp = (key: string, opts: Options = {}) =>
    bind(rampFolder, r, key, 'colour', opts).on('change', () => {
      if (muted) return;
      r.preset = presetOf(r);
      refresh();
    });
  bind(rampFolder, r, 'bands', 'colour', { min: 1, max: 48, step: 1 });
  bind(rampFolder, r, 'seededHue', 'colour', { label: 'hue per seed' });
  bindRamp('hueFrom', { min: 0, max: 360, step: 1, label: 'seed hue from' });
  bindRamp('hueTo', { min: 0, max: 360, step: 1, label: 'seed hue to' });
  bind(rampFolder, r, 'startHue', 'colour', { min: 0, max: 360, step: 1, label: 'pinned hue' });
  bindRamp('hueCycles', { min: -1.5, max: 1.5, label: 'hue cycles' });
  bindRamp('hueEasing', { ...easings, label: 'hue easing' });
  bindRamp('satStart', { min: 0, max: 1, label: 'sat basins' });
  bindRamp('satEnd', { min: 0, max: 1, label: 'sat peaks' });
  bindRamp('satEasing', { ...easings, label: 'sat easing' });
  bindRamp('lightStart', { min: 0, max: 1, label: 'light basins' });
  bindRamp('lightEnd', { min: 0, max: 1, label: 'light peaks' });
  bindRamp('lightEasing', { ...easings, label: 'light easing' });
  bindRamp('space', { options: { oklch: 'oklch', hsl: 'hsl' }, label: 'read as' });
  // pico8 mode: the parent's hue sweep, unchanged
  const sweepFolder = colourFolder.addFolder({ title: 'pico8 sweep' });
  bind(sweepFolder, c, 'bands', 'colour', { min: 1, max: 12, step: 1 });
  bind(sweepFolder, c, 'seededHue', 'colour', { label: 'hue per seed' });
  bind(sweepFolder, c, 'startHue', 'colour', { min: 0, max: 360, step: 1, label: 'start hue' });
  bind(sweepFolder, c, 'seededStep', 'colour', { label: 'step per seed' });
  bind(sweepFolder, c, 'step', 'colour', { min: -180, max: 180, step: 1, label: 'pinned step' });
  bind(sweepFolder, c, 'steps', 'colour', { label: 'seed steps' });
  bind(sweepFolder, c, 'minChroma', 'colour', { min: 0, max: 0.2, step: 0.005, label: 'chroma cut-off' });
  const showMode = () => {
    rampFolder.hidden = c.mode !== 'ramp';
    sweepFolder.hidden = c.mode !== 'pico8';
  };
  showMode();
  modeBinding.on('change', showMode);
  const excludeFolder = sweepFolder.addFolder({ title: 'exclude', expanded: false });
  PICO8_NAMES.forEach((name, i) => bind(excludeFolder, c.exclude, name, 'colour', { label: `${i} ${name}` }));
  bind(colourFolder, c, 'darken', 'colour', { min: 0, max: 0.5, step: 0.01, label: 'terrain darken' });
  bind(colourFolder, c, 'minL', 'colour', { min: 0, max: 0.9, step: 0.01, label: 'terrain floor L' });
  // slope shade: a preset writes its values into the sliders under it, as the ramp's does
  const shadeFolder = colourFolder.addFolder({ title: 'slope shade' });
  c.shadePreset = shadePresetOf(c);
  shadeFolder
    .addBinding(c, 'shadePreset', {
      options: { 'broad (photo)': 'broad', 'subtle (before)': 'subtle', custom: 'custom' },
      label: 'preset',
    })
    .on('change', () => {
      if (muted || c.shadePreset === 'custom') return;
      Object.assign(c, SHADE_PRESETS[c.shadePreset]);
      refresh();
      start('colour');
      saveStored();
    });
  // the fractional ones have no `step`, so a preset's values are not snapped off it
  const bindShade = (key: string, opts: Options) =>
    bind(shadeFolder, c, key, 'colour', opts).on('change', () => {
      if (muted) return;
      c.shadePreset = shadePresetOf(c);
      refresh();
    });
  bindShade('shadeSteps', { min: 0, max: 12, step: 1, label: 'shade steps' });
  bindShade('shadeStep', { min: 0, max: 0.08, label: 'shade per step' });
  bindShade('shadeFull', { min: 0.05, max: 2, label: 'full-shade slope' });
  bindShade('shadeReach', { min: 1, max: 12, step: 1, label: 'shade reach' });
  bindShade('shadeSun', { label: 'lit by sun' });
  // cast shadow and band: draw-only, so moving them never rebuilds the strokes
  const shadowFolder = colourFolder.addFolder({ title: 'shadow' });
  const sh = c.shadow;
  bind(shadowFolder, sh, 'strength', 'draw', { min: 0, max: 0.8 });
  // the sun also lights the slope shade when it follows the sun, so it rebuilds the colours then
  shadowFolder
    .addBinding(sh, 'sun', { min: -180, max: 180, label: 'sun turn °' })
    .on('change', (ev: { last?: boolean }) => {
      if (muted || ev.last === false) return;
      start(c.shadeSun ? 'colour' : 'draw');
      saveStored();
    });
  bind(shadowFolder, sh, 'height', 'draw', { min: 2, max: 80, label: 'sun height °' });
  bind(shadowFolder, sh, 'softness', 'draw', { min: 0, max: 1 });
  bind(shadowFolder, sh, 'reach', 'draw', { min: 2, max: 60, label: 'reach (cells)' });
  bind(shadowFolder, sh, 'cool', 'draw', { min: 0, max: 0.5 });
  const bandFolder = shadowFolder.addFolder({ title: 'band' });
  bind(bandFolder, sh.band, 'strength', 'draw', { min: 0, max: 0.6 });
  bind(bandFolder, sh.band, 'width', 'draw', { min: 2, max: 40, label: 'width (cells)' });
  bind(bandFolder, sh.band, 'angle', 'draw', { min: -90, max: 90, label: 'angle °' });
  // no `step`: a stepped slider snaps to a grid anchored on its opening value (see the ramp sliders)
  const streakFolder = colourFolder.addFolder({ title: 'streaks' });
  bind(streakFolder, c.streaks, 'amount', 'colour', { min: 0, max: 0.4, label: 'lightness ±' });
  bind(streakFolder, c.streaks, 'hue', 'colour', { min: 0, max: 30, label: 'hue ±°' });
  bind(streakFolder, c.streaks, 'width', 'colour', { min: 0.25, max: 8, label: 'width (cells)' });
  bind(streakFolder, c.streaks, 'length', 'colour', { min: 1, max: 40, label: 'length (cells)' });
  bind(streakFolder, c.streaks, 'grain', 'colour', { min: 0, max: 1, label: 'own share' });
  bind(colourFolder, c, 'ground', 'draw');
  bind(colourFolder, c, 'groundMode', 'draw', {
    options: { 'by band': 'band', 'single shade': 'single' },
    label: 'ground colour',
  });
  const skyBinding = bind(colourFolder, c, 'sky', 'draw', {
    options: { 'from palette': 'palette', colour: 'colour', 'from ground': 'derived' },
  });
  const skyColourBinding = colourFolder.addBinding(c, 'skyColour', { label: 'sky colour' });
  onInput(skyColourBinding, 'draw');
  const skyHueBinding = bind(colourFolder, c, 'skyHue', 'draw', {
    options: { 'darkest band': 'dark', 'lightest band': 'light', 'opposite middle': 'complement' },
    label: 'sky hue',
  });
  // no `step`: a stepped slider snaps to a grid anchored on its opening value
  const skyLightBinding = bind(colourFolder, c, 'skyLight', 'draw', {
    min: 0.8,
    max: 0.99,
    label: 'sky light',
  });
  const skyChromaBinding = bind(colourFolder, c, 'skyChroma', 'draw', {
    min: 0,
    max: 0.08,
    label: 'sky chroma',
  });
  const showSky = () => {
    skyColourBinding.hidden = c.sky !== 'colour';
    for (const b of [skyHueBinding, skyLightBinding, skyChromaBinding]) b.hidden = c.sky !== 'palette';
  };
  showSky();
  skyBinding.on('change', showSky);
  // no slider steps: Tweakpane would snap them to a grid anchored on the opening value
  const hazeFolder = colourFolder.addFolder({ title: 'haze' });
  bind(hazeFolder, c.haze, 'amount', 'draw', { min: 0, max: 1 });
  bind(hazeFolder, c.haze, 'start', 'draw', { min: 0, max: 0.95, label: 'starts at' });

  const viewFolder = pane.addFolder({ title: 'View', expanded: false });
  const v = config.view;
  bind(viewFolder, v, 'cell', 'view', { min: 4, max: 40, step: 0.5, label: 'px per cell' });
  // the hills' frame; the massif places its summit with `summit across frame`
  bind(viewFolder, v, 'peakX', 'view', { min: 0, max: 1, step: 0.01, label: 'peak across (hills)' });
  bind(viewFolder, v, 'peakY', 'view', { min: 0, max: 1, step: 0.01, label: 'peak down' });
  bind(viewFolder, v, 'pixel', 'view', {
    label: 'buffer scale',
    options: { '1×': 1, '2×': 2, '3×': 3, '4×': 4, '5×': 5, '6×': 6 },
  });

  const readout = pane.addFolder({ title: 'Readout' });
  readout.addBinding(info, 'progress', { readonly: true });
  readout.addBinding(info, 'bands', { readonly: true, multiline: true, rows: 8, label: 'bands low→high' });
  readout.addBinding(info, 'material', { readonly: true });
  readout.addBinding(info, 'terrain', { readonly: true });
  readout.addBinding(info, 'sky', { readonly: true });
  readout.addBinding(info, 'density', { readonly: true, label: 'density (lattice)' });
  // pipes thin as density rises: lower the buffer scale when this gets small
  readout.addBinding(info, 'pipePx', { readonly: true, label: 'pipe px', format: (x: number) => x.toFixed(1) });
  // past the density where pipes cover the ground, the picture becomes solid colour bands
  readout.addBinding(info, 'groundShows', { readonly: true, label: 'ground shows' });
  readout.addBinding(info, 'buildMs', { readonly: true, label: 'build ms', format: (x: number) => x.toFixed(0) });
  readout.addBinding(info, 'drawMs', { readonly: true, label: 'draw ms', format: (x: number) => x.toFixed(0) });
  readout.addBinding(info, 'stages', { readonly: true, multiline: true, rows: 10, label: 'stage ms' });

  // the canvas shows the last finished frame; a run in progress draws into its own buffer
  wrap.render = ({ width, height }: SketchProps) => {
    if (!shown) return;
    context.imageSmoothingEnabled = false;
    context.drawImage(shown, 0, 0, width, height);
  };
  canRender = true;
};

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The height field: each noise layer's term and the peaks' term per column,
 * summed and stretched to [0, levels − 1]; the gradient is a central
 * difference on the stretched field.
 */
function* buildTerrain(rng: typeof Random, { k, grid, levels }: DensityScale): Work<Terrain> {
  const { layers, peaks } = config.terrain;
  const n = grid * grid;
  // Noise, peaks and the stretch are all in density-1 cells and levels: dense
  // column x samples the field at x / k (not freq / k, which would also scale
  // the layer offsets and slide the hills), so the seed's draws and the hills
  // are the same at every density.
  const grid1 = config.terrain.grid;
  // an inset past the middle would leave no room: peaks then sit anywhere
  const inset = Math.min(peaks.inset, (grid1 - 1) / 2);
  const span = grid1 - 1 - 2 * inset;
  const peakAt = Array.from({ length: peaks.count }, () => [
    inset + rng.value() * span,
    inset + rng.value() * span,
  ]);
  const peakDenom = 2 * peaks.radius ** 2;
  // the massif draws its peaks too (and ignores them), so the colour draws after the terrain stay the seed's
  const massifAt = config.terrain.style === 'massif' ? massifField(rng, grid1) : undefined;
  /**
   * The summed terms at density-1 coordinates (fx, fy): each layer's term,
   * then the peaks' term, added left to right from 0 (as a reduce over the
   * terms would), so the sum is the same to the last bit.
   */
  const rawAt = (fx: number, fy: number): number => {
    if (massifAt) return massifAt(fx, fy);
    let sum = 0;
    for (const l of layers) {
      const v = rng.noise2D(fx + l.offset, fy + l.offset, l.freq);
      sum += l.amp * (l.ridged ? 1 - 2 * Math.abs(v) : v);
    }
    let bump = 0;
    for (const [px, py] of peakAt) bump += Math.exp(-((fx - px) ** 2 + (fy - py) ** 2) / peakDenom);
    return sum + peaks.amp * bump;
  };
  /** Each column's raw sum, and its height stretched to `stretch` levels. */
  const field = function* (side: number, scale: number, stretch: number): Work<Float32Array> {
    const raw = new Float32Array(side * side);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) raw[x + side * y] = rawAt(x / scale, y / scale);
      if ((y & 7) === 7) yield (0.9 * y) / side;
    }
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of raw) {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    return raw.map((h) => ((h - lo) / (hi - lo || 1)) * stretch);
  };
  // stretched by k like the footprint, so slopes (levels per cell) keep their value
  const levels1 = terrainLevels();
  const height = yield* field(grid, k, (levels1 - 1) * k);
  const top = Int32Array.from(height, Math.round);
  const top1 = k === 1 ? top : Int32Array.from(runToEnd(field(grid1, 1, levels1 - 1)), Math.round);
  const at = (x: number, y: number) =>
    height[Math.min(grid - 1, Math.max(0, x)) + grid * Math.min(grid - 1, Math.max(0, y))];
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      gx[x + grid * y] = (at(x + 1, y) - at(x - 1, y)) / 2;
      gy[x + grid * y] = (at(x, y + 1) - at(x, y - 1)) / 2;
    }
    if ((y & 31) === 31) yield 0.9 + (0.1 * y) / grid;
  }
  return { grid, levels, k, height, top, top1, gx, gy };
}

/**
 * The massif's raw height at density-1 (fx, fy), about 0 to 1 (see
 * `MassifLayer`). It reads the seeded noise only, never a draw: the summit's
 * jitter and the spurs' slant come from the noise at fixed far-off points.
 */
function massifField(rng: typeof Random, grid1: number): (fx: number, fy: number) => number {
  const m = config.terrain.massif;
  const g = grid1 - 1;
  const sx = (m.x + 0.04 * rng.noise2D(311.1, 17.9, 1)) * g;
  const sy = (m.y + 0.04 * rng.noise2D(17.9, 311.1, 1)) * g;
  const slant = (rng.noise2D(523.7, 523.7, 1) < 0 ? -1 : 1) * m.slant;
  const ridged = (v: number) => 1 - Math.abs(v);
  return (fx, fy) => {
    const dx = fx - sx + m.warp * rng.noise2D(fx + 101.3, fy + 101.3, 0.035);
    const dy = fy - sy + m.warp * rng.noise2D(fx + 203.7, fy + 203.7, 0.035);
    // a: across the frame (screen u); b: toward the viewer (screen depth)
    const a = (dx - dy) / R2;
    const b = (dx + dy) / R2;
    const r = Math.hypot(a / m.length, b / m.width);
    const body = r < 1 ? (1 - r) ** m.shape : 0;
    // spurs: stripes down the fall line (slow along b), slanted
    const along = a + slant * b;
    const spur =
      (ridged(rng.noise2D(along + 307.1, 0.3 * b + 307.1, m.spurScale)) +
        0.5 * ridged(rng.noise2D(along + 409.3, 0.3 * b + 409.3, 2.1 * m.spurScale))) /
      1.5;
    const jag =
      ridged(rng.noise2D(fx + 601.9, fy + 601.9, 0.12)) + 0.5 * ridged(rng.noise2D(fx + 701.3, fy + 701.3, 0.25));
    const foot = ridged(rng.noise2D(fx + 809.1, fy + 809.1, 0.05));
    // gullies cut deepest mid-flank: none at the crest (the skyline stays one ridge) or the foot
    const cut = m.spurs * (1 - spur) * Math.min(1, 2.5 * (1 - body));
    return body * (1 - cut) + m.jag * Math.sqrt(body) * jag + m.foothills * foot;
  };
}

/**
 * The skin: a column's top cell, plus its riser down to the lowest in-bounds
 * neighbour's top. Going down to (not above) that top is what keeps the skin
 * six-connected: the lowest riser cell sits beside the neighbour's top cell.
 *
 * It is stored as a lattice per column instead of over the whole
 * grid × grid × levels box (nalee-3d's `createLattice` keeps a slot for every
 * cell of the box, ~0.6% of them skin at density 8). A column's skin is one
 * run of levels, `low` to `high`, so a cell is found from its column's offset.
 * Cells are numbered as `createLattice` numbers them (level by level, then y,
 * then x), so the seeded keys and every pick land on the same cells.
 */
type Skin = {
  grid: number;
  count: number;
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  /** Cell → walker id, or −1 while free. */
  owner: Int32Array;
  occupied: number;
  /** Per column: its lowest and highest skin level (high < low: none), and its run's offset in `cells`. */
  low: Int32Array;
  high: Int32Array;
  offset: Int32Array;
  cells: Int32Array;
};

function createSkin(terrain: Terrain, visible: Uint8Array): Skin {
  const { grid, levels, top } = terrain;
  const columns = grid * grid;
  const low = new Int32Array(columns);
  const high = new Int32Array(columns).fill(-1);
  const offset = new Int32Array(columns);
  const perLevel = new Int32Array(levels + 1);
  let count = 0;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const c = x + grid * y;
      if (visible[c] !== 1) continue;
      let lo = top[c];
      if (x > 0) lo = Math.min(lo, top[c - 1]);
      if (x < grid - 1) lo = Math.min(lo, top[c + 1]);
      if (y > 0) lo = Math.min(lo, top[c - grid]);
      if (y < grid - 1) lo = Math.min(lo, top[c + grid]);
      low[c] = Math.max(0, lo);
      high[c] = Math.min(top[c], levels - 1);
      if (high[c] < low[c]) continue;
      offset[c] = count;
      count += high[c] - low[c] + 1;
      perLevel[low[c]]++;
      perLevel[high[c] + 1]--;
    }
  }
  // where each level's cells start in the numbering
  const next = new Int32Array(levels);
  for (let z = 0, run = 0, start = 0; z < levels; z++) {
    run += perLevel[z];
    next[z] = start;
    start += run;
  }
  const xs = new Int32Array(count);
  const ys = new Int32Array(count);
  const zs = new Int32Array(count);
  const cells = new Int32Array(count);
  for (let c = 0; c < columns; c++) {
    for (let z = low[c]; z <= high[c]; z++) {
      const i = next[z]++;
      xs[i] = c % grid;
      ys[i] = (c - xs[i]) / grid;
      zs[i] = z;
      cells[offset[c] + z - low[c]] = i;
    }
  }
  return {
    grid, count, x: xs, y: ys, z: zs, owner: new Int32Array(count).fill(-1), occupied: 0,
    low, high, offset, cells,
  };
}

/** The skin cell at (x, y, z), or −1. */
function cellAt(skin: Skin, x: number, y: number, z: number): number {
  const { grid } = skin;
  if (x < 0 || y < 0 || x >= grid || y >= grid) return -1;
  const c = x + grid * y;
  if (z < skin.low[c] || z > skin.high[c]) return -1;
  return skin.cells[skin.offset[c] + z - skin.low[c]];
}

const nodeOf = (skin: Skin, i: number): Node3 => ({ x: skin.x[i], y: skin.y[i], z: skin.z[i], index: i });

/**
 * Grows the strokes: Nalee walkers on the skin, one at a time, each holding a
 * single plan heading for as long as it can.
 *
 * - Heading: the grid axis nearest the direction a stroke wants at its start
 *   (the signed fall line, eased into a flow field on nearly flat ground), held
 *   with hysteresis (`cfg.hold`); the stroke ends where the wanted direction
 *   has swung to the other axis, never bends onto it.
 * - Risers are part of the stroke: a walker steps up or down its own column
 *   until the column ahead can be entered, so climbing and dropping a level
 *   are not turns.
 * - Ending: when neither the cell ahead nor the riser step is free, or the
 *   ground runs out, the stroke stops: the walker is retired before its next
 *   step.
 * - Seeding: each spawn takes the free cell (and sense) whose stroke would run
 *   longest on the current lattice, ties broken by the seeded stream. So
 *   strokes are laid longest first; the fill runs to every cell, ending on
 *   short straight stubs and lone balls in the gaps.
 *
 * The run is nalee-3d's `createNalee3dSystem` step for step, as this sketch
 * used to drive it (a steer hook that ranks the stroke's next cell first, and
 * a random source that answers the system's spawn pick with the best start):
 * the same spawns, ticks, respawns, fill target and step cap, and on the
 * steered walker's choice the same free-neighbour order and tie pick. It runs
 * here on the compact skin, and a tick visits only the walkers still alive (the
 * system's tick visits every walker ever spawned).
 */
function* growStrokes(
  terrain: Terrain,
  visible: Uint8Array,
  seed: string,
): Work<{ skin: Skin; walkers: Walker3[] }> {
  const { grid } = terrain;
  const cfg = config.strokes;
  // the flow field reads the seed's noise, which no draw from the stream moves
  const rng = Random.createRandom(seed);
  const skin = createSkin(terrain, visible);
  const { owner } = skin;
  const topAt = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= grid || y >= grid ? -1 : terrain.top[x + grid * y];

  // per column: the fall-line part (scaled by the slope weight) and the flow
  // part of the wanted direction; the slope takes over as the ground steepens
  const fallX = new Float32Array(grid * grid);
  const fallY = new Float32Array(grid * grid);
  const flowX = new Float32Array(grid * grid);
  const flowY = new Float32Array(grid * grid);
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const c = x + grid * y;
      const mag = Math.hypot(terrain.gx[c], terrain.gy[c]);
      const s = smoothstep(0, cfg.flat, mag);
      const a = rng.noise2D(x / terrain.k + 113.7, y / terrain.k + 113.7, cfg.flowFreq) * Math.PI;
      fallX[c] = (s * terrain.gx[c]) / (mag || 1);
      fallY[c] = (s * terrain.gy[c]) / (mag || 1);
      flowX[c] = (1 - s) * Math.cos(a);
      flowY[c] = (1 - s) * Math.sin(a);
    }
    if ((y & 31) === 31) yield (0.05 * y) / grid;
  }

  /** The heading a stroke of sense `sign` takes from cell i, as a plan code (see PLANS). */
  function planAt(i: number, sign: number): number {
    const c = skin.x[i] + grid * skin.y[i];
    const vx = sign * fallX[c] + flowX[c];
    const vy = sign * fallY[c] + flowY[c];
    const sense = sign > 0 ? 0 : 4;
    if (Math.abs(vx) >= Math.abs(vy)) return sense + (Math.sign(vx) < 0 ? 1 : 0);
    return sense + (Math.sign(vy) < 0 ? 3 : 2);
  }

  /** The stroke's next free cell from cell i, or −1 where it ends. */
  function next(i: number, plan: number): number {
    const { sign, dx, dy } = PLANS[plan];
    const x = skin.x[i];
    const y = skin.y[i];
    const z = skin.z[i];
    const c = x + grid * y;
    const vx = sign * fallX[c] + flowX[c];
    const vy = sign * fallY[c] + flowY[c];
    if (Math.abs(dx ? vy : vx) > cfg.hold * Math.abs(dx ? vx : vy)) return -1;
    const ahead = topAt(x + dx, y + dy);
    if (ahead < 0) return -1;
    // riser first: down to the top ahead, or up our own column while it rises
    // toward a higher top ahead; otherwise straight on at this level
    const own = topAt(x, y);
    const vz = z > ahead ? -1 : z < ahead && z < own ? 1 : 0;
    const riser = vz ? cellAt(skin, x, y, z + vz) : -1;
    if (riser >= 0 && owner[riser] === -1) return riser;
    const on = cellAt(skin, x + dx, y + dy, z);
    if (on >= 0 && owner[on] === -1) return on;
    return -1;
  }

  // A stroke never comes back to a cell it has laid: each step goes one cell
  // ahead on its fixed heading, or up or down its own column toward the top
  // ahead, never both ways. So "free" needs no record of the stroke's own cells.

  /** Cells a stroke from cell i would lay on the lattice as it stands. */
  function reach(i: number, plan: number): number {
    let cells = 0;
    for (let n = next(i, plan); n >= 0; n = next(n, plan)) cells++;
    return cells;
  }

  // On the empty lattice a stroke from a cell runs on to the same cells as any
  // stroke of the same heading that passes through it, so its reach is one more
  // than the next cell's: each (cell, heading) is walked once, not once per start.
  const emptyReach = new Int32Array(skin.count * 8).fill(-1);
  const chain: number[] = [];
  function firstReach(start: number, plan: number): number {
    let n = start;
    let known = 0;
    while (n >= 0) {
      const memo = emptyReach[n * 8 + plan];
      if (memo >= 0) {
        known = memo + 1;
        break;
      }
      chain.push(n);
      n = next(n, plan);
    }
    // the last cell walked has no next (reach 0) or steps onto a known one
    let r = n >= 0 ? known : 0;
    for (let j = chain.length - 1; j >= 0; j--, r++) emptyReach[chain[j] * 8 + plan] = r;
    chain.length = 0;
    return emptyReach[start * 8 + plan];
  }

  const base = Random.createRandom(seed);
  /** Each walker's plan code, by walker id. */
  const plans: number[] = [];

  // Lazy greedy: every (cell, sense) start sits in a max-heap on its reach, ties
  // broken by a seeded key. Reach only shrinks as the lattice fills, so a stored
  // reach is an upper bound: pop the top, re-measure it, and take it if it still
  // beats the next stored bound; otherwise push it back with its new reach.
  // Start s is cell s >> 1, sense +1 for even s.
  const heap = new StartHeap(skin.count * 2);
  for (let i = 0; i < skin.count; i++) {
    for (const sign of [1, -1]) {
      const s = 2 * i + (sign > 0 ? 0 : 1);
      const plan = planAt(i, sign);
      heap.plan[s] = plan;
      heap.reach[s] = firstReach(i, plan);
      heap.key[s] = base.value();
      heap.push(s);
    }
    if ((i & 16383) === 16383) yield 0.05 + (0.25 * i) / skin.count;
  }
  /** The start whose stroke runs longest now, or −1. */
  function bestStart(): number {
    for (let s = heap.pop(); s >= 0; s = heap.pop()) {
      if (owner[s >> 1] !== -1) continue;
      heap.reach[s] = reach(s >> 1, heap.plan[s]);
      const rival = heap.peek();
      if (rival < 0 || heap.before(s, rival)) return s;
      heap.push(s);
    }
    return -1;
  }

  const random: Rng = {
    value: () => base.value(),
    getSeed: () => base.getSeed(),
    pick: <T>(items: T[]): T => base.pick(items),
  };

  // a taken cell's starts leave the heap at once, rather than being popped later
  const occupy = (i: number, id: number) => {
    owner[i] = id;
    skin.occupied++;
    heap.remove(2 * i);
    heap.remove(2 * i + 1);
  };

  /**
   * Each walker's next cell as last found, by id. It stays right while that
   * cell is free: cells are only ever taken, so a riser step found free stays
   * first, and a cell ahead found free stays second to a riser that was not.
   */
  const ahead: number[] = [];
  const nextOf = (w: Walker3): number => {
    const n = ahead[w.id];
    if (n >= 0 && owner[n] === -1) return n;
    return (ahead[w.id] = next(w.path[w.path.length - 1], plans[w.id]));
  };

  /**
   * nalee-3d's `chooseSteered` under this sketch's steer hook (weight 1 on the
   * stroke's next cell, 0 elsewhere): the next cell if there is one (it is a
   * free neighbour), else the only free neighbour, else a seeded pick among the
   * free neighbours in DIRECTIONS order; −1 when boxed in.
   */
  const around: number[] = [];
  function choose(walker: Walker3): number {
    const n = nextOf(walker);
    if (n >= 0) return n;
    const tip = walker.path[walker.path.length - 1];
    const x = skin.x[tip];
    const y = skin.y[tip];
    const z = skin.z[tip];
    around.length = 0;
    for (const d of DIRECTIONS) {
      const j = cellAt(skin, x + d.x, y + d.y, z + d.z);
      if (j >= 0 && owner[j] === -1) around.push(j);
    }
    if (around.length === 0) return -1;
    return around.length === 1 ? around[0] : random.pick(around);
  }

  // The run, as `createNalee3dSystem` and the old sketch loop ran it.
  const total = skin.count;
  const target = Math.ceil(Math.min(1, Math.max(0, cfg.fill)) * total);
  const maxSteps = total * 4;
  const walkers: Walker3[] = [];
  const alive: Walker3[] = [];
  let step = 0;
  const reached = () => skin.occupied >= target || skin.occupied === total;
  const spawn = () => {
    if (reached()) return;
    // the system's `random.pick(lattice.free)`: the best start
    const s = bestStart();
    plans.push(heap.plan[s]);
    ahead.push(-1);
    const walker = makeWalker3(walkers.length, s >> 1, step, random);
    occupy(s >> 1, walker.id);
    walkers.push(walker);
    alive.push(walker);
  };
  for (let i = 0; i < cfg.walkers; i++) spawn();
  let complete = reached();
  while (!complete) {
    if ((step & 1023) === 1023) yield 0.3 + (0.7 * skin.occupied) / Math.max(1, target);
    // one system tick
    step++;
    let moved = 0;
    for (const walker of alive) {
      if (walker.state !== 'alive') continue;
      const n = choose(walker);
      if (n < 0) {
        walker.state = 'dead';
        continue;
      }
      occupy(n, walker.id);
      walker.path.push(n);
      walker.steps.push(step);
      moved++;
      if (reached()) {
        complete = true;
        break;
      }
    }
    if (!complete) {
      if (moved === 0) for (let i = 0; i < cfg.respawn; i++) spawn();
      if (reached() || step >= maxSteps) complete = true;
    }
    // the stroke ends where its next cell is taken or the ground runs out;
    // the live walkers stay in spawn order
    let kept = 0;
    for (const w of alive) {
      if (w.state === 'alive' && nextOf(w) < 0) w.state = 'dead';
      if (w.state === 'alive') alive[kept++] = w;
    }
    alive.length = kept;
  }
  return { skin, walkers };
}

/** A stroke's fixed plan heading (one grid axis, one way) and its sense on the slope. */
type StrokePlan = {
  /** +1 climbs the fall line, −1 descends it. */
  sign: number;
  dx: number;
  dy: number;
};

/** The eight plans by code: sense (+1 for 0–3), then +x, −x, +y, −y. */
const PLANS: StrokePlan[] = [1, -1].flatMap((sign) => [
  { sign, dx: 1, dy: 0 },
  { sign, dx: -1, dy: 0 },
  { sign, dx: 0, dy: 1 },
  { sign, dx: 0, dy: -1 },
]);

const toWorld = ({ grid, levels }: Terrain, n: Node3): Vec3 => [
  n.x - (grid - 1) / 2,
  n.y - (grid - 1) / 2,
  n.z - (levels - 1) / 2,
];

/**
 * A terrain's height bands. `at` takes a band height in density-1 levels
 * (`topHeight` for a column's top, `levelHeight` for any other level: a riser
 * cell, or a pixel of a ground wall); `of` is a lattice cell's band.
 */
type Bands = {
  of: (cell: Cell) => number;
  at: (h: number) => number;
  topHeight: (column: number) => number;
  levelHeight: (z: number) => number;
};

/**
 * Height bands for `count` colours: band edges at the quantiles of the
 * visible columns' heights, so each band covers about the same share of the
 * ground in frame (0 = the basins).
 */
function heightBands(terrain: Terrain, visible: Uint8Array, count: number, continuous = false): Bands {
  if (continuous) return smoothBands(terrain, visible, count);
  // Edges are density-1 levels, from the density-1 tops of the columns in
  // frame, and a dense level counts as the density-1 level it rounds to: so the
  // band contours stay where density 1 puts them. (Quantiles of the dense tops
  // would even out as the levels get finer, and land on a different whole
  // level, ~10% of the ground, whenever the share at an edge is close.)
  const { k, grid, top1 } = terrain;
  const grid1 = Math.round((grid - 1) / k) + 1;
  const inFrame: number[] = [];
  for (let y = 0; y < grid1; y++) {
    for (let x = 0; x < grid1; x++) {
      if (visible[Math.round(x * k) + grid * Math.round(y * k)] === 1) inFrame.push(top1[x + grid1 * y]);
    }
  }
  const sorted = Int32Array.from(inFrame).sort();
  const edges = Array.from(
    { length: count - 1 },
    (_, i) => sorted[Math.floor(((i + 1) / count) * sorted.length)],
  );
  // a top cell by its column's own height (rounding a dense level again would
  // push every half-level column up), a riser cell by its level
  return bandsOn(terrain, edges, (c) => Math.round(terrain.height[c] / k), (z) => Math.round(z / k));
}

/**
 * Height bands on the continuous height, for the ramp: the whole density-1
 * levels `heightBands` uses are only `levels` values (16 by default), so past
 * a dozen bands most quantile edges would land on the same level and leave
 * bands empty. Here the edges are quantiles of the in-frame columns' heights in
 * density-1 levels (height / k, unrounded), a top cell takes its column's
 * height and a riser cell its own level / k. Quantiles of a continuous field
 * do not jump with the level count, so the contours hold across densities.
 */
function smoothBands(terrain: Terrain, visible: Uint8Array, count: number): Bands {
  const { k, grid, height } = terrain;
  const inFrame: number[] = [];
  for (let c = 0; c < grid * grid; c++) if (visible[c] === 1) inFrame.push(height[c] / k);
  const sorted = Float64Array.from(inFrame).sort();
  const edges = Array.from(
    { length: count - 1 },
    (_, i) => sorted[Math.floor(((i + 1) / count) * sorted.length)] ?? Infinity,
  );
  return bandsOn(terrain, edges, (c) => height[c] / k, (z) => z / k);
}

/** Material samples per density-1 cell along each axis (see `materialField`). */
const MATERIAL_RES = 4;
/**
 * How sharply drainage favours the steepest way down: each lower neighbour
 * gets water in proportion to (drop / distance)^this. 1 spreads it like a
 * sheet; large values send it all down one line, as on a grid (D8), with
 * gullies stuck to the grid's axes and diagonals. 4 gathers clear lines that
 * still follow the slope.
 */
const DRAIN_EXPONENT = 4;

/**
 * A terrain's material: per dense column, 0 (the ramp's dark end) to 1 (its
 * pale end), and the share of in-frame columns that are steep and that are
 * drainage, for the readout.
 */
type Material = { value: Float32Array; steepShare: number; drainShare: number };

/**
 * The material value (see `config.colour.material`). Everything is worked
 * out on its own grid, MATERIAL_RES points per density-1 cell over the whole
 * footprint, whatever the density, from the dense height read back in
 * density-1 levels; so slope, drainage and the blur measure the same ground
 * at density 1, 3 or 12, and the bands stay where they are (the density
 * keeps the composition). Each dense column then reads the grid bilinearly.
 *
 * - Slope: central differences over ±`reach` density-1 cells.
 * - Drainage: every point starts with its own area and, highest first,
 *   passes all it holds to its lower neighbours (of eight) in proportion to
 *   (drop / distance)^DRAIN_EXPONENT, so pits and the footprint's edges keep
 *   theirs. The footprint is wider than the frame, so ground running in from
 *   off the frame still counts.
 */
function materialField(terrain: Terrain, visible: Uint8Array): Material {
  const { k, grid, height } = terrain;
  const m = config.colour.material;
  const R = MATERIAL_RES;
  const grid1 = (grid - 1) / k;
  const side = Math.round(grid1 * R) + 1;
  const n = side * side;
  /** Dense height at density-1 position (fx, fy), in density-1 levels. */
  const heightAt = (fx: number, fy: number): number => {
    const x = Math.min(grid - 1, fx * k);
    const y = Math.min(grid - 1, fy * k);
    const x0 = Math.min(grid - 2, Math.floor(x));
    const y0 = Math.min(grid - 2, Math.floor(y));
    const ax = x - x0;
    const ay = y - y0;
    const i = x0 + grid * y0;
    const h =
      (height[i] * (1 - ax) + height[i + 1] * ax) * (1 - ay) +
      (height[i + grid] * (1 - ax) + height[i + grid + 1] * ax) * ay;
    return h / k;
  };
  // Only the density-1 columns' heights are read (exact at whole k), and the
  // points between are a Catmull-Rom surface through them: so every density
  // sees one surface. (Reading the dense heights between would give density 1
  // flat facets whose creases gather the water into grid lines.)
  const side1 = Math.round(grid1) + 1;
  const h1 = new Float32Array(side1 * side1);
  for (let y = 0; y < side1; y++) for (let x = 0; x < side1; x++) h1[x + side1 * y] = heightAt(x, y);
  const h1At = (x: number, y: number) =>
    h1[Math.min(side1 - 1, Math.max(0, x)) + side1 * Math.min(side1 - 1, Math.max(0, y))];
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const h = new Float32Array(n);
  const row = [0, 0, 0, 0];
  for (let y = 0; y < side; y++) {
    const y0 = Math.floor(y / R);
    const ty = y / R - y0;
    for (let x = 0; x < side; x++) {
      const x0 = Math.floor(x / R);
      const tx = x / R - x0;
      for (let j = 0; j < 4; j++) {
        const yy = y0 - 1 + j;
        row[j] = cr(h1At(x0 - 1, yy), h1At(x0, yy), h1At(x0 + 1, yy), h1At(x0 + 2, yy), tx);
      }
      h[x + side * y] = cr(row[0], row[1], row[2], row[3], ty);
    }
  }
  const at = (x: number, y: number) =>
    h[Math.min(side - 1, Math.max(0, x)) + side * Math.min(side - 1, Math.max(0, y))];

  // slope in levels per density-1 cell
  const reach = Math.max(1, Math.round(m.reach * R));
  const steepness = new Float32Array(n);
  // the massif has its own thresholds (see `config.colour.material.massif`)
  const { gentle, steep: steepAt } = config.terrain.style === 'massif' ? m.massif : m;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const gx = (at(x + reach, y) - at(x - reach, y)) / ((2 * reach) / R);
      const gy = (at(x, y + reach) - at(x, y - reach)) / ((2 * reach) / R);
      steepness[x + side * y] = smoothstep(gentle, Math.max(gentle + 1e-3, steepAt), Math.hypot(gx, gy));
    }
  }

  // drainage, in density-1 cells of uphill area
  const area = new Float64Array(n).fill(1 / (R * R));
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => h[b] - h[a] || a - b);
  const NX = [1, -1, 0, 0, 1, 1, -1, -1];
  const NY = [0, 0, 1, -1, 1, -1, 1, -1];
  const weight = new Float64Array(8);
  for (const i of order) {
    const x = i % side;
    const y = (i - x) / side;
    let total = 0;
    for (let d = 0; d < 8; d++) {
      const nx = x + NX[d];
      const ny = y + NY[d];
      weight[d] = 0;
      if (nx < 0 || ny < 0 || nx >= side || ny >= side) continue;
      const drop = h[i] - h[nx + side * ny];
      if (drop <= 0) continue;
      weight[d] = (drop / (d < 4 ? 1 : Math.SQRT2)) ** DRAIN_EXPONENT;
      total += weight[d];
    }
    if (total === 0) continue;
    for (let d = 0; d < 8; d++) {
      if (weight[d] > 0) area[x + NX[d] + side * (y + NY[d])] += (area[i] * weight[d]) / total;
    }
  }
  const mid = Math.log2(Math.max(1e-6, m.drainage));
  const soft = Math.max(1e-3, m.drainSoft);
  const value = new Float32Array(n);
  const drained = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const base = m.gentleTone + (m.steepTone - m.gentleTone) * steepness[i];
    drained[i] = smoothstep(mid - soft, mid + soft, Math.log2(area[i]));
    value[i] = base + (1 - base) * m.drainStrength * drained[i];
  }
  const soft1 = Math.round(m.soften * R);
  if (soft1 > 0) for (let pass = 0; pass < 2; pass++) boxBlur(value, side, soft1);

  // each dense column reads the grid bilinearly
  const out = new Float32Array(grid * grid);
  let inFrame = 0;
  let steep = 0;
  let drain = 0;
  const read = (f: Float32Array, gx: number, gy: number) => {
    const x0 = Math.min(side - 2, Math.floor(gx));
    const y0 = Math.min(side - 2, Math.floor(gy));
    const ax = gx - x0;
    const ay = gy - y0;
    const j = x0 + side * y0;
    return (
      (f[j] * (1 - ax) + f[j + 1] * ax) * (1 - ay) + (f[j + side] * (1 - ax) + f[j + side + 1] * ax) * ay
    );
  };
  for (let y = 0; y < grid; y++) {
    const gy = Math.min(side - 1, (y / k) * R);
    for (let x = 0; x < grid; x++) {
      const gx = Math.min(side - 1, (x / k) * R);
      const c = x + grid * y;
      out[c] = Math.min(1, Math.max(0, read(value, gx, gy)));
      if (visible[c] !== 1) continue;
      inFrame++;
      if (read(steepness, gx, gy) > 0.5) steep++;
      if (read(drained, gx, gy) > 0.5) drain++;
    }
  }
  return { value: out, steepShare: steep / (inFrame || 1), drainShare: drain / (inFrame || 1) };
}

/** A separable box blur of radius `r` samples over a side × side field, in place, edges clamped. */
function boxBlur(f: Float32Array, side: number, r: number) {
  const line = new Float32Array(side);
  const width = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    const step = pass === 0 ? 1 : side;
    const next = pass === 0 ? side : 1;
    for (let l = 0; l < side; l++) {
      const o = l * next;
      for (let i = 0; i < side; i++) line[i] = f[o + i * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += line[Math.min(side - 1, Math.max(0, i))];
      for (let i = 0; i < side; i++) {
        f[o + i * step] = sum / width;
        sum += line[Math.min(side - 1, i + r + 1)] - line[Math.max(0, i - r)];
      }
    }
  }
}

/**
 * Bands by material, for `count` colours: a column's band is its material
 * value's share of the ramp, the same for its top and every riser cell and
 * ground wall under it (a wall is a step face, steep ground itself, and
 * reads as its column). `topHeight` returns the material value, so `at`
 * of it is the band.
 */
function materialBands(material: Material, terrain: Terrain, count: number): Bands {
  const { grid } = terrain;
  const { value } = material;
  const at = (v: number) => Math.min(count - 1, Math.max(0, Math.floor(v * count)));
  return {
    of: ({ x, y }) => at(value[x + grid * y]),
    at,
    topHeight: (c) => value[c],
    levelHeight: () => 0,
  };
}

function bandsOn(
  terrain: Terrain,
  edges: number[],
  topHeight: (column: number) => number,
  levelHeight: (z: number) => number,
): Bands {
  const { grid, top } = terrain;
  const at = (h: number): number => {
    let band = 0;
    while (band < edges.length && h >= edges[band]) band++;
    return band;
  };
  const of = ({ x, y, z }: Cell): number => {
    const c = x + grid * y;
    return at(z === top[c] ? topHeight(c) : levelHeight(z));
  };
  return { of, at, topHeight, levelHeight };
}

/**
 * The hillshade. The engine lights pipes from a camera-space key light
 * (−0.55, −0.6, 0.58) (screen right, screen down, toward the viewer); taken
 * into world space through the isometric camera, its horizontal part points
 * toward +y (and a little −x): the same side `box` lights more strongly.
 */
const LIGHT: [number, number] = (() => {
  const [kr, kd, kv] = [-0.55, -0.6, 0.58];
  const x = (kr + kd * SIN + kv * COS) / R2;
  const y = (-kr + kd * SIN + kv * COS) / R2;
  const m = Math.hypot(x, y);
  return [x / m, y / m];
})();


/**
 * Per column, a whole-number shade step in [−steps, steps]: how far the
 * column's slope (read over ±reach cells) faces toward the light (+) or away
 * from it (−). Flat ground is 0.
 */
function hillshade(terrain: Terrain): Int8Array {
  const { grid } = terrain;
  const out = new Int8Array(grid * grid);
  const { shadeFull: full, shadeSteps: steps, shadeSun } = config.colour;
  const [lx, ly] = shadeSun ? sunDirection() : LIGHT;
  // reach is in density-1 cells; the slope it reads is levels per cell, the same at any density
  const reach = Math.max(1, Math.round(config.colour.shadeReach * terrain.k));
  const h = (x: number, y: number) =>
    terrain.height[Math.min(grid - 1, Math.max(0, x)) + grid * Math.min(grid - 1, Math.max(0, y))];
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const gx = (h(x + reach, y) - h(x - reach, y)) / (2 * reach);
      const gy = (h(x, y + reach) - h(x, y - reach)) / (2 * reach);
      // the ground faces down its gradient: toward −g
      const facing = -(gx * lx + gy * ly) / full;
      out[x + grid * y] = Math.round(Math.max(-1, Math.min(1, facing)) * steps);
    }
  }
  return out;
}

/** `hex` with its OKLCH lightness moved by `dl`, clamped into sRGB. */
function shiftLightness(hex: string, dl: number): string {
  const c = oklch(hex)!;
  return formatHex(clampRgb({ ...c, l: Math.min(1, Math.max(0, c.l + dl)) }));
}

/** `hex` with its OKLCH lightness moved by `dl` and its hue by `dh` degrees, clamped into sRGB. */
function shiftColour(hex: string, dl: number, dh: number): string {
  if (dh === 0) return shiftLightness(hex, dl);
  const c = oklch(hex)!;
  return formatHex(
    clampRgb({ ...c, l: Math.min(1, Math.max(0, c.l + dl)), h: (c.h ?? 0) + dh }),
  );
}

/** Streak shifts are whole steps in [−STREAK_LEVELS, STREAK_LEVELS], scaled by the amount. */
const STREAK_LEVELS = 16;

/** FNV-1a over the string's UTF-16 units: the seed as a 32-bit number. */
function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** A 32-bit integer mix (lowbias32): equal inputs give equal outputs, near ones far apart. */
function mix32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Each stroke's streak shift as whole steps in [−STREAK_LEVELS, STREAK_LEVELS]: lightness and hue. */
type StreakShifts = { l: Int8Array; h: Int8Array };

/**
 * Every stroke's streak shift. Per stroke: a field value, value noise read at
 * the stroke's middle in density-1 cells (so the streaks keep their place and
 * size at any density), `width` cells per noise cell across the stroke's axis
 * and `length` along it; plus a grain, the stroke's own random value (a
 * triangular sum of two uniforms for lightness, so most strokes stay near the
 * field). Mixed as (1 − grain)·field + grain·own. Lightness and hue read
 * fields at different offsets. Everything random is a hash of the seed and the
 * stroke's index: no draw from any seeded stream.
 */
function streakShifts(walkers: Walker3[], skin: Skin, terrain: Terrain, seed: string): StreakShifts {
  const { width, length, grain } = config.colour.streaks;
  const seedHash = hashString(seed);
  const k = terrain.k;
  // per-seed field offsets, in noise cells
  const off = (salt: number) => (mix32(seedHash ^ salt) / 2 ** 32) * 997;
  const [ox, oy, hx, hy] = [off(0x51), off(0x52), off(0x53), off(0x54)];
  const field = (across: number, along: number, x0: number, y0: number) =>
    // value noise sits mostly near its middle: spread it, then hold it to [−1, 1]
    Math.max(-1, Math.min(1, (noise(across / width + x0, along / length + y0) * 2 - 1) * 1.6));
  const u = (v: number) => (v & 0xffff) / 0xffff;
  const n = walkers.length;
  const l = new Int8Array(n);
  const h = new Int8Array(n);
  for (let w = 0; w < n; w++) {
    const path = walkers[w].path;
    const a = path[0];
    const b = path[path.length - 1];
    // the middle, in density-1 cells; the stroke runs along x or y (or is one cell)
    const mx = (skin.x[a] + skin.x[b]) / 2 / k;
    const my = (skin.y[a] + skin.y[b]) / 2 / k;
    const alongX = skin.x[a] !== skin.x[b];
    const [across, along] = alongX ? [my, mx] : [mx, my];
    const r1 = mix32(seedHash ^ mix32(2 * w + 1));
    const r2 = mix32(r1 ^ 0x9e3779b9);
    const ownL = u(r1) + u(r1 >>> 16) - 1;
    const ownH = 2 * u(r2) - 1;
    const fl = field(across, along, ox, oy);
    const fh = field(across, along, hx, hy);
    l[w] = Math.round(((1 - grain) * fl + grain * ownL) * STREAK_LEVELS);
    h[w] = Math.round(((1 - grain) * fh + grain * ownH) * STREAK_LEVELS);
  }
  return { l, h };
}

/** Top level of a column, or −1 off the grid. */
const topOf = ({ grid, top }: Terrain, x: number, y: number): number =>
  x < 0 || y < 0 || x >= grid || y >= grid ? -1 : top[x + grid * y];

/**
 * Where a cell's pipe is drawn. A top cell sits on its column, centred. A riser
 * cell (below its column's top) is inside the solid ground, so it moves out to
 * the step face it climbs or drops: across to the neighbour whose top is at or
 * below it (the stroke's own axis first, then any side, lowest first), with its
 * centre one pipe radius off the face.
 */
function displayPoint(terrain: Terrain, n: Node3, heading: [number, number] | null): Vec3 {
  const [wx, wy, wz] = toWorld(terrain, n);
  if (n.z >= topOf(terrain, n.x, n.y)) return [wx, wy, wz];
  const sides = heading
    ? [heading, [-heading[0], -heading[1]]]
    : NEIGHBOURS;
  let face: number[] | null = null;
  for (const pass of heading ? [sides, NEIGHBOURS] : [sides]) {
    let low = Infinity;
    for (const [dx, dy] of pass) {
      const t = topOf(terrain, n.x + dx, n.y + dy);
      if (t >= 0 && t <= n.z && t < low) {
        low = t;
        face = [dx, dy];
      }
    }
    if (face) break;
  }
  if (!face) return [wx, wy, wz];
  const out = 0.5 + drawnRadius(terrain.k);
  return [wx + face[0] * out, wy + face[1] * out, wz];
}

/**
 * A walker's path as drawn points. Risers sit on their step faces (see
 * `displayPoint`), so where a stroke goes over a step's lip a corner is put in:
 * the pipe runs level at the higher point's height out to the face, then
 * drops (or climbs) down it.
 */
function toPipe(
  walker: Walker3,
  skin: Skin,
  terrain: Terrain,
  colorOf: (n: Node3) => Color,
): Pipe {
  const nodes = walker.path.map((i) => nodeOf(skin, i));
  let heading: [number, number] | null = null;
  for (let i = 1; i < nodes.length && !heading; i++) {
    const dx = nodes[i].x - nodes[i - 1].x;
    const dy = nodes[i].y - nodes[i - 1].y;
    if (dx || dy) heading = [dx, dy];
  }
  const shown = nodes.map((n) => displayPoint(terrain, n, heading));
  const points: Vec3[] = [shown[0]];
  const colors: Color[] = [colorOf(nodes[0])];
  for (let i = 1; i < shown.length; i++) {
    const p = shown[i - 1];
    const q = shown[i];
    const flat = p[0] !== q[0] || p[1] !== q[1];
    if (flat && p[2] !== q[2]) {
      // the corner is level with the higher cell, and takes its colour
      const [lo, hi, hiNode] = p[2] < q[2] ? [p, q, nodes[i]] : [q, p, nodes[i - 1]];
      points.push([lo[0], lo[1], hi[2]]);
      colors.push(colorOf(hiNode));
    }
    points.push(q);
    colors.push(colorOf(nodes[i]));
  }
  return { points, colors };
}

/** A growable column of doubles: pushed one at a time, read back as a Float64Array of the pushed length. */
class Doubles {
  data = new Float64Array(1 << 16);
  length = 0;
  push(v: number) {
    if (this.length === this.data.length) {
      const grown = new Float64Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    this.data[this.length++] = v;
  }
  done(): Float64Array {
    return this.data.slice(0, this.length);
  }
}

/**
 * Every pipe as primitives. Each step between cells is one piece, split in
 * half where its two cells differ in colour; consecutive pieces on the same
 * axis and in the same colour merge into one cylinder. Balls go at the
 * pipe's start, each turn and the end, so a lone cell is just its ball; a
 * colour change on a straight run needs none, since the flat ends meet.
 * Then the order, nearest first: by depth (the two ends' `project` depths
 * summed), ties in the order made, as a stable sort leaves them.
 *
 * Pipes come one at a time from `pipeOf` and go straight into flat columns,
 * so no pipe's points outlive its primitives.
 */
function* primitivesOf(count: number, pipeOf: (n: number) => Pipe): Work<Primitives> {
  const A = [new Doubles(), new Doubles(), new Doubles(), new Doubles(), new Doubles(), new Doubles()];
  const ball: number[] = [];
  const color: Color[] = [];
  const depth = new Doubles();
  // project(t, x, y, z).d, inlined
  const d = (p: Vec3) => ((p[0] + p[1]) / R2) * COS + p[2] * SIN;
  const add = (a: Vec3, b: Vec3, c: Color, isBall: boolean) => {
    A[0].push(a[0]);
    A[1].push(a[1]);
    A[2].push(a[2]);
    A[3].push(b[0]);
    A[4].push(b[1]);
    A[5].push(b[2]);
    ball.push(isBall ? 1 : 0);
    color.push(c);
    depth.push(d(a) + d(b));
  };
  /** The step's direction as one number: each axis's sign. */
  const axis = (a: Vec3, b: Vec3) =>
    (Math.sign(b[0] - a[0]) + 1) * 9 + (Math.sign(b[1] - a[1]) + 1) * 3 + (Math.sign(b[2] - a[2]) + 1);
  type Piece = { a: Vec3; b: Vec3; color: Color };
  const pieces: Piece[] = [];
  for (let n = 0; n < count; n++) {
    if ((n & 511) === 511) yield (0.8 * n) / count;
    const { points, colors } = pipeOf(n);
    add(points[0], points[0], colors[0], true);
    pieces.length = 0;
    for (let i = 1; i < points.length; i++) {
      const [p, q, cp, cq] = [points[i - 1], points[i], colors[i - 1], colors[i]];
      if (cp === cq) {
        pieces.push({ a: p, b: q, color: cp });
        continue;
      }
      const m: Vec3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      pieces.push({ a: p, b: m, color: cp }, { a: m, b: q, color: cq });
    }
    if (pieces.length === 0) continue;
    let run = { ...pieces[0] };
    for (let i = 1; i < pieces.length; i++) {
      const next = pieces[i];
      const turn = axis(run.a, run.b) !== axis(next.a, next.b);
      if (!turn && next.color === run.color) {
        run.b = next.b;
        continue;
      }
      add(run.a, run.b, run.color, false);
      if (turn) add(run.b, run.b, next.color, true);
      run = { ...next };
    }
    add(run.a, run.b, run.color, false);
    add(run.b, run.b, run.color, true);
  }
  yield 0.8;
  const order = yield* nearestFirst(depth.done());
  return {
    count: ball.length,
    ax: A[0].done(),
    ay: A[1].done(),
    az: A[2].done(),
    bx: A[3].done(),
    by: A[4].done(),
    bz: A[5].done(),
    ball: Uint8Array.from(ball),
    color,
    order,
  };
}

/**
 * Indices of `depth` from the largest (nearest) to the smallest, equal depths
 * in index order: what a stable sort by descending depth gives, found by a
 * radix sort on the doubles' bits. A double's bits, sign bit flipped (all
 * bits flipped when negative), order like the values; flipped once more they
 * order largest first. Four stable 16-bit passes keep equal keys in index
 * order. −0 is added to 0 first, so it sorts as 0.
 */
function* nearestFirst(depth: Float64Array): Work<Uint32Array> {
  const n = depth.length;
  const values = new Float64Array(n);
  for (let k = 0; k < n; k++) values[k] = depth[k] + 0;
  const bits = new Uint32Array(values.buffer);
  const hi = new Uint32Array(n);
  const lo = new Uint32Array(n);
  for (let k = 0; k < n; k++) {
    // little-endian: the low word first
    const h = bits[2 * k + 1];
    const l = bits[2 * k];
    if (h & 0x80000000) {
      hi[k] = h;
      lo[k] = l;
    } else {
      hi[k] = ~(h | 0x80000000) >>> 0;
      lo[k] = ~l >>> 0;
    }
  }
  const a = new Uint32Array(n);
  const b = new Uint32Array(n);
  for (let k = 0; k < n; k++) a[k] = k;
  const counts = new Uint32Array(65537);
  yield 0.84;
  radixPass(lo, 0, a, b, counts);
  yield 0.88;
  radixPass(lo, 16, b, a, counts);
  yield 0.92;
  radixPass(hi, 0, a, b, counts);
  yield 0.96;
  radixPass(hi, 16, b, a, counts);
  return a;
}

/** One stable counting pass on 16 bits of `word`, from `from` into `to`. */
function radixPass(word: Uint32Array, shift: number, from: Uint32Array, to: Uint32Array, counts: Uint32Array) {
  const n = from.length;
  counts.fill(0);
  for (let k = 0; k < n; k++) counts[((word[k] >>> shift) & 0xffff) + 1]++;
  for (let d = 0; d < 65536; d++) counts[d + 1] += counts[d];
  for (let j = 0; j < n; j++) {
    const k = from[j];
    to[counts[(word[k] >>> shift) & 0xffff]++] = k;
  }
}

/**
 * How much bare ground the finished frame shows between the pipes: the share
 * of the buffer where the ground was drawn and no pipe covers it. Once pipes
 * are at their thinnest (MIN_PIPE_PX) and cells keep shrinking, it falls
 * toward none, and the picture becomes solid colour bands.
 */
/**
 * Atmospheric haze, a pass over the finished buffer: each drawn pixel is mixed
 * toward `sky` (per sRGB channel) by `amount × ramp`, where the ramp is 0 up
 * to `start` of the way from the nearest drawn depth to the farthest and rises
 * linearly to 1 at the farthest. Empty (sky) pixels are left alone.
 */
function hazeOver(t: PixelTarget, sky: Color, amount: number, start: number) {
  const { zb, pix } = t;
  let near = -Infinity;
  let far = Infinity;
  for (let i = 0; i < zb.length; i++) {
    const d = zb[i];
    if (d < -1e8) continue;
    if (d > near) near = d;
    if (d < far) far = d;
  }
  const span = (near - far) * (1 - start);
  if (!(span > 0)) return;
  // weight = amount × (from − d) / span, where `from` is the depth the fade starts at
  const from = near - (near - far) * start;
  const perDepth = amount / span;
  const [sr, sg, sb] = sky;
  for (let i = 0; i < zb.length; i++) {
    const d = zb[i];
    if (d < -1e8 || d >= from) continue;
    const w = (from - d) * perDepth;
    const p = pix[i];
    const r = p & 255;
    const g = (p >> 8) & 255;
    const b = (p >> 16) & 255;
    pix[i] = rgb(r + (sr - r) * w + 0.5, g + (sg - g) * w + 0.5, b + (sb - b) * w + 0.5);
  }
}

/**
 * Per point of a coarse grid over the columns (`stride` dense columns apart,
 * about three per density-1 cell), how much of the shade it takes, 0–1: the
 * cast shadow and the band, combined as two layers of shade (1 − (1−a)(1−b)).
 *
 * Cast shadow: from the point, march toward the sun over the continuous height
 * field in steps of half a density-1 cell, out to `reach`, keeping the
 * steepest rise seen (height gained over distance, levels per cell: one level
 * is one cell in world space). The point is lit while that horizon stays under
 * the sun's slope tan(height) and shaded once it is above, the change spread
 * over ±`softness` of slope: a near ridge gives a sharp edge, a far one a
 * wide soft one, as a sun of some size does. Heights and distances are dense
 * levels and cells, so slopes, and the shadows, are the same at any density.
 *
 * Band: value noise read across a stripe direction (`width` density-1 cells
 * per noise cell) and slowly along it (eight times longer), offset per seed by
 * a hash, so it is a soft stripe or two across the frame, never a draw from a
 * seeded stream; only its upper part shades (smoothstep 0.5–0.7).
 */
type ShadeField = { field: Float32Array; side: number; stride: number };

/** The shadow's sun in the ground plane: the engine's light turned `sun` degrees (unit, toward the sun). */
function sunDirection(): [number, number] {
  const a = (config.colour.shadow.sun * Math.PI) / 180;
  const [lx, ly] = LIGHT;
  return [lx * Math.cos(a) - ly * Math.sin(a), lx * Math.sin(a) + ly * Math.cos(a)];
}

function shadeField(terrain: Terrain, seed: string): ShadeField {
  const { grid, k, height } = terrain;
  const { strength, sun, height: elevation, softness, reach, band } = config.colour.shadow;
  const stride = Math.max(1, Math.round(k / 3));
  const side = Math.ceil((grid - 1) / stride) + 1;
  const field = new Float32Array(side * side);
  const [dx, dy] = sunDirection();
  const tanSun = Math.tan((elevation * Math.PI) / 180);
  const soft = Math.max(1e-3, softness);
  const step = 0.5 * k;
  const steps = Math.max(1, Math.round(reach / 0.5));
  /** Continuous height at a fractional column, or NaN off the grid. */
  const heightAt = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x > grid - 1 || y > grid - 1) return NaN;
    const x0 = Math.min(grid - 2, Math.floor(x));
    const y0 = Math.min(grid - 2, Math.floor(y));
    const fx = x - x0;
    const fy = y - y0;
    const i = x0 + grid * y0;
    return (
      (height[i] * (1 - fx) + height[i + 1] * fx) * (1 - fy) +
      (height[i + grid] * (1 - fx) + height[i + grid + 1] * fx) * fy
    );
  };
  const seedHash = hashString(seed);
  const off = (salt: number) => (mix32(seedHash ^ salt) / 2 ** 32) * 997;
  const [bx, by] = [off(0x61), off(0x62)];
  const ba = (band.angle * Math.PI) / 180;
  const [bc, bs] = [Math.cos(ba), Math.sin(ba)];
  for (let gy = 0; gy < side; gy++) {
    for (let gx = 0; gx < side; gx++) {
      const x = Math.min(grid - 1, gx * stride);
      const y = Math.min(grid - 1, gy * stride);
      let cast = 0;
      if (strength > 0) {
        const h0 = heightAt(x, y);
        let horizon = -Infinity;
        for (let s = 1; s <= steps; s++) {
          const t = s * step;
          const h = heightAt(x + dx * t, y + dy * t);
          if (Number.isNaN(h)) break;
          const rise = (h - h0) / t;
          if (rise > horizon) horizon = rise;
        }
        cast = strength * smoothstep(tanSun - soft, tanSun + soft, horizon);
      }
      let striped = 0;
      if (band.strength > 0) {
        // density-1 cells, so the band keeps its place and size at any density
        const ux = x / k;
        const uy = y / k;
        const along = ux * bc + uy * bs;
        const across = -ux * bs + uy * bc;
        striped = band.strength * smoothstep(0.5, 0.7, noise(across / band.width + bx, along / (8 * band.width) + by));
      }
      field[gx + side * gy] = 1 - (1 - cast) * (1 - striped);
    }
  }
  return { field, side, stride };
}

/**
 * Shades every drawn pixel by the shade field at the ground point under it.
 * The pixel's world position comes back from its screen position and its
 * engine depth: with u = (x − y)/√2 and v = (x + y)/√2, the engine puts the
 * pixel at s = v·sin − z·cos down the screen and depth d = v·cos + z·sin, so
 * v = s·sin + d·cos. The field is read bilinearly there, and the pixel is
 * multiplied by 1 − shade, keeping `cool` more of its blue and 0.4 × `cool`
 * more of its green, so shade darkens and cools a little but never turns violet.
 */
function shadeOver(t: PixelTarget, terrain: Terrain, shade: ShadeField, cool: number) {
  const { width: W, zb, pix, originX, originY, scale } = t;
  const { field, side, stride } = shade;
  const mid = (terrain.grid - 1) / 2;
  const max = side - 1;
  for (let i = 0; i < zb.length; i++) {
    const d = zb[i];
    if (d < -1e8) continue;
    const ix = i % W;
    const iy = (i - ix) / W;
    const u = (ix + 0.5 - originX) / scale;
    const s = (iy + 0.5 - originY) / scale;
    const v = s * SIN + d * COS;
    const fx = Math.max(0, Math.min(max, ((u + v) / R2 + mid) / stride));
    const fy = Math.max(0, Math.min(max, ((v - u) / R2 + mid) / stride));
    const x0 = Math.min(max - 1, Math.floor(fx));
    const y0 = Math.min(max - 1, Math.floor(fy));
    const ax = fx - x0;
    const ay = fy - y0;
    const j = x0 + side * y0;
    const k =
      (field[j] * (1 - ax) + field[j + 1] * ax) * (1 - ay) +
      (field[j + side] * (1 - ax) + field[j + side + 1] * ax) * ay;
    if (k <= 0) continue;
    const p = pix[i];
    pix[i] = rgb(
      (p & 255) * (1 - k) + 0.5,
      ((p >> 8) & 255) * (1 - k * (1 - 0.4 * cool)) + 0.5,
      ((p >> 16) & 255) * (1 - k * (1 - cool)) + 0.5,
    );
  }
}

function groundShowing(zb: Float32Array, groundZ: Float32Array): string {
  let ground = 0;
  let bare = 0;
  for (let i = 0; i < zb.length; i++) {
    if (groundZ[i] < -1e8) continue;
    ground++;
    if (zb[i] === groundZ[i]) bare++;
  }
  const share = (100 * bare) / zb.length;
  return `${share.toFixed(1)}% of the frame${ground && share < 1 ? ': solid bands' : ''}`;
}

/**
 * The solid ground: one box per column, its top a pipe radius under the
 * column's cell centres so the pipes rest on it. Only the two faces the camera
 * sees (+x, +y) matter, and only down to the lower of those two neighbours'
 * tops; a column on the far edge of the grid runs down to the base.
 */
function* drawGround(
  t: PixelTarget,
  terrain: Terrain,
  visible: Uint8Array,
  paint: Color | GroundBands,
): Work {
  const { grid } = terrain;
  const ground = groundScratch(t);
  const byBand = 'bands' in paint ? paint.bands : null;
  for (let y = 0; y < grid; y++) {
    if ((y & 3) === 3) yield y / grid;
    for (let x = 0; x < grid; x++) {
      if (!visible[x + grid * y]) continue;
      const top = terrain.top[x + grid * y];
      const foot = footOf(terrain, x, y);
      const [wx, wy, wz] = toWorld(terrain, { x, y, z: top, index: -1 });
      const z1 = wz - drawnRadius(terrain.k);
      const z0 = z1 - (top - foot);
      const topBand = byBand ? byBand.at(byBand.topHeight(x + grid * y)) : 0;
      groundBox(t, ground, wx - 0.5, wy - 0.5, z0, wx + 0.5, wy + 0.5, z1, x * 7.31 + y * 3.17, topBand);
    }
  }
  if ('bands' in paint) shadeGroundByBand(t, ground, terrain, paint);
  else shadeGround(t, ground, paint);
}

/** The ground coloured by band: the terrain's bands and each band's ground shade (see `terrainOf`). */
type GroundBands = { bands: Bands; colors: Color[]; wallsByColumn?: boolean };

/**
 * Per buffer pixel, the ground sample that won it: which face (0 none, else
 * an index into FACE_BASE), the two arguments of its grain noise, and its
 * column's top band (read for top faces when the ground is coloured by band).
 * A wall sample's second noise argument is its world height × 9 (see
 * `groundBox`), so a wall pixel's band is read back from that.
 */
type GroundScratch = { face: Uint8Array; na: Float64Array; nb: Float64Array; band: Uint8Array };
/** A face code's base tone, as `box` passes it: top, +y side, +x side. */
const FACE_BASE = [0, 3.4, 2.3, 1.2];
const groundScratches = new WeakMap<PixelTarget, GroundScratch>();
function groundScratch(t: PixelTarget): GroundScratch {
  let g = groundScratches.get(t);
  if (!g) {
    const n = t.width * t.height;
    g = { face: new Uint8Array(n), na: new Float64Array(n), nb: new Float64Array(n), band: new Uint8Array(n) };
    groundScratches.set(t, g);
  }
  g.face.fill(0);
  return g;
}

/**
 * The engine's `box` (pixel-engine), sample for sample: the same world-space
 * samples in the same order, projected the same way and depth-tested the same
 * way. Only the colour is deferred: `box` looks up the grain noise for every
 * sample, though most are overdrawn by a nearer one, so here each pixel keeps
 * the winning sample's noise arguments and `shadeGround` colours it once.
 * The pixels are identical; the ground costs a fraction of the time.
 */
function groundBox(
  t: PixelTarget,
  g: GroundScratch,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  seed: number,
  topBand: number,
) {
  const { width: W, height: H, zb, originX, originY, scale } = t;
  const { face, na, nb, band } = g;
  // project(t, x, y, z), inlined with the same operations in the same order
  const paint = (x: number, y: number, z: number, code: number, a: number, b: number) => {
    const u = (x - y) / R2;
    const v = (x + y) / R2;
    const ix = (originX + u * scale) | 0;
    const iy = (originY + (v * SIN - z * COS) * scale) | 0;
    if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
    const i = iy * W + ix;
    const d = v * COS + z * SIN;
    if (d <= zb[i]) return;
    zb[i] = d;
    face[i] = code;
    na[i] = a;
    nb[i] = b;
    band[i] = topBand;
  };
  const step = 0.45 / scale;
  const longX = x1 - x0 >= y1 - y0;
  for (let a = x0; a <= x1; a += step) {
    for (let b = y0; b <= y1; b += step) {
      if (longX) paint(a, b, z1, 1, a * 0.8 + seed, b * 9);
      else paint(a, b, z1, 1, a * 9, b * 0.8 + seed);
    }
  }
  for (let a = x0; a <= x1; a += step) {
    for (let b = z0; b <= z1; b += step) paint(a, y1, b, 2, a * 0.8 + seed, b * 9);
  }
  for (let a = y0; a <= y1; a += step) {
    for (let b = z0; b <= z1; b += step) paint(x1, a, b, 3, a * 0.8 + seed, b * 9);
  }
}

/** Colours every pixel the ground won, as `box` would have: base tone, grain, Bayer dither. */
function shadeGround(t: PixelTarget, g: GroundScratch, color: Color) {
  const { width: W, pix } = t;
  const ramp = rampOf(color);
  const { face, na, nb } = g;
  for (let i = 0; i < face.length; i++) {
    if (!face[i]) continue;
    const base = FACE_BASE[face[i]];
    const grain = noise(na[i], nb[i]);
    const ix = i % W;
    const iy = (i - ix) / W;
    pix[i] = ramp[clamp(Math.floor(base + (grain - 0.5) * 1.3 + (bayerAt(ix, iy) - 0.5) * 0.5), 0, 4)];
  }
}

/**
 * `shadeGround` with each pixel's own ramp: a top face takes its column's
 * band, a wall pixel the band at its own height. A wall at world height z is
 * at lattice level z + (levels − 1) / 2, the level a riser pipe drawn there
 * has (see `toWorld`), so the wall changes band where its pipes do.
 */
function shadeGroundByBand(t: PixelTarget, g: GroundScratch, terrain: Terrain, paint: GroundBands) {
  const { width: W, pix } = t;
  const ramps = paint.colors.map(rampOf);
  const { at, levelHeight } = paint.bands;
  const byColumn = paint.wallsByColumn === true;
  const mid = (terrain.levels - 1) / 2;
  const { face, na, nb, band } = g;
  for (let i = 0; i < face.length; i++) {
    const f = face[i];
    if (!f) continue;
    const ramp = ramps[f === 1 || byColumn ? band[i] : at(levelHeight(nb[i] / 9 + mid))];
    const grain = noise(na[i], nb[i]);
    const ix = i % W;
    const iy = (i - ix) / W;
    pix[i] = ramp[clamp(Math.floor(FACE_BASE[f] + (grain - 0.5) * 1.3 + (bayerAt(ix, iy) - 0.5) * 0.5), 0, 4)];
  }
}

/** The level a column's box runs down to: its lower +x/+y neighbour's top, or config.terrain.base at the near edges. */
function footOf(terrain: Terrain, x: number, y: number): number {
  const ex = topOf(terrain, x + 1, y);
  const ey = topOf(terrain, x, y + 1);
  // the base is in density-1 levels
  const base = config.terrain.base * terrain.k;
  return Math.min(terrain.top[x + terrain.grid * y], ex < 0 ? base : ex, ey < 0 ? base : ey);
}

/**
 * The view, at a fixed `config.view.cell` zoom. In unit screen coordinates (u across, s
 * down) each column's top is projected; for each candidate frame position
 * across the footprint, the skyline's highest point inside the frame is
 * found, and the frame is placed so that point lands at `peakX, peakY`. Candidates are
 * kept only if the near edges' column tops all fall below the frame's bottom,
 * so no near edge or base slab shows (the left and right edges are covered
 * by keeping the frame inside the footprint); of those, the one whose peak
 * lands nearest `config.view.peakX` wins. `visible` marks the columns whose box
 * reaches within 1.5 cells of the frame.
 */
function* viewFrame(terrain: Terrain, size: number): Work<{ frame: Frame; visible: Uint8Array }> {
  const { grid, k } = terrain;
  // px per density-1 cell: a dense cell is 1/k of it, so the frame shows the same ground
  const scale = config.view.cell / k;
  const pipeR = drawnRadius(k);
  const n = grid * grid;
  const u = new Float32Array(n);
  const s = new Float32Array(n);
  const sFoot = new Float32Array(n);
  const near: number[] = [];
  const peakX = config.terrain.style === 'massif' ? config.terrain.massif.across : config.view.peakX;
  for (let y = 0; y < grid; y++) {
    for (let x = 0; x < grid; x++) {
      const c = x + grid * y;
      const [wx, wy, wz] = toWorld(terrain, { x, y, z: terrain.top[c], index: -1 });
      const v = (wx + wy) / R2;
      u[c] = (wx - wy) / R2;
      s[c] = v * SIN - (wz + pipeR) * COS;
      sFoot[c] = v * SIN - (wz - pipeR - (terrain.top[c] - footOf(terrain, x, y))) * COS;
      if (x === grid - 1 || y === grid - 1) near.push(c);
    }
    if ((y & 31) === 31) yield (0.6 * y) / grid;
  }
  // In dense cells. Margins and the search step that place the frame are
  // density-1 lengths (× k); the 0.4 and 0.5 below are a dense column's own
  // box and stay as they are.
  const span = size / scale;
  const half = span / 2;
  // a footprint narrower than the frame still gets the centred frame, edges showing
  const reach = Math.max(0, (grid - 1) / R2 - half - k);
  type Pick = { cx: number; peak: number; score: number; covered: boolean };
  let best: Pick | undefined;
  const peakIn = skylineSearch(u, s, 0.25 * k);
  for (let cx = -reach; cx <= reach; cx += 0.25 * k) {
    yield 0.6 + (0.4 * (cx + reach)) / (2 * reach || 1);
    const peak = peakIn(cx, half - 0.5 * k);
    if (peak < 0) continue;
    const bottom = s[peak] + (1 - config.view.peakY) * span;
    // a near-edge top's upper corner sits ~0.36 above its centre
    const covered = near.every((c) => Math.abs(u[c] - cx) > half + k || s[c] - 0.4 > bottom);
    const score = Math.abs((u[peak] - cx + half) / span - peakX) + Math.abs(cx / k) * 1e-4;
    const pick = { cx, peak, score, covered };
    if (!best || (pick.covered && !best.covered) || (pick.covered === best.covered && score < best.score)) {
      best = pick;
    }
  }
  if (!best) throw new Error('serac-pipes: no frame fits the footprint');
  if (!best.covered) console.warn('serac-pipes: the near edge shows at the bottom of the frame');
  const top = s[best.peak] - config.view.peakY * span;
  const visible = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const inX = Math.abs(u[c] - best.cx) <= half + 1.5 * k;
    const inY = s[c] - 0.5 <= top + span + 1.5 * k && sFoot[c] + 0.5 >= top - 1.5 * k;
    if (inX && inY) visible[c] = 1;
  }
  return {
    frame: {
      scale,
      originX: size / 2 - best.cx * scale,
      originY: -top * scale,
    },
    visible,
  };
}

/**
 * The skyline's highest point within a window of the frame: given each
 * column's screen u and s, `peakIn(cx, w)` returns the column with the least s
 * among those with |u − cx| ≤ w (the first such column on a tie), or −1: the
 * same answer as scanning every column in order, found from bins of
 * `binWidth` along u. A bin whose first and last u are both inside the window
 * has all its columns inside (|u − cx| only grows away from cx, and rounding
 * keeps that order), so its precomputed best stands for it; a bin wholly
 * outside is skipped; only bins across an edge are scanned column by column.
 */
function skylineSearch(u: Float32Array, s: Float32Array, binWidth: number) {
  const n = u.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (let c = 0; c < n; c++) {
    lo = Math.min(lo, u[c]);
    hi = Math.max(hi, u[c]);
  }
  const bins = Math.max(1, Math.ceil((hi - lo) / binWidth) + 1);
  const binOf = (c: number) => Math.min(bins - 1, Math.floor((u[c] - lo) / binWidth));
  // columns grouped by bin, in column order within a bin
  const start = new Int32Array(bins + 1);
  for (let c = 0; c < n; c++) start[binOf(c) + 1]++;
  for (let b = 0; b < bins; b++) start[b + 1] += start[b];
  const members = new Int32Array(n);
  const fill = start.slice(0, bins);
  for (let c = 0; c < n; c++) members[fill[binOf(c)]++] = c;
  const uMin = new Float64Array(bins).fill(Infinity);
  const uMax = new Float64Array(bins).fill(-Infinity);
  const bestOf = new Int32Array(bins).fill(-1);
  /** Whether column c beats column best: less s, or equal s and earlier. */
  const beats = (c: number, best: number) => best < 0 || s[c] < s[best] || (s[c] === s[best] && c < best);
  for (let b = 0; b < bins; b++) {
    for (let j = start[b]; j < start[b + 1]; j++) {
      const c = members[j];
      uMin[b] = Math.min(uMin[b], u[c]);
      uMax[b] = Math.max(uMax[b], u[c]);
      if (beats(c, bestOf[b])) bestOf[b] = c;
    }
  }
  return (cx: number, w: number): number => {
    let peak = -1;
    const b0 = Math.max(0, Math.floor((cx - w - lo) / binWidth) - 1);
    const b1 = Math.min(bins - 1, Math.floor((cx + w - lo) / binWidth) + 1);
    for (let b = b0; b <= b1; b++) {
      if (bestOf[b] < 0) continue;
      const inLo = Math.abs(uMin[b] - cx) <= w;
      const inHi = Math.abs(uMax[b] - cx) <= w;
      if (inLo && inHi) {
        if (beats(bestOf[b], peak)) peak = bestOf[b];
        continue;
      }
      // wholly to one side
      if (uMax[b] - cx < -w || uMin[b] - cx > w) continue;
      for (let j = start[b]; j < start[b + 1]; j++) {
        const c = members[j];
        if (Math.abs(u[c] - cx) <= w && beats(c, peak)) peak = c;
      }
    }
    return peak;
  };
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Binary max-heap of stroke starts by id, longer reach first, then the higher
 * seeded key; each start's plan, reach and key live in typed arrays by id.
 *
 * Each heap slot also carries its start's priority, reach + key (key in
 * [0, 1)), so a sift reads one array in heap order instead of two by id.
 * Rounding in that sum never reverses an order, it can only make two equal;
 * equal priorities fall back to comparing reach, then key. So the order is
 * exactly (reach, key), and with distinct keys the starts come out as any
 * exact max-heap would give them. A start can also be removed by id (`remove`,
 * when its cell is taken): most slots are near the leaves, so that is cheaper
 * than popping it through the root later.
 */
class StartHeap {
  readonly plan: Uint8Array;
  readonly reach: Int32Array;
  readonly key: Float64Array;
  private items: Int32Array;
  private prio: Float64Array;
  /** Start id → its slot, or −1 when not in the heap. */
  private slot: Int32Array;
  private size = 0;
  constructor(capacity: number) {
    this.plan = new Uint8Array(capacity);
    this.reach = new Int32Array(capacity);
    this.key = new Float64Array(capacity);
    this.items = new Int32Array(capacity);
    this.prio = new Float64Array(capacity);
    this.slot = new Int32Array(capacity).fill(-1);
  }
  /** Whether start a comes out before start b: longer reach, then the higher key. */
  before(a: number, b: number): boolean {
    const { reach, key } = this;
    return reach[a] > reach[b] || (reach[a] === reach[b] && key[a] > key[b]);
  }
  /** `before` for the items in slots i and j. */
  private above(i: number, j: number): boolean {
    const pi = this.prio[i];
    const pj = this.prio[j];
    return pi > pj || (pi === pj && this.before(this.items[i], this.items[j]));
  }
  private swap(i: number, j: number) {
    const { items, prio, slot } = this;
    const s = items[i];
    items[i] = items[j];
    items[j] = s;
    slot[items[i]] = i;
    slot[s] = j;
    const p = prio[i];
    prio[i] = prio[j];
    prio[j] = p;
  }
  private up(i: number): number {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.above(i, p)) break;
      this.swap(i, p);
      i = p;
    }
    return i;
  }
  private down(i: number) {
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < this.size && this.above(l, m)) m = l;
      if (r < this.size && this.above(r, m)) m = r;
      if (m === i) return;
      this.swap(i, m);
      i = m;
    }
  }
  /** Takes start s out of slot i, filling it with the last item. */
  private take(i: number) {
    const { items, prio, slot } = this;
    slot[items[i]] = -1;
    const last = --this.size;
    if (i === last) return;
    items[i] = items[last];
    prio[i] = prio[last];
    slot[items[i]] = i;
    if (this.up(i) === i) this.down(i);
  }
  /** The top start, or −1 when empty. */
  peek(): number {
    return this.size > 0 ? this.items[0] : -1;
  }
  push(s: number) {
    const i = this.size++;
    this.items[i] = s;
    this.prio[i] = this.reach[s] + this.key[s];
    this.slot[s] = i;
    this.up(i);
  }
  /** Removes and returns the top start, or −1 when empty. */
  pop(): number {
    if (this.size === 0) return -1;
    const top = this.items[0];
    this.take(0);
    return top;
  }
  /** Takes start s out of the heap, if it is in it. */
  remove(s: number) {
    const i = this.slot[s];
    if (i >= 0) this.take(i);
  }
}

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SIZE, SIZE],
  // 1:1 so each buffer pixel is exactly pixel × pixel canvas pixels
  pixelRatio: 1,
  animate: false,
};

ssam(sketch as Sketch<'2d'>, settings);
