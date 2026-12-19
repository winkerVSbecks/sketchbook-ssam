//! Turns the world at a moment into SVG: the land through a tilted camera, cube
//! trees and boxes with hard shadows, pixel mist, and the quiet game chrome.
//!
//! Everything is computed in screen space here and emitted as a few `<path>`s per
//! colour, so a frame holds tens of elements rather than thousands of rects.
use crate::font;
use crate::palette::*;
use crate::world::*;
use fframes::Svgr;
use std::fmt::Write;

pub const SIZE: f32 = 1080.0;
/// The lattice's tilt on screen.
const THETA: f32 = 0.28;
/// Screen pixels per block edge (and per level of height) at zoom 1.
const BLOCK: f32 = 2.8;
const SHADOW_ANGLE: f32 = 75.0 * std::f32::consts::PI / 180.0;
const SHADOW_SLOPE: f32 = 1.5;

type P = (f32, f32);

#[derive(Clone, Copy)]
pub struct Cam {
    pub cu: f32,
    pub cv: f32,
    pub z: f32,
    pub ox: f32,
    pub oy: f32,
}

impl Cam {
    pub fn s(&self, u: f32, v: f32) -> P {
        let (du, dv) = (u - self.cu, v - self.cv);
        let (sn, c) = THETA.sin_cos();
        (self.ox + self.z * (c * du - sn * dv), self.oy + self.z * (sn * du + c * dv))
    }
    pub fn inv(&self, x: f32, y: f32) -> P {
        let (dx, dy) = ((x - self.ox) / self.z, (y - self.oy) / self.z);
        let (sn, c) = THETA.sin_cos();
        (self.cu + c * dx + sn * dy, self.cv - sn * dx + c * dy)
    }
}

/// Paths gathered by fill colour, in first-use order.
#[derive(Default)]
pub struct Ink {
    layers: Vec<(&'static str, String)>,
}

impl Ink {
    fn d(&mut self, c: &'static str) -> &mut String {
        let i = match self.layers.iter().position(|(k, _)| *k == c) {
            Some(i) => i,
            None => {
                self.layers.push((c, String::new()));
                self.layers.len() - 1
            }
        };
        &mut self.layers[i].1
    }
    fn poly(&mut self, c: &'static str, pts: &[P]) {
        poly(self.d(c), pts);
    }
    fn emit<'a>(self, out: &mut Vec<Svgr<'a>>, opacity: f32) {
        for (c, d) in self.layers {
            if !d.is_empty() {
                out.push(fframes::svgr!(<path d={d} fill={c} opacity={opacity} />));
            }
        }
    }
}

fn poly(d: &mut String, pts: &[P]) {
    for (i, (x, y)) in pts.iter().enumerate() {
        let _ = write!(d, "{}{:.1} {:.1}", if i == 0 { 'M' } else { 'L' }, x, y);
    }
    d.push('Z');
}

fn smooth(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

// --- camera ---------------------------------------------------------------

const CAM_KEYS: [(f32, f32, f32, f32); 10] = [
    (0.0, 92.0, 8.0, 1.95),
    (5.0, 104.0, 4.0, 1.78),
    (14.0, 106.0, 2.0, 1.66),
    (15.4, 106.0, 2.0, 1.66),
    (19.4, 110.0, -40.0, 0.62),
    (20.0, 110.0, -40.0, 0.62),
    (22.0, 150.0, -40.0, 1.22),
    (27.5, 160.0, -34.0, 1.34),
    (27.5001, 105.0, -40.0, 0.8),
    (31.5, 110.0, -40.0, 0.86),
];

pub fn camera(t: f32) -> Cam {
    let mut c = CAM_KEYS[0];
    for w in CAM_KEYS.windows(2) {
        let (a, b) = (w[0], w[1]);
        if t >= a.0 && t <= b.0 {
            let f = smooth(a.0, b.0, t);
            c = (t, a.1 + (b.1 - a.1) * f, a.2 + (b.2 - a.2) * f, a.3 + (b.3 - a.3) * f);
            break;
        }
        if t > b.0 {
            c = b;
        }
    }
    Cam { cu: c.1, cv: c.2, z: c.3, ox: SIZE / 2.0, oy: SIZE / 2.0 }
}

// --- the land ---------------------------------------------------------------

/// The part of the screen being drawn: culls plots and objects outside it.
#[derive(Clone, Copy)]
pub struct View {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
}

impl View {
    pub const FULL: View = View { x0: 0.0, y0: 0.0, x1: SIZE, y1: SIZE };
    fn hits(&self, pts: &[P], pad: f32) -> bool {
        let (mut a, mut b, mut c, mut d) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for &(x, y) in pts {
            a = a.min(x);
            b = b.min(y);
            c = c.max(x);
            d = d.max(y);
        }
        c >= self.x0 - pad && a <= self.x1 + pad && d >= self.y0 - pad && b <= self.y1 + pad
    }
}

pub fn land<'a>(w: &World, t: f32, cam: &Cam, view: View, out: &mut Vec<Svgr<'a>>, mist: bool) {
    let d = day(t);
    let rect = |u0: f32, v0: f32, u1: f32, v1: f32| [cam.s(u0, v0), cam.s(u1, v0), cam.s(u1, v1), cam.s(u0, v1)];

    // Roads and the canal.
    let mut ground = Ink::default();
    let (ulo, uhi) = visible_u(cam, view);
    ground.poly(ROAD_EARTH, &rect(ulo, ROAD.0, uhi, ROAD.1));
    ground.poly(WATER_EDGE, &rect(ulo, CANAL.0, uhi, CANAL.1));
    let front = 70.0 + (t - CANAL_FILL) * CANAL_SPEED;
    ground.poly(ROAD_EARTH, &rect(ulo, CANAL.0 + 1.5, uhi, CANAL.1 - 1.5));
    if front > ulo {
        ground.poly(WATER, &rect(ulo, CANAL.0 + 1.5, front.min(uhi), CANAL.1 - 1.5));
        // Glints drift east with the flow.
        let mut u = (ulo / 12.0).floor() * 12.0;
        while u < front.min(uhi) {
            let k = (u / 12.0) as i32;
            let drift = (t * 18.0) % 12.0;
            if unit(k as u32, 5) < 0.45 {
                let v = if k % 2 == 0 { -102.4 } else { -99.6 };
                let ua = u + drift;
                let ub = (ua + 5.0).min(front);
                if ub > ua {
                    ground.poly(WATER_LINE, &rect(ua, v - 0.6, ub, v + 0.6));
                }
            }
            u += 12.0;
        }
    }
    ground.emit(out, 1.0);
    // The road's squiggle.
    let mut sq = String::new();
    let mut u = ulo;
    let mut i = 0;
    while u < uhi {
        let v = (ROAD.0 + ROAD.1) / 2.0 + if i % 2 == 0 { -3.5 } else { 3.5 } + (unit(i, 9) - 0.5) * 2.0;
        let (x, y) = cam.s(u, v);
        let _ = write!(sq, "{}{:.1} {:.1}", if i == 0 { 'M' } else { 'L' }, x, y);
        u += 7.0;
        i += 1;
    }
    let sw = (0.9 * cam.z).max(0.6);
    out.push(fframes::svgr!(<path d={sq} fill="none" stroke={WOODGRAIN} stroke-width={sw} stroke-linejoin="round" />));

    // Plots.
    let mut under = Ink::default();
    let mut lines = Ink::default();
    let mut dots = Ink::default();
    for (pi, p) in w.plots.iter().enumerate() {
        let corners = [cam.s(p.land(p.x0, p.a0).0, p.land(p.x0, p.a0).1), cam.s(p.land(p.x1, p.a0).0, p.land(p.x1, p.a0).1), cam.s(p.land(p.x1, p.a1).0, p.land(p.x1, p.a1).1), cam.s(p.land(p.x0, p.a1).0, p.land(p.x0, p.a1).1)];
        if !view.hits(&corners, 4.0) {
            continue;
        }
        let q = |x0: f32, x1: f32, a0: f32, a1: f32| {
            let c = [p.land(x0, a0), p.land(x1, a0), p.land(x1, a1), p.land(x0, a1)];
            c.map(|(u, v)| cam.s(u, v))
        };
        let n = p.slots();
        let o = p.slot_origin();
        let uniform = w.uniform_at(pi, t);
        let ncell = ((p.x1 - p.x0) / CELL).ceil() as usize;
        // Thin lines only when the camera is close enough for them to read.
        let line_w = 1.8;
        for s in 0..n {
            let a = o + s as f32 * SLOT;
            let mut runs: Vec<(f32, f32, Look, usize, usize)> = Vec::new();
            if uniform {
                runs.push((p.x0, p.x1, w.look(pi, s, (p.x0 + p.x1) / 2.0, t), 0, ncell));
            } else {
                for k in 0..ncell {
                    let xa = p.x0 + k as f32 * CELL;
                    let xb = (xa + CELL).min(p.x1);
                    let lk = w.look(pi, s, (xa + xb) / 2.0, t);
                    match runs.last_mut() {
                        Some(r) if r.2 == lk => {
                            r.1 = xb;
                            r.4 = k + 1;
                        }
                        _ => runs.push((xa, xb, lk, k, k + 1)),
                    }
                }
            }
            for (xa, xb, lk, k0, k1) in runs {
                under.poly(lk.underlay, &q(xa, xb, a - 0.3, a + SLOT + 0.3));
                let la = a + (SLOT - line_w) / 2.0;
                lines.poly(lk.line, &q(xa, xb, la, la + line_w));
                if let Some(dc) = lk.dot {
                    for k in k0..k1 {
                        let hh = hash(hash(p.seed, s as u32), k as u32);
                        if (hh & 0xff) < 100 {
                            let x = p.x0 + k as f32 * CELL + ((hh >> 8) & 3) as f32;
                            dots.poly(dc, &q(x, x + 1.8, la - 0.3, la + 1.8));
                        }
                    }
                }
            }
        }
    }
    under.emit(out, 1.0);
    lines.emit(out, 1.0);
    dots.emit(out, 1.0);

    // Gaps cut in the owned plots' banks once the water runs through them.
    let mut gaps = Ink::default();
    let gap_rects = [(64.0, -96.0, 76.0, -92.0, 0), (284.0, -96.0, 296.0, -92.0, 1), (214.0, 0.0, 226.0, 6.0, 2), (104.0, 0.0, 116.0, 6.0, 3)];
    for (u0, v0, u1, v1, k) in gap_rects {
        if d >= w.plots[w.owned[k]].flood_d {
            gaps.poly(WATER, &rect(u0, v0, u1, v1));
        }
    }
    gaps.emit(out, 1.0);

    objects(w, t, cam, view, out);
    if mist {
        draw_mist(t, cam, view, out);
    }
}

fn visible_u(cam: &Cam, view: View) -> (f32, f32) {
    let pts = [cam.inv(view.x0, view.y0), cam.inv(view.x1, view.y0), cam.inv(view.x1, view.y1), cam.inv(view.x0, view.y1)];
    let lo = pts.iter().map(|p| p.0).fold(f32::MAX, f32::min) - 60.0;
    let hi = pts.iter().map(|p| p.0).fold(f32::MIN, f32::max) + 60.0;
    (lo.max(-BOUND), hi.min(BOUND))
}

// --- boxes: trees, buildings, tractors ---------------------------------------

struct Part {
    foot: Vec<P>,
    base: f32,
    top: f32,
    tones: Tones,
}

struct Obj {
    key: f32,
    parts: Vec<Part>,
}

fn rise(level: f32, b: f32) -> P {
    (level * b / 2.0, -level * b / 2.0)
}
fn cast(level: f32, b: f32) -> P {
    let l = level * SHADOW_SLOPE * b;
    (l * SHADOW_ANGLE.cos(), l * SHADOW_ANGLE.sin())
}
fn add(p: P, o: P) -> P {
    (p.0 + o.0, p.1 + o.1)
}

fn hull(mut pts: Vec<P>) -> Vec<P> {
    pts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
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

fn objects<'a>(w: &World, t: f32, cam: &Cam, view: View, out: &mut Vec<Svgr<'a>>) {
    let b = BLOCK * cam.z;
    let mut objs: Vec<Obj> = Vec::new();
    let sq = |c: P, x0: f32, y0: f32, x1: f32, y1: f32, b: f32| vec![(c.0 + x0 * b, c.1 + y0 * b), (c.0 + x1 * b, c.1 + y0 * b), (c.0 + x1 * b, c.1 + y1 * b), (c.0 + x0 * b, c.1 + y1 * b)];

    for tr in &w.trees {
        let c = cam.s(tr.u, tr.v);
        if c.0 < view.x0 - 40.0 || c.0 > view.x1 + 20.0 || c.1 < view.y0 - 20.0 || c.1 > view.y1 + 60.0 {
            continue;
        }
        let bb = b * tr.size;
        let parts = match tr.kind {
            TreeKind::Tree | TreeKind::Straw => {
                let leaf = if matches!(tr.kind, TreeKind::Tree) { TREE } else { STRAW_TREE };
                vec![
                    Part { foot: sq(c, -0.5, -0.5, 0.5, 0.5, bb), base: 0.0, top: 2.0, tones: TRUNK },
                    Part { foot: sq(c, -1.5, -1.5, 1.5, 1.5, bb), base: 2.0, top: 4.0, tones: leaf },
                    Part { foot: sq(c, -1.0, -1.5, 1.0, 0.5, bb), base: 4.0, top: 5.0, tones: leaf },
                ]
            }
            TreeKind::Bush => vec![Part { foot: sq(c, -1.0, -1.0, 1.0, 1.0, bb), base: 0.0, top: 1.5, tones: BUSH }],
            TreeKind::Hay => vec![
                Part { foot: sq(c, -2.0, -1.5, 2.0, 1.5, bb), base: 0.0, top: 1.5, tones: HAY_MOUND },
                Part { foot: sq(c, -1.0, -1.0, 1.0, 0.5, bb), base: 1.5, top: 2.5, tones: HAY_MOUND },
            ],
        };
        objs.push(Obj { key: c.1, parts });
    }

    // The farmstead: compound walls and buildings, square to the lattice.
    let lrect = |u0: f32, v0: f32, u1: f32, v1: f32| vec![cam.s(u0, v0), cam.s(u1, v0), cam.s(u1, v1), cam.s(u0, v1)];
    let [cu0, cv0, cu1, cv1] = COMPOUND;
    let wall = 3.0;
    let gate = ((cu0 + cu1) / 2.0 - 9.0, (cu0 + cu1) / 2.0 + 9.0);
    let walls = [
        (cu0, cv0, cu1, cv0 + wall),
        (cu0, cv0, cu0 + wall, cv1),
        (cu1 - wall, cv0, cu1, cv1),
        (cu0, cv1 - wall, gate.0, cv1),
        (gate.1, cv1 - wall, cu1, cv1),
    ];
    for (u0, v0, u1, v1) in walls {
        let foot = lrect(u0, v0, u1, v1);
        let key = foot.iter().map(|p| p.1).fold(f32::MIN, f32::max);
        objs.push(Obj { key, parts: vec![Part { foot, base: 0.0, top: 1.6, tones: WALL }] });
    }
    let buildings = [
        (-94.0, -44.0, -56.0, -16.0, 4.0, PLASTER),
        (-50.0, -44.0, -8.0, -24.0, 3.4, BRICK),
        (-94.0, 6.0, -68.0, 34.0, 3.0, BRICK),
        (-30.0, 12.0, -6.0, 34.0, 2.4, PLASTER),
    ];
    for (u0, v0, u1, v1, h, tones) in buildings {
        let foot = lrect(u0, v0, u1, v1);
        let key = foot.iter().map(|p| p.1).fold(f32::MIN, f32::max) - 4.0;
        objs.push(Obj { key, parts: vec![Part { foot, base: 0.0, top: h, tones }] });
    }

    // Tractors.
    if let Some((pos, heading)) = player_tractor(w, t) {
        objs.push(tractor(cam, pos, heading));
    }
    for &r in &w.npc {
        let route = &w.routes[r];
        if t >= 14.0 && t < 20.0 {
            let (pos, h) = route.at_length(route.progress(t) * route.length());
            objs.push(tractor(cam, pos, h));
        }
    }

    objs.retain(|o| o.parts.iter().any(|p| view.hits(&p.foot, 60.0)));
    objs.sort_by(|a, b| a.key.partial_cmp(&b.key).unwrap_or(std::cmp::Ordering::Equal));

    // One shadow layer under everything that stands up.
    let mut shadow = String::new();
    for o in &objs {
        for p in &o.parts {
            let mut pts: Vec<P> = p.foot.iter().map(|&f| add(f, cast(p.base, b))).collect();
            pts.extend(p.foot.iter().map(|&f| add(f, cast(p.top, b))));
            poly(&mut shadow, &hull(pts));
        }
    }
    if !shadow.is_empty() {
        out.push(fframes::svgr!(<path d={shadow} fill={SHADOW} opacity={BLOCK_SHADOW_ALPHA} />));
    }

    let mut d = String::new();
    let mut current: Option<&'static str> = None;
    let flush = |d: &mut String, c: Option<&'static str>, out: &mut Vec<Svgr<'a>>| {
        if let Some(c) = c {
            if !d.is_empty() {
                let s = std::mem::take(d);
                out.push(fframes::svgr!(<path d={s} fill={c} />));
            }
        }
    };
    let mut paint = |c: &'static str, pts: &[P], d: &mut String, out: &mut Vec<Svgr<'a>>| {
        if current != Some(c) {
            flush(d, current, out);
            current = Some(c);
        }
        poly(d, pts);
    };
    for o in &objs {
        for p in &o.parts {
            let n = p.foot.len();
            let cx = p.foot.iter().map(|q| q.0).sum::<f32>() / n as f32;
            let cy = p.foot.iter().map(|q| q.1).sum::<f32>() / n as f32;
            let lo = rise(p.base, b);
            let hi = rise(p.top, b);
            for i in 0..n {
                let (a, c) = (p.foot[i], p.foot[(i + 1) % n]);
                let (mx, my) = ((a.0 + c.0) / 2.0 - cx, (a.1 + c.1) / 2.0 - cy);
                let (mut nx, mut ny) = (c.1 - a.1, -(c.0 - a.0));
                if nx * mx + ny * my < 0.0 {
                    nx = -nx;
                    ny = -ny;
                }
                // Sides facing down or left show; the box rises up and right.
                if -nx + ny <= 0.0 {
                    continue;
                }
                let tone = if -nx > ny { p.tones.lit } else { p.tones.shade };
                paint(tone, &[add(a, lo), add(c, lo), add(c, hi), add(a, hi)], &mut d, out);
            }
            let top: Vec<P> = p.foot.iter().map(|&f| add(f, hi)).collect();
            paint(p.tones.top, &top, &mut d, out);
        }
    }
    flush(&mut d, current, out);
}

/// Where the player's tractor is: parked in the yard, driving a route, or waiting where one ended.
pub fn player_tractor(w: &World, t: f32) -> Option<(P, f32)> {
    if t >= BEATS[4] {
        return None;
    }
    let (sow, harvest) = (&w.routes[0], &w.routes[1]);
    if t < sow.t0 {
        return Some((YARD_PARK, 0.0));
    }
    if t <= sow.t1 {
        return Some(sow.at_length(sow.progress(t) * sow.length()));
    }
    if t < harvest.t0 {
        return Some(sow.at_length(sow.length()));
    }
    if t <= harvest.t1 {
        return Some(harvest.at_length(harvest.progress(t) * harvest.length()));
    }
    Some((YARD_PARK, 0.0))
}

/// A tractor in its own frame: a red bonnet ahead, big dark rear tyres either side of
/// the seat, small front ones, and a white canopy over the rear (as `tractor-draw.ts`).
fn tractor(cam: &Cam, pos: P, heading: f32) -> Obj {
    let (s, c) = heading.sin_cos();
    // Drawn half again as large as its lattice size, so it reads at every zoom.
    let k = 1.5;
    let at = |ah: f32, sd: f32| cam.s(pos.0 + k * (ah * c - sd * s), pos.1 + k * (ah * s + sd * c));
    let bx = |a0: f32, a1: f32, s0: f32, s1: f32| vec![at(a0, s0), at(a1, s0), at(a1, s1), at(a0, s1)];
    let parts = vec![
        Part { foot: bx(-8.0, -2.0, -4.5, 4.5), base: 0.0, top: 1.8, tones: T_BODY },
        Part { foot: bx(4.0, 8.0, 3.5, 5.5), base: 0.0, top: 1.6, tones: T_TYRES },
        Part { foot: bx(4.0, 8.0, -5.5, -3.5), base: 0.0, top: 1.6, tones: T_TYRES },
        Part { foot: bx(-2.0, 10.0, -3.0, 3.0), base: 0.0, top: 2.4, tones: T_BODY },
        Part { foot: bx(-8.5, -1.5, 4.5, 8.0), base: 0.0, top: 3.0, tones: T_TYRES },
        Part { foot: bx(-8.5, -1.5, -8.0, -4.5), base: 0.0, top: 3.0, tones: T_TYRES },
        Part { foot: bx(-9.5, -0.5, -6.0, 6.0), base: 4.4, top: 5.0, tones: T_CANOPY },
    ];
    Obj { key: cam.s(pos.0, pos.1).1, parts }
}

// --- mist --------------------------------------------------------------------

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

fn value_noise(x: f32, y: f32, seed: u32) -> f32 {
    let (xi, yi) = (x.floor(), y.floor());
    let (fx, fy) = (x - xi, y - yi);
    let (sx, sy) = (fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy));
    let h = |i: f32, j: f32| unit(hash(i as i32 as u32, seed), j as i32 as u32);
    let a = h(xi, yi) + (h(xi + 1.0, yi) - h(xi, yi)) * sx;
    let b = h(xi, yi + 1.0) + (h(xi + 1.0, yi + 1.0) - h(xi, yi + 1.0)) * sx;
    a + (b - a) * sy
}

fn density(u: f32, v: f32, t: f32) -> f32 {
    let (x, y) = ((u + t * 22.0) / 230.0, (v + t * 6.0) / 170.0);
    0.55 * value_noise(x, y, 11) + 0.3 * value_noise(x * 2.3, y * 2.3, 12) + 0.15 * value_noise(x * 5.1, y * 5.1, 13)
}

/// How much of the land the mist covers: winter fog burning off at the start, the
/// monsoon's rolling in at the end of the rains, and a veil under the title.
pub fn mist_cover(t: f32) -> f32 {
    if t < 6.0 {
        0.7 * (1.0 - smooth(0.4, 4.6, t))
    } else if t < BEATS[4] {
        0.6 * smooth(23.6, 27.2, t)
    } else if t < TITLE_AT {
        0.6
    } else {
        0.5
    }
}

fn draw_mist<'a>(t: f32, cam: &Cam, view: View, out: &mut Vec<Svgr<'a>>) {
    let cover = mist_cover(t);
    if cover <= 0.001 {
        return;
    }
    let cell = 9.0;
    let level = 0.86 - 0.62 * cover;
    let cap = 0.82;
    let (cols, rows) = (((view.x1 - view.x0) / cell).ceil() as usize, ((view.y1 - view.y0) / cell).ceil() as usize);
    let mut d = String::new();
    for r in 0..rows {
        let y = view.y0 + r as f32 * cell;
        let mut run: Option<usize> = None;
        for c in 0..=cols {
            let lit = c < cols && {
                let x = view.x0 + c as f32 * cell;
                let (u, v) = cam.inv(x + cell / 2.0, y + cell / 2.0);
                let m = ((density(u, v, t) - level) / 0.16).clamp(0.0, 1.0) * cap;
                (BAYER[r % 8][c % 8] as f32 + 0.5) / 64.0 < m
            };
            match (lit, run) {
                (true, None) => run = Some(c),
                (false, Some(s)) => {
                    let x = view.x0 + s as f32 * cell;
                    let _ = write!(d, "M{} {}h{}v{}h-{}z", x, y, (c - s) as f32 * cell, cell, (c - s) as f32 * cell);
                    run = None;
                }
                _ => {}
            }
        }
    }
    if !d.is_empty() {
        out.push(fframes::svgr!(<path d={d} fill={MIST} opacity={MIST_ALPHA} />));
    }
}

// --- chrome ------------------------------------------------------------------

/// White pixel text with a hard dark shadow a cell down and right.
pub fn text<'a>(out: &mut Vec<Svgr<'a>>, s: &str, x: f32, y: f32, scale: f32, opacity: f32) {
    if s.is_empty() || opacity <= 0.0 {
        return;
    }
    let mut d = String::new();
    font::cells(&mut d, s, x, y, scale);
    let off = (scale * 0.5).max(1.0).round();
    let shadow = format!("{}", Transform(off));
    out.push(fframes::svgr!(<path d={d.clone()} fill={UI_SHADOW} opacity={0.6 * opacity} transform={shadow} />));
    out.push(fframes::svgr!(<path d={d} fill={UI} opacity={opacity} />));
}

struct Transform(f32);
impl std::fmt::Display for Transform {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "translate({} {})", self.0, self.0)
    }
}

pub fn hairline<'a>(out: &mut Vec<Svgr<'a>>, d: String, width: f32, opacity: f32) {
    out.push(fframes::svgr!(<path d={d.clone()} fill="none" stroke={UI_SHADOW} stroke-width={width} opacity={0.45 * opacity} transform="translate(1 1)" />));
    out.push(fframes::svgr!(<path d={d} fill="none" stroke={UI} stroke-width={width} opacity={opacity} />));
}

pub fn arrow<'a>(out: &mut Vec<Svgr<'a>>, x: f32, y: f32, pressed: bool) {
    let scale = if pressed { 2.6 } else { 3.0 };
    let mut d = String::new();
    font::bitmap(&mut d, &font::ARROW, x.round(), y.round(), scale);
    out.push(fframes::svgr!(<path d={d.clone()} fill={UI_SHADOW} opacity="0.7" transform="translate(3 3)" />));
    out.push(fframes::svgr!(<path d={d} fill={UI} />));
}
