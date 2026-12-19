//! Pind da naksha (find the village): a 30 s trailer for a game idea built on
//! Punjab Fields. A mock-up drawn from scratch in the sketch's visual language,
//! not a recording of it.
//!
//! The land is generated once (`World::build`) into static SVG path strings, tiled
//! so a frame only emits the tiles in view:
//! - plots on a lattice tilted by `TILT`: a deep solid underlay with thin parallel
//!   field lines over it, dark bunds between them, roads in road earth with a
//!   woodgrain squiggle;
//! - trees, bushes and the farmstead's buildings and wall as stacks of cubes in
//!   the sketch's fixed oblique projection (each level up moves a top `RISE`
//!   right and up; west sides lit, south sides shaded; hard shadows cast long to
//!   the south and a little east);
//! - mist as screen-aligned pale squares whose density is noise on the land,
//!   thinned through an 8 x 8 Bayer dither, one opacity for the whole layer.
//!
//! The map is drawn from the same data as the land it leads to (plots, the road
//! bend, the canola fields, the walled yard and its ring of trees), so when its
//! transform is eased onto the land's in the last beat it lines up exactly.
//!
//! Colours are copied from `src/sketches/punjab-fields/palette.ts` (the sketch is
//! not imported); the title cells are its `TITLE_ROWS` bitmap from `title.ts`.
use fframes::{AudioMap, Color, Duration, FFramesContext, Frame, Scene, Scenes, Svgr, Video, include_media_dir};
use std::collections::BTreeMap;
use std::f32::consts::PI;
use std::sync::OnceLock;

include_media_dir!(pub struct PindDaNakshaMedia, "media");

pub const WIDTH: usize = 1080;
pub const HEIGHT: usize = 1080;
const FPS: f32 = 30.0;
const CX: f32 = WIDTH as f32 / 2.0;
const CY: f32 = HEIGHT as f32 / 2.0;

const MONO: &str = "DM Mono";

// --- palette.ts, copied ---
mod pal {
    pub const ASPHALT: &str = "#170C03";
    pub const WOODGRAIN: &str = "#946231";
    pub const CREAMED_CARAMEL: &str = "#B69993";
    pub const CARAMEL_ESSENCE: &str = "#DFB269";
    pub const VINAIGRETTE: &str = "#EFDCB1";
    pub const MAGNOLIA_PETAL: &str = "#F6EEE4";
    pub const HONEYSUCKLE: &str = "#E4E561";
    pub const JUICY_LIME: &str = "#B7D570";
    pub const YELLOW_CHALK: &str = "#EEF9A9";
    pub const ROSEMARRIED: &str = "#819B48";
    pub const LUSCIOUS_LEMONGRASS: &str = "#51772A";
    pub const OVERGROWN_TEMPLE: &str = "#346721";
    pub const JUNGLE_JAM: &str = "#255619";
    pub const REALM_OF_THE_UNDERWORLD: &str = "#1F4816";
    pub const LINDWORM_GREEN: &str = "#0E2408";
    pub const BIMI_GREEN: &str = "#4F6220";
    pub const BLACK_STALLION: &str = "#031114";
    // canola
    pub const CANOLA: &str = "#ECE65A";
    pub const CANOLA_GOLD: &str = "#AF8C2E";
    pub const CANOLA_EARTH: &str = "#504813";
    // greens
    pub const PITCH_BLACK_FORESTS: &str = "#163527";
    pub const TREETOP_CATHEDRAL: &str = "#2A4411";
    pub const MYSTERIOUS_MIXTURE: &str = "#2C521D";
    pub const GODZILLA: &str = "#405316";
    pub const BOTANICAL: &str = "#44671E";
    pub const MUDDY_GREEN: &str = "#5F7727";
    pub const PESTO_DI_RUCOLA: &str = "#6F8934";
    pub const CHORUS_OF_FROGS: &str = "#8B9B40";
    pub const ALLIGATOR_ALLEY: &str = "#C4D479";
    pub const CREAMY_AVOCADO: &str = "#E4F69F";
    // farmstead
    pub const HORSERADISH: &str = "#E5DDC2";
    pub const HONEYMOON: &str = "#D5B675";
    pub const EXHUMED_GOLD: &str = "#AE8757";
    pub const MARS: &str = "#B26444";
    pub const OLIVARY: &str = "#695936";
    pub const GRAPHITE: &str = "#3F3A27";
    // derived (OKLab mixes from palette.ts, computed with culori)
    pub const ROAD_EARTH: &str = "#3f2710";
    pub const STRAW: &str = "#b9894c";
    pub const HAY: &str = "#e7c78e";
    pub const BRICK_SHADE: &str = "#774f36";
    pub const MIST: &str = "#c4d0d3";
}
use pal::*;

/// The lattice's tilt on the screen, in degrees.
const TILT_DEG: f32 = -14.0;
/// Side of a cube's top face, in land units, and how far each level moves a top.
const EDGE: f32 = 4.0;
const RISE: f32 = EDGE / 2.0;
const SHADOW_ANGLE: f32 = 75.0 * PI / 180.0;
const SHADOW_SLOPE: f32 = 1.5;
const SHADOW_ALPHA: f32 = 0.4;
const ROAD_W: f32 = 18.0;
const BUND: f32 = 2.2;
const LINE_STEP: f32 = 6.0;
const LINE_W: f32 = 2.6;
const TILE: f32 = 700.0;
const WORLD: f32 = 3400.0;
/// The bend's radius.
const BEND_R: f32 = 140.0;

// ---------------------------------------------------------------- utilities

struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E3779B97F4A7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn f(&mut self) -> f32 {
        (self.next() >> 40) as f32 / (1u64 << 24) as f32
    }
    fn range(&mut self, a: f32, b: f32) -> f32 {
        a + (b - a) * self.f()
    }
    fn pick<T: Copy>(&mut self, xs: &[T]) -> T {
        xs[(self.next() % xs.len() as u64) as usize]
    }
}

type P = (f32, f32);

fn rot(p: P) -> P {
    let a = TILT_DEG.to_radians();
    let (s, c) = a.sin_cos();
    (p.0 * c - p.1 * s, p.0 * s + p.1 * c)
}

fn smooth(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn ease_in_out(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 }
}
fn ease_out(t: f32) -> f32 {
    1.0 - (1.0 - t.clamp(0.0, 1.0)).powi(3)
}
/// 0 before `a`, 1 after `b`, eased between.
fn ramp(t: f32, a: f32, b: f32) -> f32 {
    smooth((t - a) / (b - a))
}
fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

fn rect_d(d: &mut String, x: f32, y: f32, w: f32, h: f32) {
    use std::fmt::Write;
    let _ = write!(d, "M{:.1} {:.1}h{:.1}v{:.1}h{:.1}z", x, y, w, h, -w);
}
fn poly_d(d: &mut String, pts: &[P]) {
    use std::fmt::Write;
    for (i, p) in pts.iter().enumerate() {
        let _ = write!(d, "{}{:.1} {:.1}", if i == 0 { "M" } else { "L" }, p.0, p.1);
    }
    d.push('z');
}

fn hull(mut pts: Vec<P>) -> Vec<P> {
    pts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    pts.dedup();
    if pts.len() < 3 {
        return pts;
    }
    let cross = |o: P, a: P, b: P| (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0);
    let mut lower: Vec<P> = Vec::new();
    for &p in &pts {
        while lower.len() >= 2 && cross(lower[lower.len() - 2], lower[lower.len() - 1], p) <= 0.0 {
            lower.pop();
        }
        lower.push(p);
    }
    let mut upper: Vec<P> = Vec::new();
    for &p in pts.iter().rev() {
        while upper.len() >= 2 && cross(upper[upper.len() - 2], upper[upper.len() - 1], p) <= 0.0 {
            upper.pop();
        }
        upper.push(p);
    }
    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

fn hash2(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x as u32).wrapping_mul(374761393) ^ (y as u32).wrapping_mul(668265263) ^ seed.wrapping_mul(2246822519);
    h = (h ^ (h >> 13)).wrapping_mul(1274126177);
    h ^= h >> 16;
    (h & 0xffffff) as f32 / 16777216.0
}
fn value_noise(x: f32, y: f32, seed: u32) -> f32 {
    let (xi, yi) = (x.floor() as i32, y.floor() as i32);
    let (fx, fy) = (smooth(x - xi as f32), smooth(y - yi as f32));
    let a = hash2(xi, yi, seed);
    let b = hash2(xi + 1, yi, seed);
    let c = hash2(xi, yi + 1, seed);
    let d = hash2(xi + 1, yi + 1, seed);
    lerp(lerp(a, b, fx), lerp(c, d, fx), fy)
}

const BAYER: [[u8; 8]; 8] = [
    [0, 32, 8, 40, 2, 34, 10, 42],
    [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38],
    [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41],
    [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37],
    [63, 31, 55, 23, 61, 29, 53, 21],
];

fn mix_hex(a: &str, b: &str, t: f32) -> String {
    let p = |h: &str, i: usize| u8::from_str_radix(&h[1 + 2 * i..3 + 2 * i], 16).unwrap_or(0) as f32;
    let c: Vec<u8> = (0..3).map(|i| lerp(p(a, i), p(b, i), t.clamp(0.0, 1.0)).round() as u8).collect();
    format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2])
}

// ---------------------------------------------------------------- the land

#[derive(Clone, Copy, PartialEq)]
enum Style {
    Green(usize),
    Speckled,
    Patchy,
    Earth(usize),
    Canola,
}

#[derive(Clone, Copy)]
struct Rect {
    x0: f32,
    y0: f32,
    x1: f32,
    y1: f32,
}
impl Rect {
    fn contains(&self, p: P) -> bool {
        p.0 >= self.x0 && p.0 <= self.x1 && p.1 >= self.y0 && p.1 <= self.y1
    }
    fn center(&self) -> P {
        ((self.x0 + self.x1) / 2.0, (self.y0 + self.y1) / 2.0)
    }
    fn w(&self) -> f32 {
        self.x1 - self.x0
    }
    fn h(&self) -> f32 {
        self.y1 - self.y0
    }
    fn inset(&self, d: f32) -> Rect {
        Rect { x0: self.x0 + d, y0: self.y0 + d, x1: self.x1 - d, y1: self.y1 - d }
    }
    fn overlaps(&self, o: &Rect) -> bool {
        self.x0 < o.x1 && o.x0 < self.x1 && self.y0 < o.y1 && o.y0 < self.y1
    }
}

#[derive(Clone, Copy)]
struct Plot {
    r: Rect,
    style: Style,
    horiz: bool,
    seed: u64,
}

/// A walled farmstead: its compound and the trees round it.
#[derive(Clone)]
struct Yard {
    r: Rect,
    buildings: Vec<(Rect, f32)>,
    trees: Vec<P>,
}

/// A place to find: the map is drawn from it.
#[derive(Clone)]
struct Place {
    /// The map's centre on the land.
    center: P,
    yard: Yard,
    canola: Vec<Rect>,
    /// Roads to ink on the map, as SVG path data in land units.
    roads: String,
}

/// Paths of one tile, in draw order.
#[derive(Default)]
struct Tile {
    land: Vec<(&'static str, String)>,
    shadow: String,
    /// Box and cube faces by level, then (colour, path) in paint order.
    solids: Vec<(&'static str, String)>,
}

struct World {
    tiles: BTreeMap<(i32, i32), Tile>,
    roads: String,
    road_lines: String,
    plots: Vec<Plot>,
    target: Place,
    decoy: Place,
    next: Place,
}

/// Collects path data by (layer, colour) so a tile emits one element per pair.
#[derive(Default)]
struct Layers(BTreeMap<(u8, &'static str), String>);
impl Layers {
    fn at(&mut self, layer: u8, c: &'static str) -> &mut String {
        self.0.entry((layer, c)).or_default()
    }
    fn into_vec(self) -> Vec<(&'static str, String)> {
        self.0.into_iter().map(|((_, c), d)| (c, d)).collect()
    }
}

struct Tones {
    top: &'static str,
    lit: &'static str,
    shade: &'static str,
}
const CANOPY: Tones = Tones { top: OVERGROWN_TEMPLE, lit: JUNGLE_JAM, shade: LINDWORM_GREEN };
const STRAW_T: Tones = Tones { top: CARAMEL_ESSENCE, lit: STRAW, shade: WOODGRAIN };
const BUSH: Tones = Tones { top: ROSEMARRIED, lit: LUSCIOUS_LEMONGRASS, shade: OVERGROWN_TEMPLE };
const TRUNK: Tones = Tones { top: CARAMEL_ESSENCE, lit: WOODGRAIN, shade: ROAD_EARTH };
const HAY_T: Tones = Tones { top: HAY, lit: CARAMEL_ESSENCE, shade: CREAMED_CARAMEL };
const PLASTER: Tones = Tones { top: HORSERADISH, lit: HONEYMOON, shade: EXHUMED_GOLD };
const BRICK: Tones = Tones { top: HORSERADISH, lit: MARS, shade: BRICK_SHADE };
const WALL: Tones = Tones { top: MARS, lit: BRICK_SHADE, shade: BRICK_SHADE };

fn tile_of(p: P) -> (i32, i32) {
    ((p.0 / TILE).floor() as i32, (p.1 / TILE).floor() as i32)
}

/// Solids gathered per tile: shadows, then faces by level so neighbours occlude.
#[derive(Default)]
struct SolidBuf {
    shadow: String,
    levels: BTreeMap<(u16, u8, &'static str), String>,
}

impl SolidBuf {
    /// A tree of cubes at land point `p` (drawn in rotated space).
    fn tree(&mut self, rng: &mut Rng, p: P, size: f32, tones: &Tones) {
        let q = rot(p);
        let r = size;
        let rr = r.ceil() as i32;
        let trunk_h = if size > 1.6 { 2 } else { 1 };
        let top = trunk_h + (r * 1.6).round() as i32 + 1;
        let mut vox: Vec<(i32, i32, i32, bool)> = Vec::new();
        for k in 0..trunk_h {
            vox.push((0, 0, k, true));
        }
        let mid = (trunk_h as f32 + top as f32) / 2.0;
        let vr = (top - trunk_h) as f32 / 2.0 + 0.3;
        for k in trunk_h..top {
            for j in -rr..=rr {
                for i in -rr..=rr {
                    let d = (i * i + j * j) as f32 / (r * r) + ((k as f32 + 0.5 - mid) / vr).powi(2);
                    if d < 1.0 + rng.range(-0.25, 0.25) {
                        vox.push((i, j, k, false));
                    }
                }
            }
        }
        self.voxels(q, &vox, tones);
    }

    fn voxels(&mut self, q: P, vox: &[(i32, i32, i32, bool)], tones: &Tones) {
        let base = (q.0 - EDGE / 2.0, q.1 - EDGE / 2.0);
        let dir = (SHADOW_ANGLE.cos(), SHADOW_ANGLE.sin());
        let mut sh: Vec<P> = Vec::new();
        for &(i, j, k, trunk) in vox {
            let x0 = base.0 + i as f32 * EDGE + k as f32 * RISE;
            let y0 = base.1 + j as f32 * EDGE - k as f32 * RISE;
            let t = if trunk { &TRUNK } else { tones };
            let lv = k as u16;
            // South side (shade), west side (lit), then the top one level up.
            let south = [(x0, y0 + EDGE), (x0 + EDGE, y0 + EDGE), (x0 + EDGE + RISE, y0 + EDGE - RISE), (x0 + RISE, y0 + EDGE - RISE)];
            let west = [(x0, y0), (x0 + RISE, y0 - RISE), (x0 + RISE, y0 - RISE + EDGE), (x0, y0 + EDGE)];
            poly_d(self.levels.entry((lv, 0, t.shade)).or_default(), &south);
            poly_d(self.levels.entry((lv, 1, t.lit)).or_default(), &west);
            rect_d(self.levels.entry((lv, 2, t.top)).or_default(), x0 + RISE, y0 - RISE, EDGE, EDGE);
            // Shadow footprint: the column under this cube, thrown along `dir`.
            let gx = base.0 + i as f32 * EDGE;
            let gy = base.1 + j as f32 * EDGE;
            let len = (k + 1) as f32 * SHADOW_SLOPE * EDGE;
            for (cx, cy) in [(gx, gy), (gx + EDGE, gy), (gx, gy + EDGE), (gx + EDGE, gy + EDGE)] {
                sh.push((cx, cy));
                sh.push((cx + dir.0 * len, cy + dir.1 * len));
            }
        }
        poly_d(&mut self.shadow, &hull(sh));
    }

    /// A box on the lattice: footprint `r` in land units, `h` levels tall.
    fn boxed(&mut self, r: &Rect, base_level: u16, h: f32, tones: &Tones) {
        let pts: Vec<P> = [(r.x0, r.y0), (r.x1, r.y0), (r.x1, r.y1), (r.x0, r.y1)].iter().map(|&p| rot(p)).collect();
        let up = (RISE * h, -RISE * h);
        let c = pts.iter().fold((0.0, 0.0), |a, p| (a.0 + p.0 / 4.0, a.1 + p.1 / 4.0));
        for i in 0..4 {
            let a = pts[i];
            let b = pts[(i + 1) % 4];
            let mut n = (b.1 - a.1, -(b.0 - a.0));
            let m = ((a.0 + b.0) / 2.0 - c.0, (a.1 + b.1) / 2.0 - c.1);
            if n.0 * m.0 + n.1 * m.1 < 0.0 {
                n = (-n.0, -n.1);
            }
            if -n.0 + n.1 > 0.0 {
                let face = [a, b, (b.0 + up.0, b.1 + up.1), (a.0 + up.0, a.1 + up.1)];
                let (tone, ord) = if -n.0 > n.1 { (tones.lit, 1) } else { (tones.shade, 0) };
                poly_d(self.levels.entry((base_level, ord, tone)).or_default(), &face);
            }
        }
        let top: Vec<P> = pts.iter().map(|p| (p.0 + up.0, p.1 + up.1)).collect();
        poly_d(self.levels.entry((base_level, 2, tones.top)).or_default(), &top);
        let dir = (SHADOW_ANGLE.cos(), SHADOW_ANGLE.sin());
        let len = h * SHADOW_SLOPE * EDGE * 0.5;
        let mut sh = pts.clone();
        sh.extend(pts.iter().map(|p| (p.0 + dir.0 * len, p.1 + dir.1 * len)));
        poly_d(&mut self.shadow, &hull(sh));
    }
}

fn green_palette(i: usize) -> (&'static str, &'static [&'static str]) {
    match i {
        0 => (LINDWORM_GREEN, &[OVERGROWN_TEMPLE, JUNGLE_JAM]),
        1 => (REALM_OF_THE_UNDERWORLD, &[LUSCIOUS_LEMONGRASS, OVERGROWN_TEMPLE]),
        2 => (JUNGLE_JAM, &[ROSEMARRIED, LUSCIOUS_LEMONGRASS]),
        3 => (LINDWORM_GREEN, &[BIMI_GREEN, LUSCIOUS_LEMONGRASS]),
        _ => (BIMI_GREEN, &[ROSEMARRIED]),
    }
}
fn earth_palette(i: usize) -> (&'static str, &'static [&'static str]) {
    match i {
        0 => (WOODGRAIN, &[CARAMEL_ESSENCE, CREAMED_CARAMEL]),
        1 => (CREAMED_CARAMEL, &[MAGNOLIA_PETAL, VINAIGRETTE]),
        _ => (WOODGRAIN, &[VINAIGRETTE, CARAMEL_ESSENCE]),
    }
}

/// One plot's underlay, lines and marks into `ly`.
fn draw_plot(ly: &mut Layers, p: &Plot) {
    let mut rng = Rng::new(p.seed);
    let r = p.r;
    let (under, lines): (&'static str, &'static [&'static str]) = match p.style {
        Style::Green(i) => green_palette(i),
        Style::Earth(i) => earth_palette(i),
        Style::Speckled => (TREETOP_CATHEDRAL, &[BOTANICAL, MUDDY_GREEN]),
        Style::Patchy => (MYSTERIOUS_MIXTURE, &[BOTANICAL]),
        Style::Canola => (CANOLA_EARTH, &[CANOLA, CANOLA_GOLD]),
    };
    rect_d(ly.at(0, under), r.x0, r.y0, r.w(), r.h());
    // A patchy field's lighter rectangle, on the lattice of its lines.
    let patch = if p.style == Style::Patchy {
        let w = r.w() * rng.range(0.3, 0.6);
        let h = r.h() * rng.range(0.3, 0.6);
        let x = r.x0 + rng.range(0.0, r.w() - w);
        let y = r.y0 + rng.range(0.0, r.h() - h);
        Some((Rect { x0: x, y0: y, x1: x + w, y1: y + h }, rng.pick(&[PESTO_DI_RUCOLA, CHORUS_OF_FROGS, GODZILLA])))
    } else {
        None
    };
    // An edge strip along one long side of some plain green plots.
    let edge = matches!(p.style, Style::Green(_)) && rng.f() < 0.3;
    let edge_w = 18.0;
    let (len, across) = if p.horiz { (r.w(), r.h()) } else { (r.h(), r.w()) };
    let n = ((across - LINE_W) / LINE_STEP).floor() as i32;
    for k in 0..=n {
        let off = k as f32 * LINE_STEP + (across - n as f32 * LINE_STEP - LINE_W) / 2.0;
        let in_edge = edge && off < edge_w;
        let c = if in_edge { JUICY_LIME } else { rng.pick(lines) };
        let (x, y, w, h) = if p.horiz { (r.x0, r.y0 + off, len, LINE_W) } else { (r.x0 + off, r.y0, LINE_W, len) };
        rect_d(ly.at(2, c), x, y, w, h);
        if let Some((pr, pc)) = patch {
            let lr = Rect { x0: x, y0: y, x1: x + w, y1: y + h };
            if lr.overlaps(&pr) {
                let (a0, a1) = if p.horiz { (x.max(pr.x0), (x + w).min(pr.x1)) } else { (y.max(pr.y0), (y + h).min(pr.y1)) };
                if p.horiz { rect_d(ly.at(3, pc), a0, y, a1 - a0, h) } else { rect_d(ly.at(3, pc), x, a0, w, a1 - a0) }
            }
        }
        // Marks along the line: canola blossoms, speckled flecks, edge flecks.
        let (count, size, colors): (usize, f32, &[&'static str]) = match p.style {
            Style::Canola => ((len / 7.0) as usize, 3.0, &[CANOLA, CANOLA, CANOLA_GOLD]),
            Style::Speckled => ((len / 16.0) as usize, 2.2, &[CHORUS_OF_FROGS, CHORUS_OF_FROGS, CHORUS_OF_FROGS, ALLIGATOR_ALLEY, ALLIGATOR_ALLEY, CREAMY_AVOCADO]),
            _ if in_edge => ((len / 14.0) as usize, 2.2, &[HONEYSUCKLE, HONEYSUCKLE, HONEYSUCKLE, YELLOW_CHALK]),
            _ => (0, 0.0, &[]),
        };
        for _ in 0..count {
            let s = rng.range(0.0, len - size);
            let c = if p.style == Style::Speckled && rng.f() < 0.12 { PITCH_BLACK_FORESTS } else { rng.pick(colors) };
            let jitter = rng.range(-0.4, 0.4);
            let (bx, by) = if p.horiz { (r.x0 + s, y + jitter) } else { (x + jitter, r.y0 + s) };
            rect_d(ly.at(4, c), bx, by, size, size);
        }
    }
    if edge {
        let (x, y, w, h) = if p.horiz { (r.x0, r.y0, r.w(), edge_w) } else { (r.x0, r.y0, edge_w, r.h()) };
        rect_d(ly.at(1, ROSEMARRIED), x, y, w, h);
    }
}

fn split(rng: &mut Rng, r: Rect, out: &mut Vec<Rect>) {
    let big = r.w().max(r.h());
    if big < 200.0 || (big < 330.0 && rng.f() < 0.45) {
        out.push(r);
        return;
    }
    let t = rng.range(0.35, 0.65);
    let gap = if rng.f() < 0.15 { 8.0 } else { BUND * 2.0 };
    if r.w() > r.h() {
        let x = r.x0 + r.w() * t;
        split(rng, Rect { x1: x - gap / 2.0, ..r }, out);
        split(rng, Rect { x0: x + gap / 2.0, ..r }, out);
    } else {
        let y = r.y0 + r.h() * t;
        split(rng, Rect { y1: y - gap / 2.0, ..r }, out);
        split(rng, Rect { y0: y + gap / 2.0, ..r }, out);
    }
}

fn road_lines(seed: u64, from: P, to: P) -> String {
    use std::fmt::Write;
    let mut d = String::new();
    let (dx, dy) = (to.0 - from.0, to.1 - from.1);
    let len = (dx * dx + dy * dy).sqrt();
    let (ux, uy) = (dx / len, dy / len);
    let n = (len / 8.0) as i32;
    let ph = (seed % 100) as f32;
    for i in 0..=n {
        let s = i as f32 * len / n as f32;
        let o = (s / 11.0 + ph).sin() * 2.2 + (s / 4.3 + ph).sin() * 0.8;
        let _ = write!(d, "{}{:.1} {:.1}", if i == 0 { "M" } else { "L" }, from.0 + ux * s - uy * o, from.1 + uy * s + ux * o);
    }
    d
}

impl World {
    fn build() -> World {
        let mut rng = Rng::new(20261219);
        let mut xs = vec![-WORLD];
        while *xs.last().unwrap() < WORLD {
            let v = xs.last().unwrap() + rng.range(560.0, 780.0);
            xs.push(v);
        }
        let mut ys = vec![-WORLD];
        while *ys.last().unwrap() < WORLD {
            let v = ys.last().unwrap() + rng.range(560.0, 780.0);
            ys.push(v);
        }
        let nearest = |v: &Vec<f32>, t: f32| (0..v.len()).min_by(|&a, &b| (v[a] - t).abs().partial_cmp(&(v[b] - t).abs()).unwrap()).unwrap();
        // The target's crossing: where its road bends; the decoy's: a plain crossing.
        let (tk, tm) = (nearest(&xs, 700.0), nearest(&ys, 380.0));
        let (dk, dm) = (nearest(&xs, -900.0), nearest(&ys, -520.0));
        let (nk, nm) = (nearest(&xs, 2000.0), nearest(&ys, -1500.0));
        let (x0, y0) = (xs[tk], ys[tm]);

        // Road segments: vertical (i, j) runs xs[i] from ys[j] to ys[j+1]; horizontal likewise.
        let mut roads = String::new();
        let mut lines = String::new();
        let seg = |a: P, b: P, roads: &mut String, lines: &mut String, seed: u64| {
            use std::fmt::Write;
            let _ = write!(roads, "M{:.1} {:.1}L{:.1} {:.1}", a.0, a.1, b.0, b.1);
            lines.push_str(&road_lines(seed, a, b));
        };
        for i in 0..xs.len() {
            for j in 0..ys.len() - 1 {
                let keep = rng.f() < 0.72;
                let x = xs[i];
                if i == tk && j == tm - 1 {
                    seg((x, ys[j]), (x, y0 - BEND_R), &mut roads, &mut lines, (i * 31 + j) as u64);
                    continue;
                }
                if i == tk && j == tm {
                    continue;
                }
                if (i == dk && (j == dm - 1 || j == dm)) || keep {
                    seg((x, ys[j] - ROAD_W / 2.0), (x, ys[j + 1] + ROAD_W / 2.0), &mut roads, &mut lines, (i * 31 + j) as u64);
                }
            }
        }
        for j in 0..ys.len() {
            for i in 0..xs.len() - 1 {
                let keep = rng.f() < 0.6;
                let y = ys[j];
                if j == tm && i == tk {
                    seg((x0 + BEND_R, y), (xs[i + 1] + ROAD_W / 2.0, y), &mut roads, &mut lines, (j * 17 + i) as u64 + 999);
                    continue;
                }
                if j == tm && i + 1 == tk {
                    continue;
                }
                if (j == dm && (i == dk || i + 1 == dk)) || keep {
                    seg((xs[i] - ROAD_W / 2.0, y), (xs[i + 1] + ROAD_W / 2.0, y), &mut roads, &mut lines, (j * 17 + i) as u64 + 999);
                }
            }
        }
        // The bend: a quarter circle from the north road to the east road.
        let bend = format!("M{:.1} {:.1}A{BEND_R} {BEND_R} 0 0 0 {:.1} {:.1}", x0, y0 - BEND_R, x0 + BEND_R, y0);
        roads.push_str(&bend);
        {
            use std::fmt::Write;
            let c = (x0 + BEND_R, y0 - BEND_R);
            for i in 0..=24 {
                let a = PI - (i as f32 / 24.0) * PI / 2.0;
                let o = (i as f32 * 0.9).sin() * 2.0;
                let rr = BEND_R + o;
                let _ = write!(lines, "{}{:.1} {:.1}", if i == 0 { "M" } else { "L" }, c.0 + rr * a.cos(), c.1 + rr * -a.sin() * -1.0);
            }
        }

        // Plots, block by block.
        let mut plots = Vec::new();
        for i in 0..xs.len() - 1 {
            for j in 0..ys.len() - 1 {
                let block = Rect { x0: xs[i], y0: ys[j], x1: xs[i + 1], y1: ys[j + 1] }.inset(ROAD_W / 2.0 + BUND);
                let mut rs = Vec::new();
                split(&mut rng, block, &mut rs);
                for r in rs {
                    let u = rng.f();
                    let style = if u < 0.5 {
                        Style::Green((rng.next() % 5) as usize)
                    } else if u < 0.64 {
                        Style::Speckled
                    } else if u < 0.8 {
                        Style::Patchy
                    } else {
                        Style::Earth((rng.next() % 3) as usize)
                    };
                    let horiz = if rng.f() < 0.8 { r.w() > r.h() } else { r.w() <= r.h() };
                    plots.push(Plot { r, style, horiz, seed: rng.next() });
                }
            }
        }

        let yard_of = |rng: &mut Rng, r: Rect| -> Yard {
            let mut buildings = Vec::new();
            let mut x = r.x0 + 12.0;
            while x < r.x1 - 50.0 {
                let w = rng.range(30.0, 52.0);
                let h = rng.range(26.0, 40.0);
                buildings.push((Rect { x0: x, y0: r.y0 + 12.0, x1: (x + w).min(r.x1 - 12.0), y1: r.y0 + 12.0 + h }, rng.range(3.0, 5.0)));
                x += w + rng.range(6.0, 22.0);
            }
            buildings.push((Rect { x0: r.x1 - 50.0, y0: r.y1 - 56.0, x1: r.x1 - 12.0, y1: r.y1 - 12.0 }, 3.0));
            let mut trees = Vec::new();
            let o = 14.0;
            let ring = r.inset(-o);
            let per = 2.0 * (ring.w() + ring.h());
            let n = (per / 17.0) as i32;
            for k in 0..n {
                let s = k as f32 * per / n as f32;
                let p = if s < ring.w() {
                    (ring.x0 + s, ring.y0)
                } else if s < ring.w() + ring.h() {
                    (ring.x1, ring.y0 + s - ring.w())
                } else if s < 2.0 * ring.w() + ring.h() {
                    (ring.x1 - (s - ring.w() - ring.h()), ring.y1)
                } else {
                    (ring.x0, ring.y1 - (s - 2.0 * ring.w() - ring.h()))
                };
                if rng.f() < 0.9 {
                    trees.push((p.0 + rng.range(-2.0, 2.0), p.1 + rng.range(-2.0, 2.0)));
                }
            }
            Yard { r, buildings, trees }
        };

        let canola_at = |plots: &mut Vec<Plot>, pts: &[P]| -> Vec<Rect> {
            let mut out = Vec::new();
            for &pt in pts {
                if let Some(p) = plots.iter_mut().find(|p| p.r.contains(pt)) {
                    p.style = Style::Canola;
                    out.push(p.r);
                }
            }
            out
        };

        // The target: the yard sits in the crook of the bend, canola north of it and across the road.
        let t_yard = yard_of(&mut rng, Rect { x0: x0 + 160.0, y0: y0 - 330.0, x1: x0 + 340.0, y1: y0 - 175.0 });
        let t_canola = canola_at(&mut plots, &[(x0 + 300.0, y0 - 470.0), (x0 + 250.0, y0 + 110.0)]);
        let t_roads = format!(
            "M{:.1} {:.1}L{:.1} {:.1}{bend}M{:.1} {:.1}L{:.1} {:.1}",
            x0, ys[tm - 1], x0, y0 - BEND_R, x0 + BEND_R, y0, xs[tk + 1], y0
        );
        let target = Place { center: (x0 + 190.0, y0 - 170.0), yard: t_yard, canola: t_canola, roads: t_roads };

        // The decoy: the same farmstead and canola, but at a plain crossing.
        let (dx, dy) = (xs[dk], ys[dm]);
        let d_yard = yard_of(&mut rng, Rect { x0: dx + 150.0, y0: dy - 320.0, x1: dx + 325.0, y1: dy - 170.0 });
        let d_canola = canola_at(&mut plots, &[(dx + 290.0, dy - 460.0), (dx - 200.0, dy - 250.0)]);
        let d_roads = format!("M{:.1} {:.1}L{:.1} {:.1}M{:.1} {:.1}L{:.1} {:.1}", dx, ys[dm - 1], dx, ys[dm + 1], xs[dk - 1], dy, xs[dk + 1], dy);
        let decoy = Place { center: (dx + 180.0, dy - 170.0), yard: d_yard, canola: d_canola, roads: d_roads };

        // The next map's place, far off: only its map is ever seen.
        let (nx, ny) = (xs[nk], ys[nm]);
        let n_yard = yard_of(&mut rng, Rect { x0: nx - 300.0, y0: ny + 160.0, x1: nx - 140.0, y1: ny + 330.0 });
        let n_canola = canola_at(&mut plots, &[(nx + 200.0, ny + 250.0)]);
        let n_roads = format!("M{:.1} {:.1}L{:.1} {:.1}M{:.1} {:.1}L{:.1} {:.1}", nx, ys[nm - 1], nx, ys[nm + 1], xs[nk - 1], ny, nx, ny);
        let next = Place { center: (nx - 120.0, ny + 200.0), yard: n_yard, canola: n_canola, roads: n_roads };

        // Into tiles.
        let mut layers: BTreeMap<(i32, i32), Layers> = BTreeMap::new();
        for p in &plots {
            draw_plot(layers.entry(tile_of(p.r.center())).or_default(), p);
        }
        let yards = [&target.yard, &decoy.yard, &next.yard];
        for y in yards {
            let ly = layers.entry(tile_of(y.r.center())).or_default();
            let r = y.r;
            rect_d(ly.at(5, OLIVARY), r.x0, r.y0, r.w(), r.h());
            let mut yy = r.y0 + 7.0;
            while yy < r.y1 - 3.0 {
                rect_d(ly.at(6, GRAPHITE), r.x0 + 3.0, yy, r.w() - 6.0, 1.4);
                yy += 13.0;
            }
        }

        let mut solids: BTreeMap<(i32, i32), SolidBuf> = BTreeMap::new();
        // Farmsteads: the compound wall, buildings, the ring of trees.
        for y in yards {
            let sb = solids.entry(tile_of(y.r.center())).or_default();
            let r = y.r;
            let t = 4.0;
            for w in [
                Rect { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y0 + t },
                Rect { x0: r.x0, y0: r.y1 - t, x1: r.x1, y1: r.y1 },
                Rect { x0: r.x0, y0: r.y0 + t, x1: r.x0 + t, y1: r.y1 - t },
                Rect { x0: r.x1 - t, y0: r.y0 + t, x1: r.x1, y1: r.y1 - t },
            ] {
                sb.boxed(&w, 0, 1.5, &WALL);
            }
            for (i, (b, h)) in y.buildings.iter().enumerate() {
                sb.boxed(b, 1, *h, if i % 2 == 0 { &PLASTER } else { &BRICK });
            }
            for &p in &y.trees {
                let s = rng.range(1.6, 2.3);
                sb.tree(&mut rng, p, s, &CANOPY);
            }
            // A hay mound or two in the yard.
            let hp = (r.x0 + r.w() * 0.3, r.y1 - 30.0);
            sb.tree(&mut rng, hp, 1.6, &HAY_T);
        }
        // Rows along some plot edges and scattered trees, kept off the yards.
        let clear = |p: P| yards.iter().all(|y| !y.r.inset(-30.0).contains(p));
        for p in &plots {
            if rng.f() < 0.32 {
                let r = p.r;
                let side = rng.next() % 4;
                let (a, b) = match side {
                    0 => ((r.x0, r.y0 - 1.0), (r.x1, r.y0 - 1.0)),
                    1 => ((r.x0, r.y1 + 1.0), (r.x1, r.y1 + 1.0)),
                    2 => ((r.x0 - 1.0, r.y0), (r.x0 - 1.0, r.y1)),
                    _ => ((r.x1 + 1.0, r.y0), (r.x1 + 1.0, r.y1)),
                };
                let len = ((b.0 - a.0).powi(2) + (b.1 - a.1).powi(2)).sqrt();
                let step = rng.range(15.0, 22.0);
                let tones = rng.pick(&[0, 0, 0, 1, 2]);
                let mut s = rng.range(0.0, step);
                while s < len {
                    let pt = (a.0 + (b.0 - a.0) * s / len, a.1 + (b.1 - a.1) * s / len);
                    if rng.f() < 0.78 && clear(pt) {
                        let sb = solids.entry(tile_of(pt)).or_default();
                        let (t, sz) = match tones {
                            0 => (&CANOPY, rng.range(1.4, 2.4)),
                            1 => (&STRAW_T, rng.range(1.2, 1.9)),
                            _ => (&BUSH, rng.range(0.8, 1.2)),
                        };
                        sb.tree(&mut rng, pt, sz, t);
                    }
                    s += step * rng.range(0.8, 1.3);
                }
            }
            if rng.f() < 0.18 {
                let pt = (rng.range(p.r.x0, p.r.x1), rng.range(p.r.y0, p.r.y1));
                if clear(pt) {
                    let sb = solids.entry(tile_of(pt)).or_default();
                    let sz = rng.range(1.6, 2.6);
                    sb.tree(&mut rng, pt, sz, &CANOPY);
                }
            }
        }

        let mut tiles: BTreeMap<(i32, i32), Tile> = BTreeMap::new();
        for (k, ly) in layers {
            tiles.entry(k).or_default().land = ly.into_vec();
        }
        for (k, sb) in solids {
            let t = tiles.entry(k).or_default();
            t.shadow = sb.shadow;
            t.solids = sb.levels.into_iter().map(|((_, _, c), d)| (c, d)).collect();
        }
        World { tiles, roads, road_lines: lines, plots, target, decoy, next }
    }
}

fn world() -> &'static World {
    static W: OnceLock<World> = OnceLock::new();
    W.get_or_init(World::build)
}

// ---------------------------------------------------------------- the camera

#[derive(Clone, Copy)]
struct Cam {
    x: f32,
    y: f32,
    z: f32,
}

/// Camera keys: (seconds, land point, zoom, hold). A held key is passed at rest.
fn cam_keys() -> Vec<(f32, P, f32, bool)> {
    let w = world();
    let t = w.target.center;
    let d = w.decoy.center;
    vec![
        (0.0, (-2100.0, 900.0), 0.6, false),
        (5.0, (-1900.0, 640.0), 0.64, false),
        (9.0, (-1600.0, 180.0), 0.74, false),
        (12.0, (-1250.0, -120.0), 0.86, false),
        (14.6, d, 1.0, true),
        (17.4, (d.0 + 14.0, d.1 + 8.0), 1.04, true),
        (19.6, (-250.0, -80.0), 0.82, false),
        (22.4, t, 1.0, true),
        (30.0, t, 1.0, true),
    ]
}

fn camera(t: f32) -> Cam {
    let keys = cam_keys();
    let i = keys.iter().rposition(|k| k.0 <= t).unwrap_or(0).min(keys.len() - 2);
    let (t0, p0, z0, h0) = keys[i];
    let (t1, p1, z1, h1) = keys[i + 1];
    let dt = t1 - t0;
    let u = ((t - t0) / dt).clamp(0.0, 1.0);
    // Hermite: Catmull-Rom tangents, zero at holds.
    let tan = |j: usize| -> (f32, f32, f32) {
        let (tj, _, _, hold) = keys[j];
        if hold || j == 0 || j == keys.len() - 1 {
            return (0.0, 0.0, 0.0);
        }
        let (ta, pa, za, _) = keys[j - 1];
        let (tb, pb, zb, _) = keys[j + 1];
        let _ = tj;
        let s = tb - ta;
        ((pb.0 - pa.0) / s, (pb.1 - pa.1) / s, (zb - za) / s)
    };
    let (m0, m1) = (tan(i), tan(i + 1));
    let _ = (h0, h1);
    let h00 = 2.0 * u.powi(3) - 3.0 * u * u + 1.0;
    let h10 = u.powi(3) - 2.0 * u * u + u;
    let h01 = -2.0 * u.powi(3) + 3.0 * u * u;
    let h11 = u.powi(3) - u * u;
    let f = |a: f32, b: f32, ma: f32, mb: f32| h00 * a + h10 * dt * ma + h01 * b + h11 * dt * mb;
    Cam { x: f(p0.0, p1.0, m0.0, m1.0), y: f(p0.1, p1.1, m0.1, m1.1), z: f(z0, z1, m0.2, m1.2) }
}

fn land_matrix(c: Cam) -> String {
    let a = TILT_DEG.to_radians();
    let (s, co) = a.sin_cos();
    let (a1, b1, c1, d1) = (c.z * co, c.z * s, -c.z * s, c.z * co);
    let e = CX - (a1 * c.x + c1 * c.y);
    let f = CY - (b1 * c.x + d1 * c.y);
    format!("matrix({a1} {b1} {c1} {d1} {e} {f})")
}
fn solid_matrix(c: Cam) -> String {
    let q = rot((c.x, c.y));
    format!("matrix({} 0 0 {} {} {})", c.z, c.z, CX - c.z * q.0, CY - c.z * q.1)
}
fn to_screen(c: Cam, p: P) -> P {
    let q = rot((p.0 - c.x, p.1 - c.y));
    (CX + c.z * q.0, CY + c.z * q.1)
}
fn to_land(c: Cam, s: P) -> P {
    let a = -TILT_DEG.to_radians();
    let (x, y) = ((s.0 - CX) / c.z, (s.1 - CY) / c.z);
    let (sn, co) = a.sin_cos();
    (c.x + x * co - y * sn, c.y + x * sn + y * co)
}

// ---------------------------------------------------------------- mist

/// Share of the land the mist covers at `t`, before any parting.
fn mist_level(t: f32) -> f32 {
    // Higher level = less mist.
    let a = lerp(0.44, 0.5, ramp(t, 3.5, 8.0));
    let b = lerp(a, 0.55, ramp(t, 18.0, 23.0));
    lerp(b, 0.62, ramp(t, 25.0, 29.0))
}

fn mist_density(p: P, t: f32) -> f32 {
    let wind = (t * 16.0, t * 5.0);
    let (x, y) = (p.0 - wind.0, p.1 - wind.1);
    0.6 * value_noise(x / 520.0, y / 520.0, 7) + 0.4 * value_noise(x / 170.0, y / 170.0, 11)
}

/// How much the mist parts at `p`: around the decoy briefly, around the target for good.
fn parting(p: P, t: f32) -> f32 {
    let w = world();
    let g = |c: P, r: f32| {
        let d2 = (p.0 - c.0).powi(2) + (p.1 - c.1).powi(2);
        (-d2 / (r * r)).exp()
    };
    let decoy = ramp(t, 12.8, 14.8) * (1.0 - ramp(t, 17.6, 19.6)) * 0.55;
    let target = ramp(t, 20.4, 23.0) * 0.75;
    decoy * g(w.decoy.center, 380.0) + target * g(w.target.center, 460.0)
}

const CELL: f32 = 9.0;
const SOFT: f32 = 0.16;
const FILL_CAP: f32 = 42.0 / 64.0;

fn mist_path(c: Cam, t: f32) -> (String, f32) {
    use std::fmt::Write;
    let level = mist_level(t);
    let n = (WIDTH as f32 / CELL).ceil() as i32;
    let mut d = String::with_capacity(160_000);
    let mut lit = 0;
    for iy in 0..n {
        for ix in 0..n {
            let s = (ix as f32 * CELL + CELL / 2.0, iy as f32 * CELL + CELL / 2.0);
            let p = to_land(c, s);
            let dens = mist_density(p, t) - parting(p, t);
            let v = ((dens - level) / SOFT).clamp(0.0, 1.0) * FILL_CAP;
            let b = (BAYER[(iy & 7) as usize][(ix & 7) as usize] as f32 + 0.5) / 64.0;
            if b < v {
                lit += 1;
                let _ = write!(d, "M{} {}h9v9h-9z", ix * CELL as i32, iy * CELL as i32);
            }
        }
    }
    (d, lit as f32 / (n * n) as f32)
}

// ---------------------------------------------------------------- the map

/// The map card in the corner: its centre on the screen, scale and turn.
const CARD: f32 = 300.0;
const CARD_POS: P = (842.0, 262.0);
/// Land units per card unit's inverse: the card shows CARD / MAP_SCALE land units.
const MAP_SCALE: f32 = 0.44;

fn torn_edge() -> &'static String {
    static T: OnceLock<String> = OnceLock::new();
    T.get_or_init(|| {
        let mut rng = Rng::new(77);
        let h = CARD / 2.0;
        let mut pts = Vec::new();
        let n = 22;
        for side in 0..4 {
            for i in 0..n {
                let s = -h + CARD * i as f32 / n as f32;
                let tear = (rng.range(0.0, 3.0).floor()) * 3.0;
                let p = match side {
                    0 => (s, -h + tear),
                    1 => (h - tear, s),
                    2 => (-s, h - tear),
                    _ => (-h + tear, -s),
                };
                pts.push(p);
            }
        }
        let mut d = String::new();
        poly_d(&mut d, &pts);
        d
    })
}

/// The map's drawing of `place`, in land units, as ink: `ink` blends paper ink to white.
fn map_ink<'a>(place: &'a Place, ink: String, fill_alpha: f32, stroke_k: f32) -> Svgr<'a> {
    let w = world();
    let view = Rect { x0: place.center.0 - 520.0, y0: place.center.1 - 520.0, x1: place.center.0 + 520.0, y1: place.center.1 + 520.0 };
    let mut outlines = String::new();
    for p in w.plots.iter().filter(|p| p.r.overlaps(&view)) {
        rect_d(&mut outlines, p.r.x0, p.r.y0, p.r.w(), p.r.h());
    }
    let mut canola = String::new();
    for r in &place.canola {
        rect_d(&mut canola, r.x0, r.y0, r.w(), r.h());
    }
    let y = &place.yard;
    let mut yard = String::new();
    rect_d(&mut yard, y.r.x0, y.r.y0, y.r.w(), y.r.h());
    let mut buildings = String::new();
    for (b, _) in &y.buildings {
        rect_d(&mut buildings, b.x0, b.y0, b.w(), b.h());
    }
    let mut trees = String::new();
    for t in &y.trees {
        rect_d(&mut trees, t.0 - 5.0, t.1 - 5.0, 10.0, 10.0);
    }
    let sw = 2.4 * stroke_k;
    fframes::svgr!(
        <g>
            <path d={canola.clone()} fill={CANOLA} fill-opacity={0.9 * fill_alpha} />
            <path d={canola} fill="none" stroke={ink.clone()} stroke-width={sw * 1.4} />
            <path d={outlines} fill="none" stroke={ink.clone()} stroke-width={sw} stroke-opacity="0.55" />
            <path d={place.roads.as_str()} fill="none" stroke={ink.clone()} stroke-width={sw * (2.0 + 4.0 * fill_alpha)} />
            <path d={yard.clone()} fill={MAGNOLIA_PETAL} fill-opacity={fill_alpha} />
            <path d={yard} fill="none" stroke={ink.clone()} stroke-width={sw * 2.2} />
            <path d={buildings} fill={ink.clone()} fill-opacity={0.5 + 0.5 * fill_alpha} />
            <path d={trees} fill={ink} />
        </g>
    )
}

/// The card: paper, ink drawing of `place`, at screen position `pos`, scale `k`, turn `deg`.
/// `paper` fades the paper (1 = paper, 0 = only ink on the land).
fn card<'a>(place: &'a Place, pos: P, k: f32, deg: f32, paper: f32, dim: f32, strike: f32, id: &str) -> Svgr<'a> {
    let edge = torn_edge().as_str();
    let a = TILT_DEG;
    let ink = mix_hex(GRAPHITE, MAGNOLIA_PETAL, 1.0 - paper);
    let inner = format!(
        "scale({MAP_SCALE}) rotate({a}) translate({} {})",
        -place.center.0, -place.center.1
    );
    let clip = format!("clip-{id}");
    let clip_url = format!("url(#clip-{id})");
    let outer = format!("translate({} {}) rotate({deg}) scale({k})", pos.0, pos.1);
    // Stroke widths are in land units; keep them a steady weight on the paper.
    let stroke_k = 1.0 / (MAP_SCALE * k).max(0.3) * 0.5 + 0.6;
    let fold = "M-150 0H150M0 -150V150";
    fframes::svgr!(
        <g transform={outer} opacity={1.0 - 0.55 * dim}>
            <defs>
                <clipPath id={clip}>
                    <path d={edge} />
                </clipPath>
            </defs>
            <path d={edge} fill={BLACK_STALLION} fill-opacity={0.45 * paper} transform="translate(6 8)" />
            <path d={edge} fill={MAGNOLIA_PETAL} fill-opacity={paper} />
            <path d={fold} stroke={CREAMED_CARAMEL} stroke-width="1" stroke-opacity={0.6 * paper} fill="none" />
            <g clip-path={clip_url}>
                <g transform={inner}>
                    {map_ink(place, ink, paper, stroke_k)}
                </g>
            </g>
            <path d="M-118 -118L118 118M118 -118L-118 118" stroke={GRAPHITE} stroke-width="5" opacity={strike} />
        </g>
    )
}

// ---------------------------------------------------------------- title

const TITLE_ROWS: [&str; 18] = [
    "....###.........##...........................................................................................",
    "...######.....######.........................................................................................",
    "..###..##.....##..##.........................................................................................",
    "..###..###....##..##.........................................................................................",
    "..###...#.....#...#..........................................................................................",
    "..###........................................................................................................",
    "##########......################....####################.....###############################################.",
    "##########......################.....###################.....###############################################.",
    "..###...###.....##..........##................###...###...........###................##....###....###...###..",
    "..###...###.....##.........###........###.....###...###...........###...........##...##....###....###...###..",
    "..###...###.....##....#######.........###########...###..........#####.......##########.....##....###...###..",
    "..###...###.....##....#######..........##########...###........#########....###....####.....#########...###..",
    "..###...###.....##.........###.........###..........###.......###.....###...###....####....##########...###..",
    "..###...###....###..........###........###....................###......###..###...#####...####....###........",
    "..###....#########...##########.........##....................###......###...###########..####....###........",
    "..###.....########...##....####.........###...###.............###.....###......###...###..###.....###........",
    "..###...........##...#########...........#######...............####..###.............###......###.###........",
    "..###...........##....#####................####..................##..#................##.......##.###........",
];
const TITLE_CELL: f32 = 8.0;

fn title_cells() -> &'static String {
    static T: OnceLock<String> = OnceLock::new();
    T.get_or_init(|| {
        let mut d = String::new();
        for (r, row) in TITLE_ROWS.iter().enumerate() {
            for (c, ch) in row.chars().enumerate() {
                if ch == '#' {
                    rect_d(&mut d, c as f32 * TITLE_CELL, r as f32 * TITLE_CELL, TITLE_CELL, TITLE_CELL);
                }
            }
        }
        d
    })
}

// ---------------------------------------------------------------- UI

fn label<'a>(x: f32, y: f32, text: String, anchor: &'static str, opacity: f32) -> Svgr<'a> {
    let w = text.chars().count() as f32 * 12.0 + 20.0;
    let bx = match anchor {
        "end" => x - w + 10.0,
        "middle" => x - w / 2.0,
        _ => x - 10.0,
    };
    fframes::svgr!(
        <g opacity={opacity}>
            <rect x={bx} y={y - 21.0} width={w} height="30" fill="#000000" fill-opacity="0.55" />
            <rect x={bx} y={y - 21.0} width={w} height="30" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="1" />
            <text x={x} y={y} font-family={MONO} font-size="18" fill="#ffffff" fill-opacity="0.9" text-anchor={anchor} letter-spacing="0.6">{text}</text>
        </g>
    )
}

fn reticle<'a>(opacity: f32, gap: f32) -> Svgr<'a> {
    let g = gap;
    let l = 16.0;
    let d = format!(
        "M{} {}h{l}M{} {}v{l}M{} {}h-{l}M{} {}v{l}M{} {}h{l}M{} {}v-{l}M{} {}h-{l}M{} {}v-{l}",
        CX - g, CY - g, CX - g, CY - g, CX + g, CY - g, CX + g, CY - g, CX - g, CY + g, CX - g, CY + g, CX + g, CY + g, CX + g, CY + g
    );
    fframes::svgr!(
        <path d={d} stroke="#ffffff" stroke-width="1.5" fill="none" opacity={opacity} />
    )
}

// ---------------------------------------------------------------- the frame

fn draw<'a>(t: f32) -> Svgr<'a> {
    let w = world();
    let c = camera(t);

    // Tiles in view (with a margin for plots and shadows that cross tile edges).
    let reach = (CX * std::f32::consts::SQRT_2) / c.z + 500.0;
    let (ta, tb) = (tile_of((c.x - reach, c.y - reach)), tile_of((c.x + reach, c.y + reach)));
    let visible: Vec<&Tile> = w
        .tiles
        .range((ta.0, i32::MIN)..=(tb.0, i32::MAX))
        .filter(|((_, j), _)| *j >= ta.1 && *j <= tb.1)
        .map(|(_, t)| t)
        .collect();
    let land: Vec<Svgr> = visible
        .iter()
        .flat_map(|t| t.land.iter())
        .map(|(col, d)| fframes::svgr!(<path d={d.as_str()} fill={*col} />))
        .collect();
    let shadows: Vec<Svgr> = visible
        .iter()
        .map(|t| fframes::svgr!(<path d={t.shadow.as_str()} fill={BLACK_STALLION} />))
        .collect();
    let solids: Vec<Svgr> = visible
        .iter()
        .flat_map(|t| t.solids.iter())
        .map(|(col, d)| fframes::svgr!(<path d={d.as_str()} fill={*col} />))
        .collect();

    let (mist, cover) = mist_path(c, t);

    // Title: fades in whole, holds, leaves fast.
    let title_o = ramp(t, 0.8, 2.2) * (1.0 - ramp(t, 4.6, 5.2));
    let sub_o = ramp(t, 1.8, 2.8) * (1.0 - ramp(t, 4.6, 5.2));
    let tw = 109.0 * TITLE_CELL;
    let title_tf = format!("translate({} {})", CX - tw / 2.0, CY - 9.0 * TITLE_CELL - 20.0);

    // Map card motion.
    let slide = ease_out((t - 5.6) / 1.0);
    let settle = ramp(t, 5.6, 7.0);
    let mut pos = (lerp(CARD_POS.0 + 420.0, CARD_POS.0, slide), lerp(CARD_POS.1 - 60.0, CARD_POS.1, slide));
    let mut k = 1.0;
    let mut deg = lerp(9.0, -4.0, settle);
    // Near miss: dim and strike, then lift again.
    let dim = ramp(t, 15.6, 16.0) * (1.0 - ramp(t, 18.2, 18.8));
    let strike_draw = ramp(t, 15.8, 16.2) * (1.0 - ramp(t, 18.2, 18.6));
    // Align: ease the card's transform onto the land's.
    let align = ease_in_out((t - 24.3) / 2.2);
    let aim = to_screen(c, w.target.center);
    if t > 24.3 {
        pos = (lerp(CARD_POS.0, aim.0, align), lerp(CARD_POS.1, aim.1, align));
        k = lerp(1.0, c.z / MAP_SCALE, align);
        deg = lerp(-4.0, 0.0, align);
    }
    let paper = 1.0 - ramp(t, 26.2, 26.9);
    let ink_o = 1.0 - 0.45 * ramp(t, 28.4, 29.4);
    let map_on = t > 5.5;
    let main_card = if map_on {
        fframes::svgr!(<g opacity={ink_o}>{card(&w.target, pos, k, deg, paper, dim, strike_draw, "a")}</g>)
    } else {
        Svgr::empty()
    };
    // The next map slides in.
    let next_slide = ease_out((t - 28.2) / 0.9);
    let next_card = if t > 28.2 {
        let p2 = (lerp(CARD_POS.0 + 420.0, CARD_POS.0, next_slide), lerp(CARD_POS.1 - 60.0, CARD_POS.1, next_slide));
        card(&w.next, p2, 1.0, lerp(10.0, 3.0, next_slide), 1.0, 0.0, 0.0, "b")
    } else {
        Svgr::empty()
    };

    // Found: a ring drawn round the yard, and a small label.
    let found = ramp(t, 26.9, 27.7);
    let yc = to_screen(c, w.target.yard.r.center());
    let ring_r = 128.0 * c.z;
    let circ = 2.0 * PI * ring_r;
    let ring = if t > 26.9 {
        fframes::svgr!(
            <circle cx={yc.0} cy={yc.1} r={ring_r} fill="none" stroke="#ffffff" stroke-width="2"
                stroke-dasharray={format!("{circ} {circ}")} stroke-dashoffset={circ * (1.0 - found)}
                transform={format!("rotate(-90 {} {})", yc.0, yc.1)} />
        )
    } else {
        Svgr::empty()
    };

    // UI chrome.
    let ui_o = ramp(t, 5.2, 6.0);
    let lat = 31.0 + (-c.y + 4000.0) / 111_000.0 * 3.0;
    let lon = 75.0 + (c.x + 4000.0) / 95_000.0 * 3.0;
    let naksha = if t < 28.4 { "naksha 01 / 12" } else { "naksha 02 / 12" };
    let elapsed = (t - 5.5).max(0.0).min(21.4);
    let clock = format!("{:02}:{:04.1}", (elapsed / 60.0) as i32, elapsed % 60.0);
    let hint_o = ramp(t, 6.6, 7.2) * (1.0 - ramp(t, 11.0, 11.6));
    let miss_o = ramp(t, 15.8, 16.2) * (1.0 - ramp(t, 18.0, 18.4));
    let found_o = ramp(t, 27.4, 27.9);
    let ret_o = ui_o * (1.0 - ramp(t, 24.2, 24.8)) + ramp(t, 15.4, 15.6) * 0.0;
    let ret_gap = 34.0 + 6.0 * (1.0 - ramp(t, 14.2, 15.4)) * ramp(t, 12.0, 13.0) - 8.0 * ramp(t, 22.2, 23.2);

    fframes::svgr!(
        <svg xmlns="http://www.w3.org/2000/svg" viewBox={format!("0 0 {WIDTH} {HEIGHT}")} width={WIDTH} height={HEIGHT}>
            <rect width={WIDTH} height={HEIGHT} fill={ASPHALT} />
            <g transform={land_matrix(c)}>
                {land}
                <path d={w.roads.as_str()} fill="none" stroke={ROAD_EARTH} stroke-width={ROAD_W} />
                <path d={w.road_lines.as_str()} fill="none" stroke={WOODGRAIN} stroke-width="1.6" />
            </g>
            <g transform={solid_matrix(c)}>
                <g opacity={SHADOW_ALPHA}>{shadows}</g>
                {solids}
            </g>
            {ring}
            <path d={mist} fill={MIST} fill-opacity="0.85" />
            {main_card}
            {next_card}
            <g opacity={title_o}>
                <path d={title_cells().as_str()} fill={BLACK_STALLION} fill-opacity="0.55" transform={format!("translate({} {})", CX - tw / 2.0 + TITLE_CELL, CY - 9.0 * TITLE_CELL - 20.0 + TITLE_CELL)} />
                <path d={title_cells().as_str()} fill="#ffffff" transform={title_tf} />
            </g>
            {label(CX, CY + 90.0, "find the village".to_string(), "middle", sub_o)}
            {reticle(ret_o, ret_gap)}
            {label(96.0, 96.0, naksha.to_string(), "start", ui_o)}
            {label(96.0, 136.0, format!("time {clock}"), "start", ui_o)}
            {label(96.0, 984.0, format!("{lat:.4}N  {lon:.4}E  x{:.2}", c.z), "start", ui_o)}
            {label(984.0, 984.0, format!("mist {:>3.0}%", cover * 100.0 / FILL_CAP), "end", ui_o)}
            {label(CARD_POS.0, 452.0, "find this place".to_string(), "middle", hint_o)}
            {label(CX, CY + 78.0, "not this one".to_string(), "middle", miss_o)}
            {label(yc.0, yc.1 + ring_r + 40.0, format!("found  {clock}"), "middle", found_o)}
        </svg>
    )
}

// ---------------------------------------------------------------- scenes

macro_rules! scene {
    ($name:ident, $label:literal, $secs:expr) => {
        #[derive(Debug)]
        pub struct $name;
        impl Scene for $name {
            fn duration(&self) -> Duration<'_> {
                Duration::Seconds($secs)
            }
            fn name(&self) -> &'static str {
                $label
            }
            fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
                draw(frame.global_index as f32 / FPS)
            }
        }
    };
}
scene!(Title, "Title", 5.0);
scene!(MapIn, "MapIn", 7.0);
scene!(Search, "Search", 12.0);
scene!(Found, "Found", 6.0);

pub struct PindDaNakshaVideo<'a> {
    pub media: &'a PindDaNakshaMedia,
}

impl<'a> PindDaNakshaVideo<'a> {
    pub fn new(media: &'a PindDaNakshaMedia, _title: &str) -> Self {
        let _ = world();
        Self { media }
    }
}

impl std::fmt::Debug for PindDaNakshaVideo<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("PindDaNakshaVideo").finish()
    }
}

impl Video for PindDaNakshaVideo<'_> {
    const FPS: usize = 30;
    const WIDTH: usize = WIDTH;
    const HEIGHT: usize = HEIGHT;
    const BACKGROUND_COLOR: Color = Color::BLACK;

    fn duration(&self) -> Duration<'_> {
        Duration::Auto
    }

    fn audio(&self) -> AudioMap<'_> {
        AudioMap::none()
    }

    fn define_scenes(&self) -> Scenes<'_> {
        Scenes::from(vec![&Title as &dyn Scene, &MapIn, &Search, &Found])
    }

    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        ctx.render_scenes(&frame)
    }
}
