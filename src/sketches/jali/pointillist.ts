import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { clamp, lerp } from 'canvas-sketch-util/math';
import PoissonDiskSampling from 'poisson-disk-sampling';
import { converter, formatCss } from 'culori';
import { cusp } from 'cusphanger';
import { oklchP3 } from 'nutelch';
import { PITCH, stars } from './stars';
import type { Vec2 } from './screen';

// Light through a jali, pointillist. There is no picture under the dots: the scene is only a
// function that says how much light of what colour reaches a point. Every dot is one of a few
// pure pigments, none of them mixed, and each takes the pigment that best repays what its
// neighbours got wrong. The colours of the scene exist only as averages, in the eye.

const config = {
  /** Places the dots. Empty draws a new arrangement of the same scene. */
  seed: '4',
  /** Distance between dots at the wall, as a fraction of the width. */
  spacing: 0.0043,
  /** Dot radius, in spacings. Above 0.5 the closest dots touch. */
  radius: 0.56,
  /** 0 always takes the closest pigment; higher lets in more strays and complements. */
  shimmer: 0.2,
  /** Dodecagons across the opening, bar thickness in tile edges, ray angle in degrees. */
  columns: 2,
  bar: 0.21,
  angle: 64,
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
/** The sun sits behind the star in the middle of the screen. */
const SUN_HEIGHT = (opening.sill + opening.apex) / 2;
/** Slope of the sunlight: how far down and across it travels per unit into the room. */
const sun = { fall: 1.3, drift: 0.2, blur: 0.011 };

type RGB = [number, number, number];
interface Dot {
  x: number;
  y: number;
  /** Local distance between dots, in px. */
  gap: number;
  onFloor: boolean;
}

Random.setSeed(config.seed || Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const toP3 = converter('p3');
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Linear P3, where averaging colours is the same as averaging light. */
function linear(l: number, c: number, h: number): RGB {
  const { r, g, b } = toP3({ mode: 'oklch', l, c, h });
  return [decode(clamp(r, 0, 1)), decode(clamp(g, 0, 1)), decode(clamp(b, 0, 1))];
}

/** A hue at the most colourful point P3 has for it, or at a share of that lightness. */
function pigment(hue: number, shade = 1) {
  const { l, c } = cusp(hue, oklchP3);
  return tint(l * shade, c * shade, hue);
}

const tint = (l: number, c: number, h: number) => ({
  css: formatCss({ mode: 'oklch', l, c, h }) as string,
  rgb: linear(l, c, h),
});

const pigments = [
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
];
const ground = tint(0.15, 0.05, 270);

const mix = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const add = (a: RGB, b: RGB, k = 1): RGB => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** The evening behind the screen, from the sun outwards. */
const evening: [number, RGB][] = [
  [0, linear(0.93, 0.13, 97)],
  [0.2, linear(0.88, 0.17, 88)],
  [0.38, linear(0.78, 0.17, 62)],
  [0.56, linear(0.66, 0.19, 35)],
  [0.72, linear(0.58, 0.16, 0)],
  [0.86, linear(0.55, 0.17, 285)],
  [1, linear(0.6, 0.16, 250)],
];
function sky(x: number, y: number): RGB {
  const t = clamp(Math.hypot(x * 1.15, y - SUN_HEIGHT) / 0.35, 0, 1);
  const i = Math.max(1, evening.findIndex(([stop]) => t <= stop));
  const [from, a] = evening[i - 1];
  const [to, b] = evening[i];
  return mix(a, b, (t - from) / (to - from));
}

const stone = linear(0.26, 0.12, 268);
const rimStone = linear(0.42, 0.19, 263);
const wall = linear(0.28, 0.1, 272);
const floor = linear(0.3, 0.09, 262);
const glow = linear(0.7, 0.19, 40);

/** The arch, grown outwards by `grow`, as a path in world units. */
function arch(grow = 0): Path2D {
  const { half, sill, shoulder, apex } = opening;
  const path = new Path2D();
  const x = half + grow;
  const bend = lerp(shoulder, apex, 0.5);
  path.moveTo(-x, sill - grow);
  path.lineTo(x, sill - grow);
  path.lineTo(x, shoulder);
  path.bezierCurveTo(x, bend, x, bend, 0, apex + grow * 1.2);
  path.bezierCurveTo(-x, bend, -x, bend, -x, shoulder);
  path.closePath();
  return path;
}

/** Rasterise the screen once: red is open, green is anywhere inside the rim. */
function pierce(): (x: number, y: number) => [open: number, slab: number] {
  const size = 1600;
  const span = 0.8;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.scale(size / span, size / span);
  context.translate(span / 2, 0.08);

  context.fillStyle = '#0f0';
  context.fill(arch(opening.rim));
  context.fillStyle = '#ff0';
  context.fill(arch());
  context.clip(arch());
  const edge = (opening.half * 2) / config.columns / PITCH;
  context.strokeStyle = '#0f0';
  context.lineWidth = config.bar * edge;
  context.lineJoin = 'round';
  const height = opening.apex - opening.sill;
  const centre: Vec2 = [0, opening.sill + height / 2];
  const angle = (config.angle * Math.PI) / 180;
  for (const star of stars(centre, edge, opening.half * 2, height, angle)) {
    context.beginPath();
    star.forEach(([x, y]) => context.lineTo(x, y));
    context.closePath();
    context.stroke();
  }

  const { data } = context.getImageData(0, 0, size, size);
  return (x, y) => {
    const px = Math.round((x / span + 0.5) * size);
    const py = Math.round(((y + 0.08) / span) * size);
    if (px < 0 || py < 0 || px >= size || py >= size) return [0, 0];
    const i = (py * size + px) * 4;
    return [data[i] / 255, data[i + 1] / 255];
  };
}
const screenAt = pierce();

/** Points spread over the sun's disc, to soften the light the further it falls. */
const disc = Array.from({ length: 24 }, (_, i): Vec2 => {
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt((i + 0.5) / 24);
  return [Math.cos(a) * r, Math.sin(a) * r];
});

/** Light on the wall, or in the openings, at world (x, y). */
function wallLight(x: number, y: number): RGB {
  const [open, slab] = screenAt(x, y);
  if (open > 0.5) return sky(x, y);
  // Glare: light leaks over the edges of whatever stands in front of it.
  const near = Math.exp(-(Math.hypot(x * 1.1, y - SUN_HEIGHT) ** 2) / 0.022);
  if (slab > 0.5) {
    const { half, shoulder } = opening;
    const inside = Math.abs(x) < half && y > opening.sill && y < shoulder;
    return add(inside ? stone : mix(stone, rimStone, 0.7), glow, near * 0.07);
  }
  const outside = Math.hypot(Math.max(0, Math.abs(x) - 0.2), Math.max(0, y - 0.42));
  const halo = Math.exp(-outside / 0.09) * 0.1;
  // The lit floor sends some of its colour back up the wall.
  const bounce = Math.exp(-y / 0.1) * Math.exp(-((x - 0.05) ** 2) / 0.09) * 0.1;
  return add(add(wall, evening[5][1], halo), glow, bounce);
}

/** Light on the floor at world (x, z): follow it back up to the screen it came through. */
function floorLight(x: number, z: number): RGB {
  let light: RGB = [0, 0, 0];
  const from: Vec2 = [x - z * sun.drift, z * sun.fall];
  const blur = sun.blur * Math.hypot(z, from[1]) * 2;
  for (const [dx, dy] of disc) {
    const [u, v] = [from[0] + dx * blur, from[1] + dy * blur];
    if (screenAt(u, v)[0] > 0.5) light = add(light, sky(u, v), 1 / disc.length);
  }
  const pool = Math.exp(-((x - 0.1) ** 2) / 0.12 - (z - 0.2) ** 2 / 0.08);
  return add(add(floor, light, 0.92), glow, pool * 0.035);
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
  const gap = config.spacing * width;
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
  const cell = Math.max(...dots.map((d) => d.gap)) * reach;
  const key = (x: number, y: number) => Math.floor(x / cell) + 1000 * Math.floor(y / cell);
  const grid = new Map<number, number[]>();
  dots.forEach(({ x, y }, i) => {
    const k = key(x, y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  });
  return dots.map(({ x, y, gap }, i) => {
    const near: number[] = [];
    for (const dy of [-cell, 0, cell]) {
      for (const dx of [-cell, 0, cell]) {
        for (const j of grid.get(key(x + dx, y + dy)) ?? []) {
          if (j !== i && Math.hypot(dots[j].x - x, dots[j].y - y) < gap * reach) near.push(j);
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
  const cover = 0.7;
  return dots.map((dot, i) => {
    const light = lightAt(dot, width);
    // The ground between dots takes part in the average, so the dots make up for it.
    const want = light.map(
      (v, k) => (v - ground.rgb[k] * (1 - cover)) / cover + owed[i][k],
    ) as RGB;

    let best = 0;
    let closest = Infinity;
    pigments.forEach(({ rgb }, p) => {
      const miss = Math.hypot(want[0] - rgb[0], want[1] - rgb[1], want[2] - rgb[2]);
      const distance = miss + Random.value() * config.shimmer;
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
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const dots = placeDots(width, height);
  const chosen = choosePigments(dots, width);
  console.log('dots:', dots.length);

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = ground.css;
    context.fillRect(0, 0, width, height);
    dots.forEach(({ x, y, gap, onFloor }, i) => {
      const r = gap * config.radius;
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
