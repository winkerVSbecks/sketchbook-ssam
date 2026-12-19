//! The land the trailer shows, built once: a tilted lattice of plots cut by laneways,
//! a main road with a canal along it, a farmstead with four owned plots beside it,
//! and every plot's calendar. Nothing here knows about pixels; `draw.rs` does.
//!
//! Land coordinates are units on the lattice: `u` runs along the main road, `v`
//! across it. A plot's lines run along its longer side ("along", `x`), slots of
//! `SLOT` units stacked across it (`a`).
use crate::palette::*;

/// Width of one line's slot across a plot, and the length of one cell along it.
pub const SLOT: f32 = 4.0;
pub const CELL: f32 = 4.0;
/// The slots a tractor covers in one pass.
pub const PASS_SLOTS: usize = 8;

/// Beat boundaries in seconds: winter, sowing, spring, monsoon, the year + title.
pub const BEATS: [f32; 6] = [0.0, 5.0, 14.0, 20.0, 27.5, 31.5];
pub const TITLE_AT: f32 = 29.6;

/// Video seconds to days of the farming year (day 0 is 1 November). The cut into
/// the monsoon skips May and early June, from the harvest straight to the rains.
const DAY_KEYS: [(f32, f32); 7] = [(0.0, 0.0), (5.0, 6.0), (14.0, 118.0), (20.0, 190.0), (20.0001, 232.0), (27.5, 300.0), (31.5, 365.0)];

pub fn day(t: f32) -> f32 {
    let t = t.clamp(0.0, 31.5);
    for w in DAY_KEYS.windows(2) {
        let ((t0, d0), (t1, d1)) = (w[0], w[1]);
        if t <= t1 {
            return d0 + (t - t0) / (t1 - t0) * (d1 - d0);
        }
    }
    365.0
}

// --- events of the owned plots, in seconds ---
pub const SOW_ROUTE: (f32, f32) = (6.8, 11.6);
pub const HARVEST_ROUTE: (f32, f32) = (15.0, 17.8);
pub const RIPEN_AT: f32 = 14.2;
/// The canal fills from the west; it reaches the owned plots' gaps about here.
pub const CANAL_FILL: f32 = 20.15;
pub const CANAL_SPEED: f32 = 2600.0;
pub const GAP_OPEN: [f32; 2] = [20.7, 21.0];
/// Owned water spreads this many units a day (Manhattan distance from the gap).
const OWNED_FLOW: f32 = 14.0;
const GROW_OWNED: f32 = 28.0;
const GROW_NEIGHBOUR: f32 = 45.0;

pub const BOUND: f32 = 1400.0;
pub const ROAD: (f32, f32) = (-128.0, -112.0);
pub const CANAL: (f32, f32) = (-106.0, -96.0);
pub const COMPOUND: [f32; 4] = [-100.0, -50.0, 0.0, 40.0];
pub const YARD_PARK: (f32, f32) = (-20.0, 68.0);

#[derive(Clone, Copy, PartialEq)]
pub enum Crop {
    Wheat,
    Mustard,
    Fallow,
    Perennial(usize),
    Yard,
}

#[derive(Clone)]
pub struct Plot {
    /// Along range and across range, in land units.
    pub x0: f32,
    pub x1: f32,
    pub a0: f32,
    pub a1: f32,
    pub along_u: bool,
    pub crop: Crop,
    pub seed: u32,
    /// Index among the owned plots (A, B, C, D), if owned.
    pub owned: Option<usize>,
    pub sow_d: f32,
    pub ripen_d: f32,
    pub harvest_d: f32,
    /// Kharif: flooded paddy, or a dry crop sown on `ksow_d`.
    pub paddy: bool,
    pub ksow_d: f32,
    pub flood_d: f32,
    /// Where the water comes in, local (x, a), and how fast it spreads.
    pub gap: (f32, f32),
    pub flow: f32,
    /// Routes that sow and harvest this plot line by line (index into `World::routes`).
    pub sow_route: Option<usize>,
    pub harvest_route: Option<usize>,
}

impl Plot {
    pub fn slots(&self) -> usize {
        ((self.a1 - self.a0) / SLOT).floor().max(1.0) as usize
    }
    /// Across coordinate where slot 0 starts (leftover split evenly at both edges).
    pub fn slot_origin(&self) -> f32 {
        let n = self.slots() as f32;
        self.a0 + ((self.a1 - self.a0) - n * SLOT) / 2.0
    }
    pub fn land(&self, x: f32, a: f32) -> (f32, f32) {
        if self.along_u { (x, a) } else { (a, x) }
    }
    pub fn uniform_until(&self) -> bool {
        self.owned.is_none() && self.sow_route.is_none() && self.harvest_route.is_none()
    }
}

pub struct Pass {
    pub plot: usize,
    pub slot0: usize,
    pub slot1: usize,
    pub xs: f32,
    pub xe: f32,
    /// Arc length at the start of the pass.
    pub s0: f32,
}

pub struct Route {
    pub pts: Vec<(f32, f32)>,
    pub cum: Vec<f32>,
    pub t0: f32,
    pub t1: f32,
    pub passes: Vec<Pass>,
}

impl Route {
    pub fn length(&self) -> f32 {
        *self.cum.last().unwrap_or(&1.0)
    }
    /// Seconds at which the tractor is over (slot, x) of `plot`, if a pass covers it.
    pub fn time_at(&self, plot: usize, slot: usize, x: f32) -> Option<f32> {
        let p = self.passes.iter().find(|p| p.plot == plot && slot >= p.slot0 && slot < p.slot1)?;
        let s = p.s0 + (x - p.xs).abs();
        Some(self.t0 + s / self.length() * (self.t1 - self.t0))
    }
    /// Point and heading (radians, land frame) at arc length `s`.
    pub fn at_length(&self, s: f32) -> ((f32, f32), f32) {
        let s = s.clamp(0.0, self.length());
        for i in 1..self.pts.len() {
            if s <= self.cum[i] || i == self.pts.len() - 1 {
                let (a, b) = (self.pts[i - 1], self.pts[i]);
                let seg = (self.cum[i] - self.cum[i - 1]).max(1e-3);
                let f = ((s - self.cum[i - 1]) / seg).clamp(0.0, 1.0);
                let heading = (b.1 - a.1).atan2(b.0 - a.0);
                return ((a.0 + (b.0 - a.0) * f, a.1 + (b.1 - a.1) * f), heading);
            }
        }
        (self.pts[0], 0.0)
    }
    pub fn progress(&self, t: f32) -> f32 {
        ((t - self.t0) / (self.t1 - self.t0)).clamp(0.0, 1.0)
    }
}

#[derive(Clone, Copy)]
pub enum TreeKind {
    Tree,
    Straw,
    Bush,
    Hay,
}

pub struct Tree {
    pub u: f32,
    pub v: f32,
    pub kind: TreeKind,
    pub size: f32,
}

pub struct World {
    pub plots: Vec<Plot>,
    pub routes: Vec<Route>,
    pub trees: Vec<Tree>,
    /// (u0, u1) of the vertical laneways and (v0, v1) of the horizontal ones.
    pub lanes_u: Vec<(f32, f32)>,
    pub lanes_v: Vec<(f32, f32)>,
    /// The four owned plots, in plot indices (A, B, C, D).
    pub owned: [usize; 4],
    /// NPC routes (indices into `routes`) and their plots.
    pub npc: Vec<usize>,
}

// --- deterministic hashing ---
pub fn hash(a: u32, b: u32) -> u32 {
    let mut x = a.wrapping_mul(0x9E37_79B1) ^ b.wrapping_mul(0x85EB_CA77);
    x ^= x >> 15;
    x = x.wrapping_mul(0x2C1B_3C6D);
    x ^= x >> 12;
    x = x.wrapping_mul(0x297A_2D39);
    x ^= x >> 15;
    x
}
pub fn unit(a: u32, b: u32) -> f32 {
    (hash(a, b) >> 8) as f32 / (1u32 << 24) as f32
}

struct Rng(u32);
impl Rng {
    fn next(&mut self) -> f32 {
        self.0 = hash(self.0, 0x1234_5677);
        (self.0 >> 8) as f32 / (1u32 << 24) as f32
    }
    fn range(&mut self, a: f32, b: f32) -> f32 {
        a + (b - a) * self.next()
    }
}

const LANES_U: [f32; 6] = [-1000.0, -560.0, -131.0, 341.0, 760.0, 1180.0];
const LANES_V: [f32; 5] = [-880.0, -460.0, 109.0, 470.0, 880.0];
const LANE_HALF: f32 = 5.0;
const BUND: f32 = 3.0;

impl World {
    pub fn new() -> Self {
        let mut rng = Rng(7);
        let mut plots = Vec::new();

        // Macro blocks between the laneways and the main road (with its canal).
        let mut us = vec![-BOUND];
        for u in LANES_U {
            us.push(u - LANE_HALF);
            us.push(u + LANE_HALF);
        }
        us.push(BOUND);
        let mut vs = vec![-BOUND];
        let mut vlines: Vec<(f32, f32)> = LANES_V.iter().map(|v| (v - LANE_HALF, v + LANE_HALF)).collect();
        vlines.push((ROAD.0 - 4.0, CANAL.1 + 4.0));
        vlines.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        for (a, b) in &vlines {
            vs.push(*a);
            vs.push(*b);
        }
        vs.push(BOUND);

        for i in (0..us.len()).step_by(2) {
            for j in (0..vs.len()).step_by(2) {
                let (u0, u1, v0, v1) = (us[i], us[i + 1], vs[j], vs[j + 1]);
                if u0 < 0.0 && u1 > 0.0 && v0 < 0.0 && v1 > 0.0 {
                    continue; // the farm's own block, laid by hand below
                }
                subdivide(&mut plots, &mut rng, u0, v0, u1, v1, 0);
            }
        }

        // The farm block: u[-126, 336], v[-92, 104].
        // The farmstead's yard, packed earth along v.
        plots.push(Plot { x0: -92.0, x1: 104.0 - BUND, a0: -126.0 + BUND, a1: 24.0 - BUND, along_u: false, crop: Crop::Yard, seed: 991, ..blank() });
        let owned_rects = [
            (30.0, 177.0, -92.0, 0.0, Crop::Wheat),   // A
            (183.0, 330.0, -92.0, 0.0, Crop::Mustard), // B
            (183.0, 330.0, 6.0, 98.0, Crop::Wheat),    // C
            (30.0, 177.0, 6.0, 98.0, Crop::Mustard),   // D
        ];
        let mut owned = [0usize; 4];
        for (k, (x0, x1, a0, a1, crop)) in owned_rects.into_iter().enumerate() {
            owned[k] = plots.len();
            plots.push(Plot { x0, x1, a0, a1, along_u: true, crop, seed: 500 + k as u32, owned: Some(k), paddy: true, flow: OWNED_FLOW, ..blank() });
        }

        // Neighbour calendars.
        for (idx, p) in plots.iter_mut().enumerate() {
            if p.owned.is_some() || p.crop == Crop::Yard {
                continue;
            }
            let mut r = Rng(hash(idx as u32, 77));
            let pick = r.next();
            p.seed = hash(idx as u32, 3);
            p.crop = if pick < 0.5 {
                Crop::Wheat
            } else if pick < 0.64 {
                Crop::Mustard
            } else if pick < 0.86 {
                Crop::Perennial((r.next() * 6.0) as usize % 6)
            } else {
                Crop::Fallow
            };
            match p.crop {
                Crop::Wheat => {
                    p.sow_d = r.range(-15.0, 50.0);
                    p.ripen_d = r.range(126.0, 150.0);
                    p.harvest_d = p.ripen_d + r.range(5.0, 22.0);
                }
                Crop::Mustard => {
                    p.sow_d = r.range(-25.0, 20.0);
                    p.harvest_d = r.range(118.0, 160.0);
                    p.ripen_d = p.harvest_d;
                }
                _ => {
                    p.sow_d = 1e6;
                    p.ripen_d = 1e6;
                    p.harvest_d = 1e6;
                }
            }
            p.paddy = r.next() < 0.7;
            p.flood_d = r.range(233.0, 262.0);
            p.ksow_d = r.range(236.0, 268.0);
            let len = p.x1 - p.x0;
            let wid = p.a1 - p.a0;
            p.gap = if r.next() < 0.5 { (p.x0 + len * r.range(0.1, 0.9), p.a0) } else { (p.x0, p.a0 + wid * r.range(0.1, 0.9)) };
            p.flow = r.range(4.5, 7.0);
        }

        // Owned water: A and B from the canal, D from A, C from B, through gaps in the banks.
        let flood_a = day(GAP_OPEN[0]);
        let flood_b = day(GAP_OPEN[1]);
        let arrive = |d: f32, from: (f32, f32), to: (f32, f32)| d + ((from.0 - to.0).abs() + (from.1 - to.1).abs()) / OWNED_FLOW;
        let gap_a = (70.0, -92.0);
        let gap_b = (290.0, -92.0);
        let gap_d = (110.0, 6.0);
        let gap_c = (220.0, 6.0);
        let set = |p: &mut Plot, d: f32, g: (f32, f32)| {
            p.flood_d = d;
            p.gap = g;
        };
        set(&mut plots[owned[0]], flood_a, gap_a);
        set(&mut plots[owned[1]], flood_b, gap_b);
        set(&mut plots[owned[3]], arrive(flood_a, gap_a, (110.0, 0.0)), gap_d);
        set(&mut plots[owned[2]], arrive(flood_b, gap_b, (220.0, 0.0)), gap_c);

        let mut routes = Vec::new();
        let order = [owned[0], owned[1], owned[2], owned[3]];
        let sow = build_route(&plots, &order, YARD_PARK, None, SOW_ROUTE);
        let sow_end = *sow.pts.last().unwrap();
        routes.push(sow);
        let harvest = build_route(&plots, &[owned[3], owned[2], owned[1], owned[0]], sow_end, Some(YARD_PARK), HARVEST_ROUTE);
        routes.push(harvest);
        for &o in &owned {
            plots[o].sow_route = Some(0);
            plots[o].harvest_route = Some(1);
        }

        // Two neighbours harvest their wheat with their own tractors while the camera is out.
        let mut npc = Vec::new();
        for (target, window) in [((-330.0, -300.0), (15.4, 18.9)), ((560.0, 280.0), (16.0, 19.6)), ((-420.0, 260.0), (15.8, 19.3))] {
            let best = plots
                .iter()
                .enumerate()
                .filter(|(_, p)| p.owned.is_none() && p.crop == Crop::Wheat)
                .filter(|(_, p)| (p.x1 - p.x0) * (p.a1 - p.a0) > 9000.0)
                .min_by(|(_, a), (_, b)| {
                    let da = dist(centre(a), target);
                    let db = dist(centre(b), target);
                    da.partial_cmp(&db).unwrap()
                })
                .map(|(i, _)| i);
            if let Some(i) = best {
                let start = plots[i].land(plots[i].x0, plots[i].a0 - 6.0);
                let route = build_route(&plots, &[i], start, None, window);
                plots[i].harvest_route = Some(routes.len());
                plots[i].ripen_d = plots[i].ripen_d.min(day(window.0) - 6.0);
                npc.push(routes.len());
                routes.push(route);
            }
        }

        let trees = plant_trees(&mut rng);
        World {
            plots,
            routes,
            trees,
            lanes_u: LANES_U.iter().map(|u| (u - LANE_HALF, u + LANE_HALF)).collect(),
            lanes_v: LANES_V.iter().map(|v| (v - LANE_HALF, v + LANE_HALF)).collect(),
            owned,
            npc,
        }
    }

    /// How (slot, x) of plot `pi` looks on day `d` at video time `t`.
    pub fn look(&self, pi: usize, slot: usize, x: f32, t: f32) -> Look {
        let p = &self.plots[pi];
        let d = day(t);
        let j = unit(p.seed, slot as u32);
        let alt = (j < 0.5) as usize;
        let (gx, ga) = p.gap;
        let a = p.slot_origin() + (slot as f32 + 0.5) * SLOT;
        match p.crop {
            Crop::Yard => return YARD,
            Crop::Perennial(k) => return if alt == 1 { PERENNIAL[k] } else { PERENNIAL_ALT[k] },
            _ => {}
        }
        // Kharif, latest first.
        let flood = p.flood_d + ((x - gx).abs() + (a - ga).abs()) / p.flow;
        if p.paddy && d >= flood {
            let (wait, grow) = if p.owned.is_some() { (6.0, 7.0) } else { (12.0, 12.0) };
            let plant = flood + wait + j * wait * 0.8;
            return if d < plant {
                FLOOD
            } else if d < plant + grow {
                PADDY_YOUNG
            } else {
                let dot = unit(hash(p.seed, slot as u32), (x / CELL) as u32) < 0.05;
                PADDY[dot as usize]
            };
        }
        if !p.paddy && d >= p.ksow_d + j * 8.0 {
            let g = (d - p.ksow_d) / GROW_NEIGHBOUR;
            return grow(g + (j - 0.5) * 0.2, WHEAT[alt]);
        }
        let event = |route: Option<usize>, fallback: f32| -> f32 {
            match route.and_then(|r| self.routes[r].time_at(pi, slot, x)) {
                Some(t) => day(t),
                None => fallback,
            }
        };
        let harvest = event(p.harvest_route, p.harvest_d + (slot as f32 / p.slots() as f32) * 6.0);
        if d >= harvest {
            return STUBBLE[alt];
        }
        let ripen = if p.owned.is_some() { day(RIPEN_AT + j * 0.7) } else { p.ripen_d + j * 6.0 };
        if p.crop == Crop::Wheat && d >= ripen {
            return RIPE[alt];
        }
        if p.crop == Crop::Fallow {
            return FALLOW[alt];
        }
        let sow = event(p.sow_route, p.sow_d + j * 4.0);
        if d < sow {
            return EARTH[alt];
        }
        let grow_days = if p.owned.is_some() { GROW_OWNED } else { GROW_NEIGHBOUR };
        let g = (d - sow) / grow_days + (j - 0.5) * 0.25;
        let mature = if p.crop == Crop::Mustard { MUSTARD[alt] } else { WHEAT[alt] };
        grow(g, mature)
    }

    /// Whether a plot can be drawn one look per slot at time `t` (no front crosses it).
    pub fn uniform_at(&self, pi: usize, t: f32) -> bool {
        let p = &self.plots[pi];
        if !p.uniform_until() {
            return false;
        }
        let d = day(t);
        let span = ((p.x1 - p.x0) + (p.a1 - p.a0)) / p.flow;
        !(p.paddy && d >= p.flood_d - 1.0 && d <= p.flood_d + span + 1.0)
    }
}

fn grow(g: f32, mature: Look) -> Look {
    if g < 0.15 {
        FURROW
    } else if g < 0.4 {
        SPROUT
    } else if g < 0.72 {
        YOUNG[(g * 100.0) as usize % 2]
    } else {
        mature
    }
}

fn blank() -> Plot {
    Plot {
        x0: 0.0,
        x1: 1.0,
        a0: 0.0,
        a1: 1.0,
        along_u: true,
        crop: Crop::Fallow,
        seed: 0,
        owned: None,
        sow_d: 1e6,
        ripen_d: 1e6,
        harvest_d: 1e6,
        paddy: false,
        ksow_d: 1e6,
        flood_d: 1e6,
        gap: (0.0, 0.0),
        flow: 6.0,
        sow_route: None,
        harvest_route: None,
    }
}

fn centre(p: &Plot) -> (f32, f32) {
    p.land((p.x0 + p.x1) / 2.0, (p.a0 + p.a1) / 2.0)
}
fn dist(a: (f32, f32), b: (f32, f32)) -> f32 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}
fn snap(x: f32) -> f32 {
    (x / SLOT).round() * SLOT
}

/// Splits a macro block into plots, the longer side first, until they are field sized.
fn subdivide(plots: &mut Vec<Plot>, rng: &mut Rng, u0: f32, v0: f32, u1: f32, v1: f32, depth: u32) {
    let (w, h) = (u1 - u0, v1 - v0);
    let target = rng.range(7000.0, 24000.0);
    if (w * h < target && depth > 1) || w.min(h) < 46.0 || depth > 9 {
        let (x0, x1, a0, a1, along_u) = if w >= h {
            (u0 + BUND, u1 - BUND, v0 + BUND, v1 - BUND, true)
        } else {
            (v0 + BUND, v1 - BUND, u0 + BUND, u1 - BUND, false)
        };
        if x1 - x0 > 8.0 && a1 - a0 > 8.0 {
            plots.push(Plot { x0, x1, a0, a1, along_u, ..blank() });
        }
        return;
    }
    let split_u = if w > h * 1.6 { true } else if h > w * 1.6 { false } else { rng.next() < 0.5 };
    let f = rng.range(0.3, 0.7);
    if split_u {
        let m = snap(u0 + w * f);
        subdivide(plots, rng, u0, v0, m, v1, depth + 1);
        subdivide(plots, rng, m, v0, u1, v1, depth + 1);
    } else {
        let m = snap(v0 + h * f);
        subdivide(plots, rng, u0, v0, u1, m, depth + 1);
        subdivide(plots, rng, u0, m, u1, v1, depth + 1);
    }
}

/// Snakes a tractor through `order`'s plots, `PASS_SLOTS` lines a pass, from `start`.
fn build_route(plots: &[Plot], order: &[usize], start: (f32, f32), end: Option<(f32, f32)>, window: (f32, f32)) -> Route {
    let mut pts = vec![start];
    let mut pass_starts: Vec<(usize, usize, usize, f32, f32, usize)> = Vec::new();
    for &pi in order {
        let p = &plots[pi];
        let n = p.slots();
        let passes = n.div_ceil(PASS_SLOTS);
        let o = p.slot_origin();
        let last = *pts.last().unwrap();
        // Pick the corner nearest to where the tractor is.
        let mut best = (f32::MAX, false, false);
        for fwd in [true, false] {
            for up in [true, false] {
                let x = if fwd { p.x0 } else { p.x1 };
                let k = if up { 0 } else { passes - 1 };
                let a = o + ((k * PASS_SLOTS) as f32 + ((k + 1) * PASS_SLOTS).min(n) as f32) / 2.0 * SLOT;
                let dd = dist(p.land(x, a), last);
                if dd < best.0 {
                    best = (dd, fwd, up);
                }
            }
        }
        let (_, mut fwd, up) = best;
        for step in 0..passes {
            let k = if up { step } else { passes - 1 - step };
            let s0 = k * PASS_SLOTS;
            let s1 = ((k + 1) * PASS_SLOTS).min(n);
            let a = o + (s0 + s1) as f32 / 2.0 * SLOT;
            let (xs, xe) = if fwd { (p.x0, p.x1) } else { (p.x1, p.x0) };
            pts.push(p.land(xs, a));
            pass_starts.push((pi, s0, s1, xs, xe, pts.len() - 1));
            pts.push(p.land(xe, a));
            fwd = !fwd;
        }
    }
    if let Some(e) = end {
        pts.push(e);
    }
    let mut cum = vec![0.0];
    for i in 1..pts.len() {
        cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
    }
    let passes = pass_starts
        .into_iter()
        .map(|(plot, slot0, slot1, xs, xe, idx)| Pass { plot, slot0, slot1, xs, xe, s0: cum[idx] })
        .collect();
    Route { pts, cum, t0: window.0, t1: window.1, passes }
}

fn plant_trees(rng: &mut Rng) -> Vec<Tree> {
    let mut trees = Vec::new();
    let [cu0, cv0, cu1, cv1] = COMPOUND;
    // A ring round the compound, open at the gate on its south side.
    let ring = 12.0;
    let mut s = 0.0;
    let per = 2.0 * ((cu1 - cu0) + (cv1 - cv0) + 4.0 * ring);
    while s < per {
        let (w, h) = (cu1 - cu0 + 2.0 * ring, cv1 - cv0 + 2.0 * ring);
        let (u, v) = if s < w {
            (cu0 - ring + s, cv0 - ring)
        } else if s < w + h {
            (cu1 + ring, cv0 - ring + (s - w))
        } else if s < 2.0 * w + h {
            (cu1 + ring - (s - w - h), cv1 + ring)
        } else {
            (cu0 - ring, cv1 + ring - (s - 2.0 * w - h))
        };
        let gate = v > cv1 && (u - (cu0 + cu1) / 2.0).abs() < 16.0;
        if !gate {
            let kind = if rng.next() < 0.18 { TreeKind::Straw } else { TreeKind::Tree };
            trees.push(Tree { u: u + rng.range(-2.0, 2.0), v: v + rng.range(-2.0, 2.0), kind, size: rng.range(0.85, 1.2) });
        }
        s += rng.range(13.0, 19.0);
    }
    // Hay mounds and bushes in the yard.
    for (u, v) in [(8.0, -30.0), (10.0, -12.0), (-112.0, 70.0)] {
        trees.push(Tree { u, v, kind: TreeKind::Hay, size: 1.0 });
    }
    for (u, v) in [(-114.0, -70.0), (14.0, 84.0), (-60.0, 88.0)] {
        trees.push(Tree { u, v, kind: TreeKind::Bush, size: 1.0 });
    }
    // Along the main road, on its north verge.
    let mut u = -BOUND;
    while u < BOUND {
        if rng.next() < 0.62 {
            let kind = if rng.next() < 0.15 { TreeKind::Straw } else { TreeKind::Tree };
            trees.push(Tree { u, v: ROAD.0 - 8.0 + rng.range(-2.0, 2.0), kind, size: rng.range(0.9, 1.25) });
        }
        u += rng.range(26.0, 44.0);
    }
    // Sparser along the laneways.
    for lu in LANES_U {
        let mut v = -BOUND;
        while v < BOUND {
            if rng.next() < 0.33 && !(v > ROAD.0 - 10.0 && v < CANAL.1 + 10.0) {
                let kind = if rng.next() < 0.3 { TreeKind::Bush } else { TreeKind::Tree };
                trees.push(Tree { u: lu + rng.range(-1.0, 1.0), v, kind, size: rng.range(0.8, 1.15) });
            }
            v += rng.range(30.0, 60.0);
        }
    }
    for lv in LANES_V {
        let mut u = -BOUND;
        while u < BOUND {
            if rng.next() < 0.3 {
                let kind = if rng.next() < 0.3 { TreeKind::Bush } else { TreeKind::Tree };
                trees.push(Tree { u, v: lv + rng.range(-1.0, 1.0), kind, size: rng.range(0.8, 1.15) });
            }
            u += rng.range(30.0, 60.0);
        }
    }
    trees
}
