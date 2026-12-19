//! The farming year: a ~31 s mock trailer for a seasonal farming game set in the
//! world of `src/sketches/punjab-fields`, redrawn from scratch (no code shared).
//!
//! Beats (one scene each, all drawing the same land on one clock):
//! 1. Winter: four owned plots of bare earth beside a farmstead, "Rabi · winter".
//! 2. Sowing: a cursor draws a route, the red tractor drives it row by row, earth
//!    turns to wheat and mustard as the day counter ticks.
//! 3. Spring: the wheat ripens and the player harvests to stubble; the camera pulls
//!    out and the land around farms itself on its own clock.
//! 4. Monsoon: "Kharif · monsoon", the canal fills, water spreads through gaps in
//!    the banks, the paddies turn bright green and mist rolls in.
//! 5. The year at a glance, then the title.
#![allow(dead_code)]

mod draw;
mod font;
mod palette;
mod world;

use draw::{Cam, View, camera, hairline, land, text};
use fframes::{AudioMap, Color, Duration, FFramesContext, Frame, Scene, Scenes, Svgr, Video, include_media_dir};
use palette::*;
use std::fmt::Write;
use std::sync::OnceLock;
use world::*;

include_media_dir!(pub struct FarmingYearMedia, "media");

pub const WIDTH: usize = 1080;
pub const HEIGHT: usize = 1080;

static WORLD: OnceLock<World> = OnceLock::new();
fn world() -> &'static World {
    WORLD.get_or_init(World::new)
}

const NAMES: [&str; 5] = ["Winter", "Sowing", "Spring", "Monsoon", "Year"];

#[derive(Debug)]
pub struct Beat {
    idx: usize,
}

impl Scene for Beat {
    fn name(&self) -> &'static str {
        NAMES[self.idx]
    }
    fn duration(&self) -> Duration<'_> {
        Duration::Seconds(BEATS[self.idx + 1] - BEATS[self.idx])
    }
    fn render_frame<'a>(&'a self, frame: Frame, _ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        let t = BEATS[self.idx] + frame.seconds();
        render_at(t)
    }
}

pub struct FarmingYearVideo<'a> {
    pub media: &'a FarmingYearMedia,
    beats: [Beat; 5],
}

impl<'a> FarmingYearVideo<'a> {
    pub fn new(media: &'a FarmingYearMedia, _title: &str) -> Self {
        let _ = world();
        Self { media, beats: [Beat { idx: 0 }, Beat { idx: 1 }, Beat { idx: 2 }, Beat { idx: 3 }, Beat { idx: 4 }] }
    }
}

impl std::fmt::Debug for FarmingYearVideo<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FarmingYearVideo").finish()
    }
}

impl Video for FarmingYearVideo<'_> {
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
        Scenes::from(self.beats.iter().map(|b| b as &dyn Scene).collect::<Vec<_>>())
    }
    fn render_frame<'a>(&'a self, frame: Frame, ctx: &FFramesContext<'a, '_>) -> Svgr<'a> {
        fframes::svgr!(
            <svg xmlns="http://www.w3.org/2000/svg" width={WIDTH} height={HEIGHT}>
                {ctx.render_scenes(&frame)}
            </svg>
        )
    }
}

// --- layout constants ----------------------------------------------------------

const M: f32 = 64.0;
const RIGHT: f32 = 1080.0 - 64.0;
const BAR_Y: f32 = 1004.0;
const MONTHS: [(&str, f32); 12] = [
    ("N", 30.0), ("D", 31.0), ("J", 31.0), ("F", 28.0), ("M", 31.0), ("A", 30.0),
    ("M", 31.0), ("J", 30.0), ("J", 31.0), ("A", 31.0), ("S", 30.0), ("O", 31.0),
];
const MONTH_NAMES: [&str; 12] = ["NOV", "DEC", "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT"];

fn smooth(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

fn date(d: f32) -> String {
    let mut left = d.max(0.0);
    for (i, (_, n)) in MONTHS.iter().enumerate() {
        if left < *n || i == 11 {
            return format!("{} {:02}", MONTH_NAMES[i], (left as u32 + 1).min(*n as u32));
        }
        left -= n;
    }
    String::new()
}

/// Letters of `s` written on one by one from `start`, a step every 30 ms.
fn typed(s: &str, start: f32, t: f32) -> String {
    let n = (((t - start) / 0.03).floor().max(0.0)) as usize;
    s.chars().take(n).collect()
}

fn bar_x(d: f32) -> f32 {
    M + (RIGHT - M) * (d / 365.0).clamp(0.0, 1.0)
}

// --- a frame ---------------------------------------------------------------------

pub fn render_at<'a>(t: f32) -> Svgr<'a> {
    let w = world();
    let mut out: Vec<Svgr<'a>> = Vec::new();
    out.push(fframes::svgr!(<rect width="1080" height="1080" fill={ASPHALT} />));
    let cam = camera(t);
    land(w, t, &cam, View::FULL, &mut out, true);

    if t < BEATS[4] {
        game_layer(w, t, &cam, &mut out);
        hud(t, &mut out);
    } else {
        finale(w, t, &mut out);
    }
    fframes::svgr!(<g>{out}</g>)
}

/// Selection brackets on the owned plots, the sowing route, the pointer.
fn game_layer<'a>(w: &World, t: f32, cam: &Cam, out: &mut Vec<Svgr<'a>>) {
    // Corner brackets: each owned plot's four corners, appearing one plot at a time.
    let mut d = String::new();
    for (k, &pi) in w.owned.iter().enumerate() {
        if t < 1.0 + k as f32 * 0.12 {
            continue;
        }
        let p = &w.plots[pi];
        let arm = 10.0;
        let (x0, x1, a0, a1) = (p.x0 - 1.0, p.x1 + 1.0, p.a0 - 1.0, p.a1 + 1.0);
        for (cx, cy, sx, sy) in [(x0, a0, 1.0, 1.0), (x1, a0, -1.0, 1.0), (x1, a1, -1.0, -1.0), (x0, a1, 1.0, -1.0)] {
            let a = cam.s(cx + sx * arm, cy);
            let b = cam.s(cx, cy);
            let c = cam.s(cx, cy + sy * arm);
            let _ = write!(d, "M{:.1} {:.1}L{:.1} {:.1}L{:.1} {:.1}", a.0, a.1, b.0, b.1, c.0, c.1);
        }
        // A click outlines the plot whole for a moment.
        let clicks: [(f32, usize); 9] = [(4.35, 0), (14.35, 0), (14.5, 1), (14.65, 2), (14.8, 3), (20.3, 0), (20.6, 1), (-1.0, 0), (-1.0, 0)];
        if clicks.iter().any(|&(at, kk)| kk == k && t >= at && t < at + 0.3) {
            let q = [cam.s(x0, a0), cam.s(x1, a0), cam.s(x1, a1), cam.s(x0, a1)];
            let _ = write!(d, "M{:.1} {:.1}L{:.1} {:.1}L{:.1} {:.1}L{:.1} {:.1}Z", q[0].0, q[0].1, q[1].0, q[1].1, q[2].0, q[2].1, q[3].0, q[3].1);
        }
    }
    let fade = 1.0 - smooth(19.0, 19.6, t) * (1.0 - smooth(20.0, 20.4, t)).max(0.0);
    let fade = if t < 19.0 || t > 20.4 { 1.0 } else { fade };
    hairline(out, d, 2.0, 0.9 * fade);

    // The sowing route: drawn on by the pointer, then eaten by the tractor.
    let route = &w.routes[0];
    let draw_start = 5.2;
    let draw_end = 6.6;
    if t >= draw_start && t < route.t1 {
        let len = route.length();
        let head = len * smooth(draw_start, draw_end, t).powf(0.9);
        let tail = len * route.progress(t);
        if head > tail + 1.0 {
            let mut d = String::new();
            let n = 240;
            for i in 0..=n {
                let s = tail + (head - tail) * i as f32 / n as f32;
                let ((u, v), _) = route.at_length(s);
                let (x, y) = cam.s(u, v);
                let _ = write!(d, "{}{:.1} {:.1}", if i == 0 { 'M' } else { 'L' }, x, y);
            }
            hairline(out, d, 2.5, 1.0);
        }
    }

    // The pointer.
    let ptr = pointer(w, t, cam);
    if let Some((x, y, pressed)) = ptr {
        draw::arrow(out, x, y, pressed);
    }
}

/// Where the pointer is, if shown, and whether it is pressed.
fn pointer(w: &World, t: f32, cam: &Cam) -> Option<(f32, f32, bool)> {
    let plot_mid = |k: usize| {
        let p = &w.plots[w.owned[k]];
        let (u, v) = p.land((p.x0 + p.x1) / 2.0, (p.a0 + p.a1) / 2.0);
        cam.s(u, v)
    };
    let lerp = |a: (f32, f32), b: (f32, f32), f: f32| (a.0 + (b.0 - a.0) * f, a.1 + (b.1 - a.1) * f);
    let off = (980.0, 900.0);
    if (2.6..5.2).contains(&t) {
        let f = smooth(2.6, 4.2, t);
        return Some((lerp(off, plot_mid(0), f).0, lerp(off, plot_mid(0), f).1, (4.3..4.55).contains(&t)));
    }
    if (5.2..7.4).contains(&t) {
        let route = &w.routes[0];
        if t < 6.6 {
            let s = route.length() * smooth(5.2, 6.6, t).powf(0.9);
            let ((u, v), _) = route.at_length(s);
            let p = cam.s(u, v);
            return Some((p.0, p.1, true));
        }
        let ((u, v), _) = route.at_length(route.length());
        let p = lerp(cam.s(u, v), off, smooth(6.6, 7.4, t));
        return Some((p.0, p.1, false));
    }
    if (13.9..15.2).contains(&t) {
        let stops = [(14.35, 0), (14.5, 1), (14.65, 2), (14.8, 3)];
        let mut p = lerp(off, plot_mid(0), smooth(13.9, 14.3, t));
        for w2 in stops.windows(2) {
            if t >= w2[0].0 {
                p = lerp(plot_mid(w2[0].1), plot_mid(w2[1].1), smooth(w2[0].0 + 0.05, w2[1].0 - 0.02, t));
            }
        }
        if t >= 14.85 {
            p = lerp(plot_mid(3), off, smooth(14.85, 15.2, t));
        }
        let pressed = stops.iter().any(|&(at, _)| t >= at - 0.02 && t < at + 0.1);
        return Some((p.0, p.1, pressed));
    }
    if (19.9..21.4).contains(&t) {
        let gap_a = cam.s(70.0, -94.0);
        let gap_b = cam.s(290.0, -94.0);
        let mut p = lerp(off, gap_a, smooth(19.9, 20.25, t));
        if t >= 20.35 {
            p = lerp(gap_a, gap_b, smooth(20.35, 20.58, t));
        }
        if t >= 20.7 {
            p = lerp(gap_b, off, smooth(20.7, 21.4, t));
        }
        let pressed = (20.25..20.4).contains(&t) || (20.58..20.72).contains(&t);
        return Some((p.0, p.1, pressed));
    }
    None
}

/// Season, date, hint, plots and grain, and the year bar.
fn hud<'a>(t: f32, out: &mut Vec<Svgr<'a>>) {
    let d = day(t);
    plate(out, M - 20.0, M - 20.0, 718.0, M + 142.0);
    plate(out, RIGHT - 254.0, M - 20.0, RIGHT + 20.0, M + 78.0);
    plate(out, M - 20.0, BAR_Y - 42.0, RIGHT + 20.0, BAR_Y + 40.0);
    let (season, since) = if t < BEATS[2] {
        ("RABI · WINTER", 0.3)
    } else if t < BEATS[3] {
        ("RABI · SPRING", BEATS[2])
    } else {
        ("KHARIF · MONSOON", BEATS[3])
    };
    text(out, &typed(season, since, t), M, M, 5.0, 1.0);
    hairline(out, format!("M{M} {}H{}", M + 52.0, M + 360.0), 1.0, 0.5);
    text(out, &format!("DAY {:03} · {}", d.floor() as u32 + 1, date(d)), M, M + 68.0, 3.0, 1.0);

    let hints: [(f32, f32, &str); 8] = [
        (1.4, 5.0, "YOUR LAND · 4 PLOTS"),
        (5.0, 6.8, "> DRAG A SOWING ROUTE"),
        (6.8, 14.0, "SOWING · WHEAT + MUSTARD"),
        (14.0, 15.2, "> TAP THE RIPE PLOTS"),
        (15.2, 20.0, "THE NEIGHBOURS KEEP THEIR OWN CLOCK"),
        (20.0, 21.2, "> CUT THE BANKS"),
        (21.2, 27.5, "CANAL WATER · PADDY"),
        (99.0, 99.0, ""),
    ];
    for (a, b, h) in hints {
        if t >= a && t < b {
            text(out, &typed(h, a, t), M, M + 100.0, 3.0, 0.75);
        }
    }

    // Right column: plots and grain in store.
    let grain = 2480.0 * smooth(HARVEST_ROUTE.0, HARVEST_ROUTE.1, t);
    let grain = ((grain / 10.0).round() * 10.0) as u32;
    let lines = [format!("PLOTS {}", 4), format!("GRAIN {:04} KG", grain)];
    for (i, l) in lines.iter().enumerate() {
        let w = font::width(l, 3.0);
        text(out, l, RIGHT - w, M + 4.0 + i as f32 * 32.0, 3.0, if i == 1 && grain == 0 { 0.55 } else { 0.9 });
    }

    year_bar(d, out, 1.0);
}

/// A dark backing under the chrome, so the white reads over any field.
fn plate<'a>(out: &mut Vec<Svgr<'a>>, x0: f32, y0: f32, x1: f32, y1: f32) {
    let (w, h) = (x1 - x0, y1 - y0);
    out.push(fframes::svgr!(<rect x={x0} y={y0} width={w} height={h} fill={BLACK_STALLION} opacity="0.5" />));
}

fn year_bar<'a>(d: f32, out: &mut Vec<Svgr<'a>>, opacity: f32) {
    let mut ticks = format!("M{M} {BAR_Y}H{RIGHT}");
    let mut acc = 0.0;
    for (i, (_, n)) in MONTHS.iter().enumerate() {
        let x = bar_x(acc).round();
        let _ = write!(ticks, "M{x} {}V{}", BAR_Y - 5.0, BAR_Y + 5.0);
        let _ = i;
        acc += n;
    }
    let _ = write!(ticks, "M{RIGHT} {}V{}", BAR_Y - 5.0, BAR_Y + 5.0);
    hairline(out, ticks, 1.0, 0.55 * opacity);
    // Seasons over the bar: rabi Nov-Apr, kharif Jun-Oct.
    text(out, "RABI", bar_x(0.0), BAR_Y - 26.0, 2.0, 0.7 * opacity);
    text(out, "KHARIF", bar_x(212.0), BAR_Y - 26.0, 2.0, 0.7 * opacity);
    let mut acc = 0.0;
    for (m, n) in MONTHS {
        text(out, m, (bar_x(acc + n / 2.0) - 5.0).round(), BAR_Y + 12.0, 2.0, 0.6 * opacity);
        acc += n;
    }
    // Elapsed part of the year, thicker, and the marker.
    let x = bar_x(d).round();
    hairline(out, format!("M{M} {BAR_Y}H{x}"), 3.0, opacity);
    let mut sq = String::new();
    let _ = write!(sq, "M{} {}h8v8h-8z", x - 4.0, BAR_Y - 4.0);
    out.push(fframes::svgr!(<path d={sq} fill={UI} opacity={opacity} />));
}

/// The year at a glance (four moments of the owned plots), then the title.
fn finale<'a>(w: &World, t: f32, out: &mut Vec<Svgr<'a>>) {
    if t < TITLE_AT {
        out.push(fframes::svgr!(<rect width="1080" height="1080" fill={BLACK_STALLION} opacity="0.82" />));
        text(out, "ONE YEAR · FOUR PLOTS", M, M, 5.0, 1.0);
        let panels: [(f32, &str); 4] = [(2.0, "NOV · BARE EARTH"), (13.8, "FEB · WHEAT + MUSTARD"), (18.6, "APR · STUBBLE"), (27.2, "AUG · PADDY")];
        let (pw, ph) = (440.0, 340.0);
        for (i, (pt, label)) in panels.iter().enumerate() {
            if t < BEATS[4] + 0.1 + i as f32 * 0.14 {
                continue;
            }
            let x0 = if i % 2 == 0 { M + 16.0 } else { 1080.0 - M - 16.0 - pw };
            let y0 = 150.0 + (i / 2) as f32 * (ph + 92.0);
            let cam = Cam { cu: 168.0, cv: 0.0, z: 1.16, ox: x0 + pw / 2.0, oy: y0 + ph / 2.0 };
            let view = View { x0, y0, x1: x0 + pw, y1: y0 + ph };
            let mut inner: Vec<Svgr<'a>> = Vec::new();
            inner.push(fframes::svgr!(<rect x={x0} y={y0} width={pw} height={ph} fill={ASPHALT} />));
            land(w, *pt, &cam, view, &mut inner, false);
            let id = format!("panel{i}");
            let url = format!("url(#{id})");
            out.push(fframes::svgr!(
                <g>
                    <defs><clipPath id={id}><rect x={x0} y={y0} width={pw} height={ph} /></clipPath></defs>
                    <g clip-path={url}>{inner}</g>
                </g>
            ));
            hairline(out, format!("M{x0} {y0}H{}V{}H{x0}Z", x0 + pw, y0 + ph), 1.5, 0.9);
            text(out, label, x0, y0 + ph + 16.0, 3.0, 0.9);
        }
        year_bar(365.0, out, 0.8);
    } else {
        out.push(fframes::svgr!(<rect width="1080" height="1080" fill={BLACK_STALLION} opacity="0.5" />));
        let o = smooth(TITLE_AT + 0.05, TITLE_AT + 0.7, t);
        let title = "THE FARMING YEAR";
        let s = 9.0;
        let tw = font::width(title, s);
        text(out, title, ((1080.0 - tw) / 2.0).round(), 470.0, s, o);
        let sub = "A GAME OF SEASONS ON THE PUNJAB PLAIN";
        let o2 = smooth(TITLE_AT + 0.45, TITLE_AT + 1.0, t);
        let sw = font::width(sub, 3.0);
        hairline(out, format!("M{} 560H{}", (540.0 - tw / 2.0).round(), (540.0 + tw / 2.0).round()), 1.0, 0.6 * o2);
        text(out, sub, ((1080.0 - sw) / 2.0).round(), 584.0, 3.0, 0.9 * o2);
    }
}

pub use draw::SIZE;
