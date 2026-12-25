/**
 * The light in ./pointillist: what comes through the screen, the room it lands in, and the flat
 * pigments that have to add up to both.
 *
 * Not a sketch: it exports no `sketch`, so the gallery and archive skip it.
 */
import { clamp, lerp } from 'canvas-sketch-util/math';
import { converter, formatCss } from 'culori';
import { cusp } from 'cusphanger';
import { oklchP3 } from 'nutelch';
import type { Vec2 } from './screen';

export type RGB = [number, number, number];
export interface Pigment {
  css: string;
  rgb: RGB;
}

/** Colour at a point of the wall: x from the centre, y up from the floor, in canvas widths. */
type Sky = (x: number, y: number) => RGB;

export interface Light {
  /** What the dots are made of. No other colour reaches the canvas, except the ground. */
  pigments: Pigment[];
  /** 0 always takes the closest pigment; higher lets in more strays and complements. */
  shimmer: number;
  /**
   * How much larger the brightest dots are than the darkest. Swollen dots close over the ground,
   * so the light is not dimmed by the dark between them.
   */
  swell: number;
  /** Shows between the dots. */
  ground: Pigment;
  /** Behind the screen. */
  sky: Sky;
  /** What each opening throws on the floor; the sky's own colour when omitted. */
  beam?: Sky;
  /** Width of the sun, which softens the light the further it falls. */
  blur: number;
  /** The sides of the openings, where the sun rakes across the stone. Omit for a flat screen. */
  reveal?: RGB;
  /** Where the glare over the bars is centred. */
  sun: Vec2;
  stone: RGB;
  /** The stone in the head of the arch. */
  crown: RGB;
  rim: RGB;
  wall: RGB;
  floor: RGB;
  /** Share of the sky's light that reaches the floor; lower on a floor already bright. */
  strength: number;
  /** Leaks over the bars and bounces off the floor. */
  glow: RGB;
  /** Hangs on the wall around the window. */
  halo: RGB;
}

const toP3 = converter('p3');
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Linear P3, where averaging colours is the same as averaging light. */
function linear(l: number, c: number, h: number): RGB {
  const { r, g, b } = toP3({ mode: 'oklch', l, c, h });
  return [decode(clamp(r, 0, 1)), decode(clamp(g, 0, 1)), decode(clamp(b, 0, 1))];
}

export const mix = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

const tint = (l: number, c: number, h: number): Pigment => ({
  css: formatCss({ mode: 'oklch', l, c, h }) as string,
  rgb: linear(l, c, h),
});

/** A hue at the most colourful point P3 has for it, or at a share of that lightness. */
function pigment(hue: number, shade = 1): Pigment {
  const { l, c } = cusp(hue, oklchP3);
  return tint(l * shade, c * shade, hue);
}

/** Where `t` falls among colours placed along a line. */
function along(stops: [number, RGB][], t: number): RGB {
  const at = clamp(t, stops[0][0], stops[stops.length - 1][0]);
  const i = Math.max(1, stops.findIndex(([stop]) => at <= stop));
  const [from, a] = stops[i - 1];
  const [to, b] = stops[i];
  return mix(a, b, (at - from) / (to - from));
}

/** The middle of the screen. */
const MIDDLE: Vec2 = [0, 0.3175];

/** Colours in rings, from the middle of the screen (0) outwards (1). */
const rings =
  (stops: [number, RGB][]): Sky =>
  (x, y) =>
    along(stops, Math.hypot(x * 1.15, y - MIDDLE[1]) / 0.35);

/** A low sun in a blue room. */
const dusk: Light = {
  pigments: [
    tint(0.96, 0.07, 98), // pale lemon and pale blue, for where the light is strongest
    tint(0.84, 0.1, 235),
    pigment(100), // lemon
    pigment(76), // amber
    pigment(52), // orange
    pigment(32), // vermilion
    pigment(8, 0.95), // rose
    pigment(305, 0.9), // violet
    pigment(264), // ultramarine
    pigment(245), // azure
    pigment(215), // turquoise
    // The same hues in shadow. The warm ones keep the dark from being a flat blue.
    pigment(262, 0.72),
    pigment(290, 0.58),
    pigment(264, 0.5),
    pigment(215, 0.45),
    pigment(20, 0.5),
    pigment(45, 0.62),
  ],
  ground: tint(0.15, 0.05, 270),
  shimmer: 0.2,
  swell: 0,
  sun: MIDDLE,
  blur: 0.011,
  sky: rings([
    [0, linear(0.93, 0.13, 97)],
    [0.2, linear(0.88, 0.17, 88)],
    [0.38, linear(0.78, 0.17, 62)],
    [0.56, linear(0.66, 0.19, 35)],
    [0.72, linear(0.58, 0.16, 0)],
    [0.86, linear(0.55, 0.17, 285)],
    [1, linear(0.6, 0.16, 250)],
  ]),
  stone: linear(0.26, 0.12, 268),
  crown: mix(linear(0.26, 0.12, 268), linear(0.42, 0.19, 263), 0.7),
  rim: linear(0.42, 0.19, 263),
  wall: linear(0.28, 0.1, 272),
  floor: linear(0.3, 0.09, 262),
  strength: 0.92,
  glow: linear(0.7, 0.19, 40),
  halo: linear(0.55, 0.17, 285),
};

/** Midday on a pale wall: the shade is lilac and sky blue, the screen cobalt. */
const noon: Light = {
  pigments: [
    tint(0.97, 0.05, 95),
    tint(0.92, 0.12, 98),
    tint(0.86, 0.15, 82),
    tint(0.78, 0.15, 55),
    tint(0.75, 0.14, 15),
    tint(0.86, 0.07, 350),
    tint(0.85, 0.07, 300),
    tint(0.87, 0.07, 235),
    tint(0.88, 0.09, 180),
    tint(0.72, 0.13, 240),
    tint(0.66, 0.15, 285),
    pigment(262, 0.95),
    pigment(268, 0.7),
    pigment(300, 0.65),
    pigment(195, 0.7),
  ],
  ground: tint(0.95, 0.025, 85),
  shimmer: 0.2,
  swell: 0,
  sun: MIDDLE,
  blur: 0.011,
  sky: rings([
    [0, linear(0.97, 0.07, 97)],
    [0.25, linear(0.92, 0.12, 92)],
    [0.5, linear(0.85, 0.12, 65)],
    [0.72, linear(0.82, 0.09, 15)],
    [1, linear(0.8, 0.09, 230)],
  ]),
  stone: linear(0.44, 0.17, 266),
  crown: linear(0.44, 0.17, 266),
  rim: linear(0.55, 0.16, 262),
  wall: linear(0.82, 0.055, 290),
  floor: linear(0.63, 0.1, 255),
  strength: 0.7,
  glow: linear(0.75, 0.15, 50),
  halo: linear(0.85, 0.12, 80),
};

/** A cold moon in a red room, the evening's colours turned inside out. */
const moon: Light = {
  pigments: [
    tint(0.97, 0.03, 200),
    tint(0.88, 0.1, 205),
    pigment(195), // turquoise
    pigment(225),
    pigment(250),
    pigment(268),
    pigment(300, 0.9),
    pigment(60), // complements, for the edges
    pigment(30),
    pigment(12, 0.8),
    // The red room.
    pigment(28, 0.66),
    pigment(15, 0.52),
    pigment(45, 0.52),
    pigment(350, 0.45),
    pigment(300, 0.5),
    pigment(25, 0.38),
  ],
  ground: tint(0.16, 0.055, 20),
  shimmer: 0.2,
  swell: 0,
  sun: MIDDLE,
  blur: 0.011,
  sky: rings([
    [0, linear(0.95, 0.04, 200)],
    [0.25, linear(0.87, 0.1, 205)],
    [0.5, linear(0.74, 0.13, 230)],
    [0.75, linear(0.58, 0.18, 258)],
    [1, linear(0.5, 0.2, 290)],
  ]),
  stone: linear(0.27, 0.1, 20),
  crown: linear(0.27, 0.1, 20),
  rim: linear(0.5, 0.19, 30),
  wall: linear(0.34, 0.12, 25),
  floor: linear(0.32, 0.1, 15),
  strength: 0.92,
  glow: linear(0.6, 0.14, 250),
  halo: linear(0.6, 0.2, 40),
};

/** Light through wet leaves, with the pinks that green asks for. */
const monsoon: Light = {
  pigments: [
    tint(0.96, 0.09, 110),
    pigment(118), // lime
    tint(0.76, 0.19, 143),
    tint(0.72, 0.16, 160),
    pigment(182),
    pigment(210),
    pigment(100),
    pigment(350), // pink
    pigment(18),
    pigment(325, 0.85),
    // In shadow: aubergine, bottle green, wine.
    pigment(330, 0.6),
    pigment(310, 0.5),
    pigment(165, 0.45),
    pigment(195, 0.5),
    pigment(350, 0.45),
    pigment(290, 0.42),
  ],
  ground: tint(0.16, 0.05, 325),
  shimmer: 0.2,
  swell: 0,
  sun: MIDDLE,
  blur: 0.011,
  sky: rings([
    [0, linear(0.95, 0.12, 108)],
    [0.25, linear(0.89, 0.2, 120)],
    [0.5, linear(0.78, 0.2, 145)],
    [0.72, linear(0.68, 0.13, 175)],
    [0.88, linear(0.6, 0.11, 215)],
    [1, linear(0.62, 0.2, 350)],
  ]),
  stone: linear(0.25, 0.09, 320),
  crown: linear(0.25, 0.09, 320),
  rim: linear(0.47, 0.19, 345),
  wall: linear(0.29, 0.1, 325),
  floor: linear(0.28, 0.07, 300),
  strength: 0.92,
  glow: linear(0.7, 0.17, 150),
  halo: linear(0.6, 0.2, 350),
};

/** Behind one of the stars of the sixfold screen. */
const SETTING: Vec2 = [0.0783, 0.182];

/** Dust turns the low sky orange and the high sky pink, before it cools to a grey mauve. */
export const haze: [number, RGB][] = [
  [0.03, linear(0.5, 0.1, 18)],
  [0.08, linear(0.62, 0.14, 26)],
  [0.1, linear(0.75, 0.165, 42)],
  [0.16, linear(0.83, 0.155, 60)],
  [0.25, linear(0.84, 0.135, 48)],
  [0.35, linear(0.83, 0.12, 20)],
  [0.47, linear(0.78, 0.12, 2)],
  [0.6, linear(0.69, 0.095, 330)],
];

export const disc = linear(0.97, 0.05, 88);
export const aureole = linear(0.93, 0.12, 78);
export const lowBeam = linear(0.9, 0.135, 74);
export const highBeam = linear(0.82, 0.15, 48);

/**
 * Sunset through dust, seen from inside a sandstone room. The pigments are earths rather than
 * primaries. Contrast comes from lightness: the stone is nearly black against the sky, and its
 * pigments sit close together, so the shade stays quiet while the light shimmers.
 */
const sunset: Light = {
  pigments: [
    tint(0.98, 0.03, 92), // cream
    tint(0.94, 0.07, 82), // apricot
    tint(0.9, 0.14, 92), // turmeric
    tint(0.87, 0.12, 70), // marigold
    tint(0.85, 0.1, 42), // peach
    tint(0.78, 0.15, 54), // orange
    tint(0.69, 0.16, 38), // burnt orange
    tint(0.82, 0.11, 24), // salmon
    tint(0.73, 0.13, 8), // rose
    tint(0.88, 0.065, 8), // pale pink
    tint(0.68, 0.09, 325), // mauve
    tint(0.72, 0.05, 275), // blue grey
    // Sandstone, from where the sun grazes it down to deep shade.
    tint(0.56, 0.12, 38),
    tint(0.45, 0.095, 32),
    tint(0.42, 0.06, 335),
    tint(0.33, 0.07, 28),
    tint(0.3, 0.045, 50),
    tint(0.25, 0.05, 345),
    tint(0.21, 0.045, 290),
    tint(0.18, 0.04, 20),
    tint(0.15, 0.035, 40),
    tint(0.13, 0.03, 330),
  ],
  ground: tint(0.09, 0.02, 20),
  shimmer: 0.6,
  swell: 0.38,
  sun: SETTING,
  blur: 0.0055,
  sky: (x, y) => {
    const away = Math.hypot(x - SETTING[0], y - SETTING[1]);
    if (away < 0.034) return disc;
    const glow = Math.exp(-((away / 0.1) ** 2)) * 0.6;
    return mix(along(haze, y), aureole, y > 0.09 ? glow : glow * 0.35);
  },
  beam: (_, y) => mix(lowBeam, highBeam, clamp(y / 0.6, 0, 1)),
  reveal: linear(0.52, 0.14, 40),
  stone: linear(0.13, 0.025, 20),
  crown: linear(0.13, 0.025, 10),
  rim: linear(0.24, 0.05, 32),
  wall: linear(0.16, 0.03, 20),
  floor: linear(0.15, 0.028, 25),
  strength: 1,
  glow: linear(0.52, 0.12, 40),
  halo: linear(0.56, 0.12, 38),
};

export const lights = { sunset, dusk, noon, moon, monsoon };
