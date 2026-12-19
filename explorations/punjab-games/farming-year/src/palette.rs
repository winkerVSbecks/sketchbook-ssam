//! Colours copied from `src/sketches/punjab-fields/palette.ts` (Varun's palettes), not
//! imported. The mixed ones (`DERIVED` there, and the irrigation plan's water) were
//! computed once with culori's OKLab interpolation, exactly as the sketch mixes them,
//! and pasted here as hex.

// --- OKPalette field colours ---
pub const ASPHALT: &str = "#170C03";
pub const WOODGRAIN: &str = "#946231";
pub const CREAMED_CARAMEL: &str = "#B69993";
pub const CARAMEL_ESSENCE: &str = "#DFB269";
pub const VINAIGRETTE: &str = "#EFDCB1";
pub const MAGNOLIA_PETAL: &str = "#F6EEE4";
pub const YELLOW_CHALK: &str = "#EEF9A9";
pub const HONEYSUCKLE: &str = "#E4E561";
pub const JUICY_LIME: &str = "#B7D570";
pub const ROSEMARRIED: &str = "#819B48";
pub const LEMONGRASS: &str = "#51772A";
pub const OVERGROWN_TEMPLE: &str = "#346721";
pub const JUNGLE_JAM: &str = "#255619";
pub const REALM_UNDERWORLD: &str = "#1F4816";
pub const LINDWORM_GREEN: &str = "#0E2408";
pub const BIMI_GREEN: &str = "#4F6220";
pub const BLACK_STALLION: &str = "#031114";

// --- canola ---
pub const CANOLA: &str = "#ECE65A";
pub const CANOLA_GOLD: &str = "#AF8C2E";
pub const CANOLA_EARTH: &str = "#504813";

// --- greens for speckled and patchy plots ---
pub const TREETOP_CATHEDRAL: &str = "#2A4411";
pub const MYSTERIOUS_MIXTURE: &str = "#2C521D";
pub const BOTANICAL: &str = "#44671E";
pub const MUDDY_GREEN: &str = "#5F7727";
pub const PESTO_DI_RUCOLA: &str = "#6F8934";
pub const CHORUS_OF_FROGS: &str = "#8B9B40";
pub const ALLIGATOR_ALLEY: &str = "#C4D479";

// --- farmstead ---
pub const HORSERADISH: &str = "#E5DDC2";
pub const HONEYMOON: &str = "#D5B675";
pub const EXHUMED_GOLD: &str = "#AE8757";
pub const MARS: &str = "#B26444";
pub const OLIVARY: &str = "#695936";
pub const GRAPHITE: &str = "#3F3A27";
pub const NOIR_MYSTIQUE: &str = "#201A06";

// --- tractor ---
pub const BODY: &str = "#E13444";
pub const BODY_SHADE: &str = "#6A1C24";
pub const BODY_LIT: &str = "#E06267";
pub const CANOPY: &str = "#F7F1ED";
pub const WHEELS: &str = "#222422";

// --- derived (OKLab mixes, see the module comment) ---
pub const ROAD_EARTH: &str = "#3f2710";
pub const STRAW: &str = "#b9894c";
pub const HAY: &str = "#e7c78e";
pub const BRICK_SHADE: &str = "#774f36";
pub const CANOPY_LIT: &str = "#e3ddd7";
pub const CANOPY_SHADE: &str = "#bbb6ac";
pub const WHEELS_LIT: &str = "#3d3e3c";
pub const WHEELS_SHADE: &str = "#1d1811";
/// Morning mist: Tempest in a Teapot at OKLCH lightness 0.85.
pub const MIST: &str = "#c4d0d3";
pub const MIST_ALPHA: f32 = 0.85;
/// Canal water, as `irrigation-plan.ts` mixes it.
pub const WATER: &str = "#324f44";
pub const WATER_EDGE: &str = "#223638";
/// Glints on standing water: the water a fifth of the way to the mist.
pub const WATER_LINE: &str = "#506a61";

pub const SHADOW: &str = BLACK_STALLION;
pub const BLOCK_SHADOW_ALPHA: f32 = 0.4;

#[derive(Clone, Copy)]
pub struct Tones {
    pub top: &'static str,
    pub lit: &'static str,
    pub shade: &'static str,
}

pub const TREE: Tones = Tones { top: OVERGROWN_TEMPLE, lit: JUNGLE_JAM, shade: LINDWORM_GREEN };
pub const STRAW_TREE: Tones = Tones { top: CARAMEL_ESSENCE, lit: STRAW, shade: WOODGRAIN };
pub const BUSH: Tones = Tones { top: ROSEMARRIED, lit: LEMONGRASS, shade: OVERGROWN_TEMPLE };
pub const TRUNK: Tones = Tones { top: CARAMEL_ESSENCE, lit: WOODGRAIN, shade: ROAD_EARTH };
pub const HAY_MOUND: Tones = Tones { top: HAY, lit: CARAMEL_ESSENCE, shade: CREAMED_CARAMEL };
pub const PLASTER: Tones = Tones { top: HORSERADISH, lit: HONEYMOON, shade: EXHUMED_GOLD };
pub const BRICK: Tones = Tones { top: HORSERADISH, lit: MARS, shade: BRICK_SHADE };
pub const WALL: Tones = Tones { top: MARS, lit: BRICK_SHADE, shade: BRICK_SHADE };
pub const T_BODY: Tones = Tones { top: BODY, lit: BODY_LIT, shade: BODY_SHADE };
pub const T_CANOPY: Tones = Tones { top: CANOPY, lit: CANOPY_LIT, shade: CANOPY_SHADE };
pub const T_TYRES: Tones = Tones { top: WHEELS, lit: WHEELS_LIT, shade: WHEELS_SHADE };

/// How a stretch of a plot looks: the solid beneath, the line over it, and an
/// optional square blossom on the line.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Look {
    pub underlay: &'static str,
    pub line: &'static str,
    pub dot: Option<&'static str>,
}

const fn look(underlay: &'static str, line: &'static str) -> Look {
    Look { underlay, line, dot: None }
}

// Ploughed earth (fieldPalette earth[0] and [2]) and the fresh furrow after the drill.
pub const EARTH: [Look; 2] = [look(WOODGRAIN, CARAMEL_ESSENCE), look(WOODGRAIN, CREAMED_CARAMEL)];
pub const FALLOW: [Look; 2] = [look(CREAMED_CARAMEL, MAGNOLIA_PETAL), look(CREAMED_CARAMEL, VINAIGRETTE)];
pub const FURROW: Look = look(ROAD_EARTH, WOODGRAIN);
pub const SPROUT: Look = look(ROAD_EARTH, BIMI_GREEN);
pub const YOUNG: [Look; 2] = [look(LINDWORM_GREEN, OVERGROWN_TEMPLE), look(LINDWORM_GREEN, JUNGLE_JAM)];
/// Wheat in leaf: fieldPalette green[2].
pub const WHEAT: [Look; 2] = [look(JUNGLE_JAM, ROSEMARRIED), look(JUNGLE_JAM, LEMONGRASS)];
/// Ripe wheat: fieldPalette crop[1].
pub const RIPE: [Look; 2] = [look(CARAMEL_ESSENCE, YELLOW_CHALK), look(CARAMEL_ESSENCE, HONEYSUCKLE)];
/// Mustard in flower: the canola plot.
pub const MUSTARD: [Look; 2] = [
    Look { underlay: CANOLA_EARTH, line: CANOLA, dot: Some(CANOLA) },
    Look { underlay: CANOLA_EARTH, line: CANOLA_GOLD, dot: Some(CANOLA_GOLD) },
];
/// What a harvest leaves: `stubble` in palette.ts, on Woodgrain.
pub const STUBBLE: [Look; 2] = [look(WOODGRAIN, CARAMEL_ESSENCE), look(WOODGRAIN, STRAW)];
pub const FLOOD: Look = look(WATER, WATER_LINE);
pub const PADDY_YOUNG: Look = look(WATER, PESTO_DI_RUCOLA);
/// Paddy at full green: the edge strip's Juicy Lime on Rosemarried.
pub const PADDY: [Look; 2] = [look(ROSEMARRIED, JUICY_LIME), Look { underlay: ROSEMARRIED, line: JUICY_LIME, dot: Some(HONEYSUCKLE) }];
/// Plots that stay green all year: the plain greens, speckled and patchy.
pub const PERENNIAL: [Look; 6] = [
    look(LINDWORM_GREEN, OVERGROWN_TEMPLE),
    look(REALM_UNDERWORLD, LEMONGRASS),
    look(LINDWORM_GREEN, BIMI_GREEN),
    look(BIMI_GREEN, ROSEMARRIED),
    Look { underlay: TREETOP_CATHEDRAL, line: BOTANICAL, dot: Some(CHORUS_OF_FROGS) },
    look(MYSTERIOUS_MIXTURE, BOTANICAL),
];
pub const PERENNIAL_ALT: [Look; 6] = [
    look(LINDWORM_GREEN, JUNGLE_JAM),
    look(REALM_UNDERWORLD, OVERGROWN_TEMPLE),
    look(LINDWORM_GREEN, LEMONGRASS),
    look(BIMI_GREEN, ROSEMARRIED),
    Look { underlay: TREETOP_CATHEDRAL, line: MUDDY_GREEN, dot: Some(ALLIGATOR_ALLEY) },
    look(MYSTERIOUS_MIXTURE, PESTO_DI_RUCOLA),
];
/// A farmstead yard: `yardPlot`.
pub const YARD: Look = look(OLIVARY, GRAPHITE);
pub const UI: &str = "#ffffff";
pub const UI_SHADOW: &str = BLACK_STALLION;
pub const _UNUSED: [&str; 2] = [NOIR_MYSTIQUE, HONEYMOON];
