/**
 * Field colours: Varun's own palette, used as given, plus two browns mixed from
 * pairs of them (`DERIVED`). Only the plants' shadows are laid on with alpha.
 *
 * Source: https://okpalette.color.pizza/
 */
import { formatHex, interpolate, oklch } from 'culori';
import type { EdgeColors } from './fills';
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
 * Varun's canola additions (2026-12-18), from OKPalette, unnamed there: only
 * the canola field in Fields uses them.
 */
const CANOLA = {
  /** Main yellow: the lines and most blossoms. */
  canola: '#ECE65A',
  /** Deeper gold: shade among the blossoms and a second line tone. */
  canolaGold: '#AF8C2E',
  /** Dark olive: the solid beneath the lines. */
  canolaEarth: '#504813',
} as const;

// --- Varun's greens for speckled and patchy fields (2026-12-18) ---
/**
 * Ten named greens: the speckled and patchy plots in Fields use these and no
 * others, underlay, lines and marks alike.
 */
const GREENS = {
  pitchBlackForests: '#163527',
  treetopCathedral: '#2A4411',
  mysteriousMixture: '#2C521D',
  godzilla: '#405316',
  botanical: '#44671E',
  muddyGreen: '#5F7727',
  pestoDiRucola: '#6F8934',
  chorusOfFrogs: '#8B9B40',
  alligatorAlley: '#C4D479',
  creamyAvocado: '#E4F69F',
} as const;
// --- end of Varun's greens ---

// --- Varun's farmstead colours (2026-12-18) ---
/**
 * Seven named colours for the farmsteads (`pind.ts`): their yards, buildings
 * and compound walls use these and no others, with one mix of two of them
 * (`DERIVED.brickShade`). The ring trees keep the plants' greens.
 */
const PIND = {
  horseradish: '#E5DDC2',
  honeymoon: '#D5B675',
  exhumedGold: '#AE8757',
  mars: '#B26444',
  olivary: '#695936',
  graphite: '#3F3A27',
  noirMystique: '#201A06',
} as const;
// --- end of Varun's farmstead colours ---

// --- Varun's tractor colours (2026-12-18) ---
/**
 * The tractor's own colours (`tractor-draw.ts`): a red body, a white canopy
 * and dark wheels. The two other reds are Varun's too, for where the body
 * needs a second or third: a darker one for its shaded side, a lighter one
 * for its lit side. The canopy's and the wheels' other tones are mixed
 * (`DERIVED`).
 */
const TRACTOR = {
  body: '#E13444',
  bodyShade: '#6A1C24',
  bodyLit: '#E06267',
  canopy: '#F7F1ED',
  wheels: '#222422',
} as const;
// --- end of Varun's tractor colours ---

/** Derived: not one of Varun's colours, but mixed from them. */
const DERIVED = {
  /** Road earth, 35% of the way from Asphalt to Woodgrain in OKLab: #3f2710. */
  roadEarth: formatHex(interpolate([OK.asphalt, OK.woodgrain], 'oklab')(0.35)),
  /** Dry straw, halfway from Caramel Essence to Woodgrain in OKLab: the pale trees' lit side. */
  straw: formatHex(interpolate([OK.caramelEssence, OK.woodgrain], 'oklab')(0.5)),
  /**
   * Hay, halfway from Vinaigrette to Caramel Essence in OKLab: the mounds' tops.
   * Vinaigrette itself read as white in the export.
   */
  hay: formatHex(interpolate([OK.vinaigrette, OK.caramelEssence], 'oklab')(0.5)),
  /** Shaded brick, halfway from Mars to Graphite in OKLab: brick walls' shade, the compound wall's side. */
  brickShade: formatHex(interpolate([PIND.mars, PIND.graphite], 'oklab')(0.5)),
  /** The canopy's lit side, a tenth of the way from its white to Graphite in OKLab. */
  canopyLit: formatHex(interpolate([TRACTOR.canopy, PIND.graphite], 'oklab')(0.1)),
  /** The canopy's shaded side, 30% of the way from its white to Graphite in OKLab. */
  canopyShade: formatHex(interpolate([TRACTOR.canopy, PIND.graphite], 'oklab')(0.3)),
  /** The wheels' lit side, 15% of the way from their black to the canopy white in OKLab. */
  wheelsLit: formatHex(interpolate([TRACTOR.wheels, TRACTOR.canopy], 'oklab')(0.15)),
  /** The wheels' shaded side, halfway from their black to Asphalt in OKLab. */
  wheelsShade: formatHex(interpolate([TRACTOR.wheels, OK.asphalt], 'oklab')(0.5)),
  /**
   * Morning mist, Tempest in a Teapot lifted to OKLCH lightness 0.85 with its
   * own hue and chroma: the photo's pale blue-grey fog, cool beside the greens
   * and well short of white.
   */
  mist: formatHex({ ...oklch(OK.tempestInATeapot)!, l: 0.85 }),
};

export interface PlotColors {
  /** Solid beneath the lines: a deeper shade, so no dirt shows between them. */
  underlay: string;
  /** The plot's lines mix these. */
  lines: string[];
  /**
   * Square blossoms dotted along the lines, each one of these picked evenly, so
   * a colour given twice is twice as common. The canola field has them, and
   * the speckled field as flecks.
   */
  blossoms?: string[];
  /**
   * Makes the blossoms flecks: smaller, thick in some places and thin in
   * others; where they are thin a few are in this shadow colour instead.
   */
  speckle?: { shade: string };
  /**
   * One or two rectangles of the plot, on the lattice, where its lines are one
   * of these instead, picked evenly. Only the patchy field has them.
   */
  tints?: string[];
}

export interface FieldPalette {
  /** Shadowed dirt: shows only in the bunds and along the ways. */
  ground: string;
  /** Each plot takes one entry of its kind. */
  plots: Record<PlotKind, PlotColors[]>;
  /** If given, some green plots take this instead: green mottled with uneven flecks. */
  speckled?: PlotColors;
  /** If given, some of the other green plots take this: plain, with a lighter patch or two. */
  patchy?: PlotColors;
  /**
   * If given, the crop colours go unused: some crop plots are this instead and
   * the rest take the green colours, so it is the only bright yellow.
   */
  canola?: PlotColors;
  /** If given, some plain green plots have a light strip along one long edge, in these. */
  edge?: EdgeColors;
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

/** A canola field, thick with blossoms: main yellow lines and blossoms, gold shade, on dark olive. */
export const canolaPlot: PlotColors = {
  underlay: CANOLA.canolaEarth,
  lines: [CANOLA.canola, CANOLA.canolaGold],
  blossoms: [CANOLA.canola, CANOLA.canola, CANOLA.canolaGold],
};

/**
 * Fields' own plots: `fieldPalette` with a canola field among the crop plots and
 * green colours on the rest, so none of the light crop colourings (Yellow Chalk,
 * Honeysuckle, Juicy Lime lines) shows. Weave and Irrigation read `fieldPalette`
 * itself, crop colours and all, and stay as they were.
 */
export const canolaFieldPalette = (): FieldPalette => ({ ...fieldPalette, canola: canolaPlot });

/**
 * A speckled field: green lines on a deep green, mottled with flecks of lighter
 * green and yellow, the brightest the rarest, and dark ones where they thin out.
 */
export const speckledPlot: PlotColors = {
  underlay: GREENS.treetopCathedral,
  lines: [GREENS.botanical, GREENS.muddyGreen],
  blossoms: [
    GREENS.chorusOfFrogs,
    GREENS.chorusOfFrogs,
    GREENS.chorusOfFrogs,
    GREENS.alligatorAlley,
    GREENS.alligatorAlley,
    GREENS.creamyAvocado,
  ],
  speckle: { shade: GREENS.pitchBlackForests },
};

/**
 * A patchy field: plain Botanical lines on Mysterious Mixture, but for a
 * rectangle or two where they are lighter, Pesto di Rucola or Chorus of Frogs,
 * or now and then darker, Godzilla.
 */
export const patchyPlot: PlotColors = {
  underlay: GREENS.mysteriousMixture,
  lines: [GREENS.botanical],
  tints: [
    GREENS.pestoDiRucola,
    GREENS.pestoDiRucola,
    GREENS.chorusOfFrogs,
    GREENS.chorusOfFrogs,
    GREENS.godzilla,
  ],
};

/**
 * An edge strip: Juicy Lime lines on Rosemarried, with flecks of Honeysuckle
 * and, rarely, Yellow Chalk. In Fields the light colours show only here.
 */
export const edgeStrip: EdgeColors = {
  underlay: OK.rosemarried,
  line: OK.juicyLime,
  flecks: [
    OK.honeysuckle,
    OK.honeysuckle,
    OK.honeysuckle,
    OK.honeysuckle,
    OK.honeysuckle,
    OK.honeysuckle,
    OK.yellowChalk,
  ],
};

/**
 * Fields' own palette: the canola field (`canolaFieldPalette`) plus the
 * speckled and patchy green plots and the edge strips on some plain green ones.
 * Weave and Irrigation read `fieldPalette` itself.
 */
export const fieldsPalette = (): FieldPalette => ({
  ...canolaFieldPalette(),
  speckled: speckledPlot,
  patchy: patchyPlot,
  edge: edgeStrip,
});

/**
 * A tractor (`tractor-draw.ts`), each part in three tones as the blocks have
 * them, Varun's tractor colours on top: a red body, a white canopy and dark
 * tyres.
 */
export interface TractorTones {
  body: Tones;
  canopy: Tones;
  tyres: Tones;
}

/** What a harvest leaves on the lines a tractor has driven: stubble, picked line by line. */
export const stubble: string[] = [OK.caramelEssence, DERIVED.straw];

export const tractorTones: TractorTones = {
  body: { top: TRACTOR.body, lit: TRACTOR.bodyLit, shade: TRACTOR.bodyShade },
  canopy: { top: TRACTOR.canopy, lit: DERIVED.canopyLit, shade: DERIVED.canopyShade },
  tyres: { top: TRACTOR.wheels, lit: DERIVED.wheelsLit, shade: DERIVED.wheelsShade },
};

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
  /**
   * Block plants' shadows (Fields) are lighter than the dots' (Weave), so the
   * field lines read clearly through their long shadows.
   */
  blockShadowAlpha: number;
  /** Block plants: three tones of each colour, for cube tops, lit west and shaded south sides. */
  blocks: BlockTones;
  /** Farmsteads' buildings and compound walls (`pind-draw.ts`). */
  pind: PindTones;
}

/** A building's colours: its flat roof, the parapet rim round it, and its lit and shaded walls. */
export interface BuildingTones {
  roof: string;
  rim: string;
  lit: string;
  shade: string;
}

export interface PindTones {
  /** Plastered walls. */
  plaster: BuildingTones;
  /** Exposed brick walls: about half the buildings. */
  brick: BuildingTones;
  /** The compound wall's top and sides. */
  wall: { top: string; side: string };
  /** Doors and windows. */
  openings: string;
  /** The floor of a courtyard: the yard's own earth. */
  courtyard: string;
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
  /** Hay mounds: paler than the straw trees, still clearly not white. */
  hay: Tones;
}

export const overlayPalette: OverlayPalette = {
  ways: { road: DERIVED.roadEarth, laneway: OK.asphalt },
  roadLines: [OK.woodgrain],
  canopy: OK.realmOfTheUnderworld,
  straw: OK.magnoliaPetal,
  bush: OK.lusciousLemongrass,
  shadow: OK.blackStallion,
  shadowAlpha: 0.7,
  blockShadowAlpha: 0.4,
  blocks: {
    canopy: { top: OK.overgrownTemple, lit: OK.jungleJam, shade: OK.lindwormGreen },
    straw: { top: OK.caramelEssence, lit: DERIVED.straw, shade: OK.woodgrain },
    bush: { top: OK.rosemarried, lit: OK.lusciousLemongrass, shade: OK.overgrownTemple },
    trunk: { top: OK.caramelEssence, lit: OK.woodgrain, shade: DERIVED.roadEarth },
    hay: { top: DERIVED.hay, lit: OK.caramelEssence, shade: OK.creamedCaramel },
  },
  pind: {
    plaster: {
      roof: PIND.horseradish,
      rim: PIND.exhumedGold,
      lit: PIND.honeymoon,
      shade: PIND.exhumedGold,
    },
    brick: { roof: PIND.horseradish, rim: PIND.mars, lit: PIND.mars, shade: DERIVED.brickShade },
    wall: { top: PIND.mars, side: DERIVED.brickShade },
    openings: PIND.noirMystique,
    courtyard: PIND.olivary,
  },
};

/**
 * A farmstead's yard (`pind.ts`): bare packed earth, flat Olivary with a sparse
 * scuff of Graphite lines.
 */
export const yardPlot: PlotColors = { underlay: PIND.olivary, lines: [PIND.graphite] };

/** The mist's squares (`mist.ts`): one colour, laid at one opacity over the land under them. */
export const mistTone = { color: DERIVED.mist, alpha: 0.85 };
