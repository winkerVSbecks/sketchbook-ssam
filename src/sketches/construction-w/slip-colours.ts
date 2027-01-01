import Random from 'canvas-sketch-util/random';
import { formatHex } from 'culori';
import { rybHsl2rgb } from 'rybitten';
import { cubes } from 'rybitten/cubes';
import { contrastOf, cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import type { Block, Paint } from './slip-system';

type Paints = Record<Paint, string>;

export interface Scheme {
  /** The bars are cut down to this. */
  ground: string;
  paints: Paints;
  /** The twins' own paints, when they differ. */
  twins?: Paints;
  /** The one in the middle is its own twin, so it can need a paint of its own. */
  spine?: string;
}

/** Measured from a photo of the painting. */
const W_12: Scheme = {
  ground: '#f0efe7',
  paints: { light: '#b7b0aa', slate: '#857c81', black: '#4a3e42', red: '#fa1f01' },
};

/** Contrast with the ground, near the painting's own: light, then slate with red, then black. */
const CONTRAST: Record<Paint, number> = { light: 1.7, slate: 3.6, black: 10, red: 3.4 };

/** A ground tinted with one hue, and paints mixed against it by hue, contrast and chroma. */
function mixer(groundHue: number, ground: Ground) {
  const options = { ground, gamut: 'srgb', saturation: 0.8, count: 1, shuffle: false } as const;
  const on = (hue: number) => {
    Random.setSeed('slip-colours'); // the ground's tint is drawn at random; keep it put
    return cuspPalette({ ...options, hue: ((hue % 360) + 360) % 360 });
  };
  const { bg } = on(groundHue);
  return {
    ground: bg.hex,
    mix(hue: number, contrast: number, chroma = 1) {
      const off = (c: typeof bg.color) => Math.abs(contrastOf(c, bg.color) - contrast);
      const nearest = on(hue).ramps[0].reduce((a, b) => (off(b) < off(a) ? b : a));
      return formatHex({ ...nearest, c: nearest.c * chroma })!;
    },
  };
}

const at = (paint: Paint) => CONTRAST[paint];

/** A hue for each paint, spread round the wheel, keeping the painting's order of lightness. */
function ring(hue: number, ground: Ground): Scheme {
  const { ground: paper, mix } = mixer(hue, ground);
  return {
    ground: paper,
    paints: {
      light: mix(hue, at('light')),
      slate: mix(hue + 216, at('slate')),
      black: mix(hue + 288, at('black'), 0.8),
      red: mix(hue + 72, at('red')),
    },
  };
}

/** The greys become one hue, and red its opposite. */
function oneHue(hue: number): Scheme {
  const { ground, mix } = mixer(hue, 'light');
  return {
    ground,
    paints: {
      light: mix(hue, at('light')),
      slate: mix(hue, at('slate')),
      black: mix(hue, at('black')),
      red: mix(hue + 180, at('red')),
    },
  };
}

/** Turned half way round, every shape meets itself again in the opposite hue. */
function opposites(hue: number): Scheme {
  const { ground, mix } = mixer(hue, 'light');
  const side = (h: number): Paints => ({
    light: mix(h, at('light')),
    slate: mix(h, at('slate')),
    black: mix(h, at('black')),
    red: mix(h + 50, at('red')),
  });
  return { ground, paints: side(hue), twins: side(hue + 180), spine: mix(hue, 1.35, 0.15) };
}

/** Itten's wheel through rybitten, as in this folder's numbered sketches. */
function itten(hue: number): Scheme {
  const { cube } = cubes.get('itten')!;
  const mix = (h: number, s: number, l: number) => {
    const [r, g, b] = rybHsl2rgb([(hue + h) % 360, s, l], { cube });
    return formatHex({ mode: 'rgb', r, g, b })!;
  };
  return {
    ground: mix(0, 0.9, 0.97),
    paints: {
      light: mix(60, 0.9, 0.72),
      slate: mix(180, 0.8, 0.55),
      black: mix(240, 0.8, 0.28),
      red: mix(0, 0.9, 0.5),
    },
  };
}

/** `hue` is where a scheme starts on the wheel. The ones without are fixed. */
export const SCHEMES: Record<string, { hue?: number; mix: (hue: number) => Scheme }> = {
  'W 12': { mix: () => W_12 },
  primaries: {
    mix: () => ({
      ground: '#ffffff',
      paints: { light: '#f5c400', slate: '#1f4fa3', black: '#1a1a1a', red: '#e0261b' },
    }),
  },
  'red ground': {
    mix: () => ({
      ground: W_12.paints.red,
      paints: { light: '#f0efe7', slate: '#b7b0aa', black: '#4a3e42', red: '#f7a8b8' },
    }),
  },
  itten: { hue: 0, mix: itten },
  'one hue': { hue: 200, mix: oneHue },
  'cusp light': { hue: 313, mix: (hue) => ring(hue, 'light') },
  'cusp dark': { hue: 270, mix: (hue) => ring(hue, 'dark') },
  opposites: { hue: 330, mix: opposites },
};

export const paintOf = (scheme: Scheme, block: Block, index: number) => {
  if (index === 0) return scheme.spine ?? scheme.paints[block.paint];
  return (index % 2 === 0 && scheme.twins ? scheme.twins : scheme.paints)[block.paint];
};
