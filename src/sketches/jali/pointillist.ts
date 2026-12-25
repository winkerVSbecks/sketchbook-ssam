import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { clamp, lerp } from 'canvas-sketch-util/math';
import PoissonDiskSampling from 'poisson-disk-sampling';
import { Pane } from 'tweakpane';
import { lights, mix } from './lights';
import type { Light, RGB } from './lights';
import { patterns } from './patterns';
import type { Vec2 } from './screen';
import { addWindowControls, defaultWindow, outlinePath, windowOutline } from './windows';

// Light through a jali, pointillist. There is no picture under the dots: the scene is only a
// function that says how much light of what colour reaches a point. Every dot is one of a few
// flat pigments, none of them mixed, and each takes the pigment that best repays what its
// neighbours got wrong. The colours of the scene exist only as averages, in the eye.

/**
 * A screen, the light behind it, and the distance between dots at the wall as a fraction of the
 * width. Any pattern works with any light; the finer the pattern, the smaller the dots it needs.
 */
const versions = {
  sunset: { pattern: 'sixfold', light: 'sunset', spacing: 0.0015 },
  dusk: { pattern: 'twelvefold', light: 'dusk', spacing: 0.0043 },
  noon: { pattern: 'starAndCross', light: 'noon', spacing: 0.0043 },
  moon: { pattern: 'penrose', light: 'moon', spacing: 0.0043 },
  monsoon: { pattern: 'ogee', light: 'monsoon', spacing: 0.0043 },
} satisfies Record<
  string,
  { pattern: keyof typeof patterns; light: keyof typeof lights; spacing: number }
>;

const config = {
  version: 'sunset' as keyof typeof versions,
  /** Places the dots. Empty draws a new arrangement of the same scene. */
  seed: '4',
  window: { ...defaultWindow },
  /** Dot radius, in spacings. Above 0.5 the closest dots touch. */
  radius: 0.56,
};

// World units are canvas widths at the wall: x from the centre, y up from the floor, z towards us.
const room = {
  /** Canvas height of the line where wall meets floor. */
  foot: 0.665,
  /** Eye height, and its distance from the wall. */
  eye: 0.44,
  distance: 1.05,
};
/** The screen, and the thin rim of stone that holds it. */
const opening = { half: 0.235, sill: 0.035, shoulder: 0.4, apex: 0.6, rim: 0.02 };
/** Slope of the sunlight: how far down and across it travels per unit into the room. */
const sun = { fall: 1.3, drift: 0.2 };

interface Dot {
  x: number;
  y: number;
  /** Local distance between dots, in px. */
  gap: number;
  onFloor: boolean;
}

Random.setSeed(config.seed || Random.getRandomSeed());
const seed = Random.getSeed();
console.log('seed:', seed);

const pane = new Pane() as any;
pane.containerElem_.style.zIndex = 1;

const version = versions[config.version];
const light: Light = lights[version.light];
const beam = light.beam ?? light.sky;
const { pigments, ground, sky, stone, crown, rim, wall, floor, strength, glow, halo } = light;

/** Rough perceived lightness, 0–1. */
const brightness = ([r, g, b]: RGB) => Math.sqrt(0.23 * r + 0.69 * g + 0.08 * b);
const add = (a: RGB, b: RGB, k = 1): RGB => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** The opening, in world units. */
const windowPath = () => {
  const { half, sill, shoulder, apex } = opening;
  const height = apex - sill;
  // The room's window is squatter than the others', and so is its pointed arch.
  const pointed = {
    spring: (shoulder - sill) / height,
    bend: (lerp(shoulder, apex, 0.5) - sill) / height,
  };
  return outlinePath(
    windowOutline(config.window, half * 2, height, pointed).map(([x, y]): Vec2 => [x, y + sill]),
  );
};

/** Rasterise the screen: red is open, green is anywhere inside the rim, blue is stone within it. */
function pierce(): (x: number, y: number) => [open: number, slab: number, inside: number] {
  const size = 1600;
  const span = 0.8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.scale(size / span, size / span);
  context.translate(span / 2, 0.08);

  const path = windowPath();
  // Half of the stroke falls outside the opening: that is the rim.
  context.strokeStyle = '#0f0';
  context.lineWidth = opening.rim * 2;
  context.lineJoin = 'miter';
  context.stroke(path);
  context.fillStyle = '#ff0';
  context.fill(path);
  context.clip(path);
  const height = opening.apex - opening.sill;
  context.translate(0, opening.sill + height / 2);
  const { bars, solids, thickness } = patterns[version.pattern](opening.half * 2, height);
  const trace = (points: Vec2[]) => {
    context.beginPath();
    points.forEach(([x, y]) => context.lineTo(x, y));
    context.closePath();
  };
  context.fillStyle = context.strokeStyle = '#0ff';
  context.lineWidth = thickness;
  context.lineJoin = 'round';
  for (const points of solids) {
    trace(points);
    context.fill();
  }
  for (const points of bars) {
    trace(points);
    context.stroke();
  }

  const { data } = context.getImageData(0, 0, size, size);
  return (x, y) => {
    const px = Math.round((x / span + 0.5) * size);
    const py = Math.round(((y + 0.08) / span) * size);
    if (px < 0 || py < 0 || px >= size || py >= size) return [0, 0, 0];
    const i = (py * size + px) * 4;
    return [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
  };
}
let screenAt = pierce();
/** Thickness of the stone, in world units. */
const SLAB = 0.022;

/** Points spread over the sun's disc, to soften the light the further it falls. */
const disc = Array.from({ length: 24 }, (_, i): Vec2 => {
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt((i + 0.5) / 24);
  return [Math.cos(a) * r, Math.sin(a) * r];
});

/** Light on the wall, or in the openings, at world (x, y). */
function wallLight(x: number, y: number): RGB {
  const [open, slab, inside] = screenAt(x, y);
  if (open > 0.5) {
    // Looking through at an angle, the back of the slab hides some sky and shows its side.
    const slip = SLAB / room.distance;
    const [through] = screenAt(x + x * slip, y + (y - room.eye) * slip);
    return light.reveal && through < 0.5 ? light.reveal : sky(x, y);
  }
  // Glare: light leaks over the edges of whatever stands in front of it.
  const near = Math.exp(-(Math.hypot((x - light.sun[0]) * 1.1, y - light.sun[1]) ** 2) / 0.022);
  if (slab > 0.5) {
    const { half, shoulder } = opening;
    const body = Math.abs(x) < half && y > opening.sill && y < shoulder;
    const face = body ? stone : inside > 0.5 ? crown : mix(stone, rim, 0.7);
    return add(face, glow, near * 0.07);
  }
  const outside = Math.hypot(Math.max(0, Math.abs(x) - 0.2), Math.max(0, y - 0.42));
  const around = Math.exp(-outside / 0.09) * 0.1;
  // The lit floor sends some of its colour back up the wall.
  const bounce = Math.exp(-y / 0.1) * Math.exp(-((x - 0.05) ** 2) / 0.09) * 0.1;
  return add(add(wall, halo, around), glow, bounce);
}

/** Light on the floor at world (x, z): follow it back up to the screen it came through. */
function floorLight(x: number, z: number): RGB {
  let lit: RGB = [0, 0, 0];
  const from: Vec2 = [x - z * sun.drift, z * sun.fall];
  const blur = light.blur * Math.hypot(z, from[1]) * 2;
  for (const [dx, dy] of disc) {
    const [u, v] = [from[0] + dx * blur, from[1] + dy * blur];
    if (screenAt(u, v)[0] > 0.5) lit = add(lit, beam(u, v), 1 / disc.length);
  }
  const pool = Math.exp(-((x - 0.1) ** 2) / 0.12 - (z - 0.2) ** 2 / 0.08);
  return add(add(floor, lit, strength), glow, pool * 0.035);
}

/** How much nearer than the wall the floor is at canvas height v, as a magnification. */
const nearness = (v: number) => {
  const horizon = room.foot - room.eye;
  return Math.max(1, (v - horizon) / room.eye);
};

function lightAt({ x, y, onFloor }: Dot, width: number): RGB {
  const [u, v] = [x / width - 0.5, y / width];
  if (!onFloor) return wallLight(u, room.foot - v);
  const scale = nearness(v);
  return floorLight(u / scale, room.distance * (1 - 1 / scale));
}

/** Dabs on the floor lie flat, this much wider than they are tall. */
const FLAT = 1.45;

function placeDots(width: number, height: number): Dot[] {
  const gap = version.spacing * width;
  const foot = room.foot * width;
  const margin = gap * 2;
  const rng = () => Random.value();

  const onWall = new PoissonDiskSampling(
    { shape: [width + margin * 2, foot + margin], minDistance: gap, tries: 24, maxDistance: gap },
    rng,
  )
    .fill()
    .map(([x, y]) => standClear({ x: x - margin, y: y - margin, gap, onFloor: false }, width));

  // Sample a floor stretched upright, then lay it down, so gaps flatten along with the dabs.
  const depth = height - foot + margin;
  const nearest = nearness((height + margin) / width) ** 1.5;
  const gapAt = (y: number) => gap * nearness((foot + y) / width) ** 1.5;
  const onFloor = new PoissonDiskSampling(
    {
      shape: [width + margin * 2, depth * FLAT],
      minDistance: gap,
      maxDistance: gap * nearest,
      tries: 24,
      distanceFunction: ([, y]) => (gapAt(y / FLAT) / gap - 1) / (nearest - 1),
    },
    rng,
  )
    .fill()
    .map(([x, y]): Dot => ({
      x: x - margin,
      y: foot + y / FLAT,
      gap: gapAt(y / FLAT),
      onFloor: true,
    }));

  return Random.shuffle([...onWall, ...onFloor]) as Dot[];
}

/** Nudge a wall dot off the outline it straddles, so the stars keep their points. */
function standClear(dot: Dot, width: number): Dot {
  const openAt = (x: number, y: number) =>
    screenAt(x / width - 0.5, room.foot - y / width)[0] > 0.5;
  const here = openAt(dot.x, dot.y);
  let [dx, dy] = [0, 0];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    const reach = dot.gap * config.radius;
    if (openAt(dot.x + ux * reach, dot.y + uy * reach) !== here) [dx, dy] = [dx - ux, dy - uy];
  }
  const push = (dot.gap * 0.4) / Math.max(1, Math.hypot(dx, dy));
  return { ...dot, x: dot.x + dx * push, y: dot.y + dy * push };
}

/** For each dot, the dots close enough to share its error with. */
function neighbours(dots: Dot[], reach: number): number[][] {
  // Cells fit the closest dots; wider-spaced ones look through more of them.
  const cell = dots.reduce((least, { gap }) => Math.min(least, gap), Infinity) * reach;
  const at = (v: number) => Math.floor(v / cell);
  const key = (column: number, row: number) => column + 10000 * row;
  const grid = new Map<number, number[]>();
  dots.forEach(({ x, y }, i) => {
    const k = key(at(x), at(y));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  });
  return dots.map(({ x, y, gap }, i) => {
    const near: number[] = [];
    const range = gap * reach;
    for (let row = at(y - range); row <= at(y + range); row++) {
      for (let column = at(x - range); column <= at(x + range); column++) {
        for (const j of grid.get(key(column, row)) ?? []) {
          if (j !== i && Math.hypot(dots[j].x - x, dots[j].y - y) < range) near.push(j);
        }
      }
    }
    return near;
  });
}

/**
 * Error diffusion on scattered points. In random order, each dot takes the pigment nearest to
 * the light it stands for plus what it is owed, and passes the difference to the dots still
 * undecided around it. Any patch of dots then averages to the right light.
 */
function choosePigments(dots: Dot[], width: number): number[] {
  const near = neighbours(dots, 2.4);
  const owed = dots.map((): RGB => [0, 0, 0]);
  return dots.map((dot, i) => {
    const seen = lightAt(dot, width);
    const cover = 0.7 + (light.swell && 0.25 * brightness(seen));
    // The ground between dots takes part in the average, so the dots make up for it.
    const want = seen.map(
      (v, k) => (v - ground.rgb[k] * (1 - cover)) / cover + owed[i][k],
    ) as RGB;

    // Extra strays belong to the light; in the shade they would read as sparks.
    const shimmer = lerp(Math.min(0.2, light.shimmer), light.shimmer, brightness(seen));
    let best = 0;
    let closest = Infinity;
    pigments.forEach(({ rgb }, p) => {
      const miss = Math.hypot(want[0] - rgb[0], want[1] - rgb[1], want[2] - rgb[2]);
      const distance = miss + Random.value() * shimmer;
      if (distance < closest) [best, closest] = [p, distance];
    });

    const heirs = near[i].filter((j) => j > i && dots[j].onFloor === dot.onFloor);
    for (const j of heirs) {
      for (let k = 0; k < 3; k++) {
        const error = clamp(want[k] - pigments[best].rgb[k], -0.6, 0.6);
        owed[j][k] += error / heirs.length;
      }
    }
    return best;
  });
}

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  let dots = placeDots(width, height);
  let chosen = choosePigments(dots, width);
  console.log('dots:', dots.length);

  addWindowControls(pane, config.window, () => {
    // From the seed again, so a window looks the same however you got to it.
    Random.setSeed(seed);
    screenAt = pierce();
    dots = placeDots(width, height);
    chosen = choosePigments(dots, width);
    props.render();
  });

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = ground.css;
    context.fillRect(0, 0, width, height);
    dots.forEach(({ x, y, gap, onFloor }, i) => {
      const r = gap * config.radius * (1 + light.swell * brightness(pigments[chosen[i]].rgb));
      context.fillStyle = pigments[chosen[i]].css;
      context.beginPath();
      context.ellipse(x, y, r, onFloor ? r / FLAT : r, 0, 0, Math.PI * 2);
      context.fill();
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
