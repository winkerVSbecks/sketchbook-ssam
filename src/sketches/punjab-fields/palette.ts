/**
 * Field colours: Varun's own palette, used as given, plus one brown mixed from
 * two of them (`DERIVED`). Only the plants' shadows are laid on with alpha.
 *
 * Source: https://okpalette.color.pizza/
 */
import { formatHex, interpolate } from 'culori';
import type { PlotKind, WayKind } from './layout';

const OK = {
  asphalt: '#170C03',
  woodgrain: '#946231',
  creamedCaramel: '#B69993',
  caramelEssence: '#DFB269',
  vinaigrette: '#EFDCB1',
  magnoliaPetal: '#F6EEE4',
  yellowChalk: '#EEF9A9',
  honeysuckle: '#E4E561',
  juicyLime: '#B7D570',
  rosemarried: '#819B48',
  lusciousLemongrass: '#51772A',
  overgrownTemple: '#346721',
  jungleJam: '#255619',
  realmOfTheUnderworld: '#1F4816',
  lindwormGreen: '#0E2408',
  bimiGreen: '#4F6220',
  tempestInATeapot: '#313B3D',
  blackStallion: '#031114',
} as const;

/**
 * Varun's marigold additions (2026-12-18), from OKPalette, unnamed there: only
 * the marigold field in Fields uses them.
 */
const MARIGOLD = {
  /** Main yellow: the lines and most blossoms. */
  marigold: '#ECE65A',
  /** Deeper gold: shade among the blossoms and a second line tone. */
  marigoldGold: '#AF8C2E',
  /** Dark olive: the solid beneath the lines. */
  marigoldEarth: '#504813',
} as const;

/**
 * Varun's named colours (2026-12-18): the second marigold colouring, B, uses
 * Quince, Walking on Sunshine, Matcha Mecha and Ficus. The pale blues are sky
 * colours; Fields is seen from above and has no sky, so they go unused.
 */
const NAMED = {
  darkSerpent: '#1D371E',
  ficus: '#345536',
  jurassicPark: '#3C6840',
  illuminatiGreen: '#578E6F',
  matchaMecha: '#99AD70',
  quince: '#DAD061',
  walkingOnSunshine: '#EFF59A',
  // Sky: unused.
  diamondWhite: '#E7F7FD',
  freezeUp: '#DAE7F1',
  snowySummit: '#CBDCEB',
  winterScene: '#BDCFDE',
  stormyOceans: '#708596',
} as const;

/** Derived: not one of Varun's 18, but mixed from them. */
const DERIVED = {
  /** Road earth, 35% of the way from Asphalt to Woodgrain in OKLab: #3f2710. */
  roadEarth: formatHex(interpolate([OK.asphalt, OK.woodgrain], 'oklab')(0.35)),
};

export interface PlotColors {
  /** Solid beneath the lines: a deeper shade, so no dirt shows between them. */
  underlay: string;
  /** The plot's lines mix these. */
  lines: string[];
  /**
   * Square blossoms dotted along the lines, each one of these picked evenly, so
   * a colour given twice is twice as common. Only the marigold field has them.
   */
  blossoms?: string[];
}

export interface FieldPalette {
  /** Shadowed dirt: shows only in the bunds and along the ways. */
  ground: string;
  /** Each plot takes one entry of its kind. */
  plots: Record<PlotKind, PlotColors[]>;
}

export const fieldPalette: FieldPalette = {
  ground: OK.asphalt,
  plots: {
    green: [
      { underlay: OK.lindwormGreen, lines: [OK.overgrownTemple, OK.jungleJam] },
      { underlay: OK.realmOfTheUnderworld, lines: [OK.lusciousLemongrass, OK.overgrownTemple] },
      { underlay: OK.jungleJam, lines: [OK.rosemarried, OK.lusciousLemongrass] },
      { underlay: OK.lindwormGreen, lines: [OK.bimiGreen, OK.lusciousLemongrass] },
      { underlay: OK.bimiGreen, lines: [OK.rosemarried] },
    ],
    crop: [
      { underlay: OK.rosemarried, lines: [OK.honeysuckle, OK.juicyLime] },
      { underlay: OK.caramelEssence, lines: [OK.yellowChalk, OK.honeysuckle] },
      { underlay: OK.rosemarried, lines: [OK.yellowChalk, OK.honeysuckle] },
    ],
    earth: [
      { underlay: OK.woodgrain, lines: [OK.caramelEssence, OK.creamedCaramel] },
      { underlay: OK.creamedCaramel, lines: [OK.magnoliaPetal, OK.vinaigrette] },
      { underlay: OK.woodgrain, lines: [OK.vinaigrette, OK.caramelEssence] },
    ],
  },
};

/** Varun's two marigold colourings, for him to compare. */
export type MarigoldColouring = 'A' | 'B';

/** A marigold field, thick with blossoms, in either colouring. */
export const marigoldPlots: Record<MarigoldColouring, PlotColors> = {
  // Main yellow lines and blossoms, gold shade, on dark olive.
  A: {
    underlay: MARIGOLD.marigoldEarth,
    lines: [MARIGOLD.marigold, MARIGOLD.marigoldGold],
    blossoms: [MARIGOLD.marigold, MARIGOLD.marigold, MARIGOLD.marigoldGold],
  },
  // Quince lines and blossoms, Walking on Sunshine highlights, Matcha Mecha shade, on Ficus.
  B: {
    underlay: NAMED.ficus,
    lines: [NAMED.quince, NAMED.matchaMecha],
    blossoms: [NAMED.quince, NAMED.quince, NAMED.walkingOnSunshine, NAMED.matchaMecha],
  },
};

/** The default marigold field. */
export const marigoldPlot = marigoldPlots.A;

/**
 * Fields' own plots: `fieldPalette` with its pale yellow on Caramel Essence crop
 * swapped for a marigold field. It keeps its place in the list, so the same
 * plots get it and its share is unchanged, whichever the colouring. Weave and
 * Irrigation read `fieldPalette` itself and stay as they were.
 */
export const marigoldFieldPalette = (colouring: MarigoldColouring = 'A'): FieldPalette => ({
  ...fieldPalette,
  plots: {
    ...fieldPalette.plots,
    crop: fieldPalette.plots.crop.map((colors, i) => (i === 1 ? marigoldPlots[colouring] : colors)),
  },
});

export interface OverlayPalette {
  /** The strip of each kind of way: roads a step lighter than the ground, laneways the same. */
  ways: Record<WayKind, string>;
  /** The squiggle in the roads mixes these. */
  roadLines: string[];
  /** The two tree tones. */
  canopy: string;
  straw: string;
  bush: string;
  /** Laid over the fields at `shadowAlpha`, so the lines beneath still show. */
  shadow: string;
  shadowAlpha: number;
  /** Block plants: three tones of each colour, for cube tops, lit west and shaded south sides. */
  blocks: BlockTones;
}

export interface Tones {
  top: string;
  lit: string;
  shade: string;
}

export interface BlockTones {
  canopy: Tones;
  straw: Tones;
  bush: Tones;
  trunk: Tones;
}

export const overlayPalette: OverlayPalette = {
  ways: { road: DERIVED.roadEarth, laneway: OK.asphalt },
  roadLines: [OK.woodgrain],
  canopy: OK.realmOfTheUnderworld,
  straw: OK.magnoliaPetal,
  bush: OK.lusciousLemongrass,
  shadow: OK.blackStallion,
  shadowAlpha: 0.7,
  blocks: {
    canopy: { top: OK.overgrownTemple, lit: OK.jungleJam, shade: OK.lindwormGreen },
    straw: { top: OK.magnoliaPetal, lit: OK.vinaigrette, shade: OK.caramelEssence },
    bush: { top: OK.rosemarried, lit: OK.lusciousLemongrass, shade: OK.overgrownTemple },
    trunk: { top: OK.caramelEssence, lit: OK.woodgrain, shade: DERIVED.roadEarth },
  },
};
