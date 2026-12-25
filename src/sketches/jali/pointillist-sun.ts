import { ssam } from 'ssam';
import type { Sketch, SketchSettings } from 'ssam';
import { Geometry, Mesh, Program, Renderer, Texture } from 'ogl';
import Random from 'canvas-sketch-util/random';
import { clamp, lerp } from 'canvas-sketch-util/math';
import PoissonDiskSampling from 'poisson-disk-sampling';
import { Pane } from 'tweakpane';
import { aureole, disc, haze, highBeam, lights, lowBeam } from './lights';
import type { RGB } from './lights';
import { patterns } from './patterns';
import type { Vec2 } from './screen';
import { addWindowControls, defaultWindow, outlinePath, windowOutline } from './windows';

// ./pointillist over a day: the sun rises on one side of the screen and sets on the other, and
// the light it throws on the floor swings the opposite way, long, short, then long again.
//
// The dots never move. In the still, each one corrects its neighbours' errors, so the smallest
// change of light would reshuffle them all. Here every dot answers for itself: it works out the
// handful of pigments that average to its light, and a threshold it keeps for good picks one.
// A dot changes only when the light on it does, and all of them can be decided on the GPU.

const config = {
  /** Places the dots. Empty draws a new arrangement. */
  seed: '4',
  window: { ...defaultWindow },
  /** Distance between dots at the wall, as a fraction of the width. */
  spacing: 0.0015,
  /** Dot radius, in spacings. Above 0.5 the closest dots touch. */
  radius: 0.56,
  /** How far the sun travels to each side, and how high it climbs above the horizon. */
  sweep: 0.2,
  climb: 0.36,
  /** Share of the light left in the sky at the darkest moment. */
  twilight: 0.1,
};

const pane = new Pane() as any;
pane.containerElem_.style.zIndex = 1;
const sunFolder = pane.addFolder({ title: 'sun', expanded: false });
sunFolder.addBinding(config, 'sweep', { min: 0, max: 0.4, step: 0.01 });
sunFolder.addBinding(config, 'climb', { min: 0.1, max: 0.5, step: 0.01 });
sunFolder.addBinding(config, 'twilight', { min: 0, max: 0.5, step: 0.01 });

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
/** Where the land hides the sun. */
const HORIZON = 0.09;
/** The rasterised screen: pixels, the world width they cover, and how far below the floor it starts. */
const raster = { size: 1600, span: 0.8, drop: 0.08 };

interface Dot {
  x: number;
  y: number;
  /** Local distance between dots, in px. */
  gap: number;
  onFloor: boolean;
}

Random.setSeed(config.seed || Random.getRandomSeed());
console.log('seed:', Random.getSeed());

const light = lights.sunset;

/** Rough perceived lightness, 0–1. */
const brightness = ([r, g, b]: RGB) => Math.sqrt(0.23 * r + 0.69 * g + 0.08 * b);

/** Dark to light, so a dot's threshold always means the same thing. */
const pigments = [...light.pigments].sort((a, b) => brightness(a.rgb) - brightness(b.rgb));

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
function pierce(): HTMLCanvasElement {
  const { size, span, drop } = raster;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.scale(size / span, size / span);
  context.translate(span / 2, drop);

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
  const { bars, solids, thickness } = patterns.sixfold(opening.half * 2, height);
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

  return canvas;
}

let screen = pierce();
const readOpenings = () => {
  const { size, span, drop } = raster;
  const { data } = screen.getContext('2d')!.getImageData(0, 0, size, size);
  return (x: number, y: number): boolean => {
    const px = Math.round((x / span + 0.5) * size);
    const py = Math.round(((y + drop) / span) * size);
    if (px < 0 || py < 0 || px >= size || py >= size) return false;
    return data[(py * size + px) * 4] > 127;
  };
};
let isOpen = readOpenings();

/** How much nearer than the wall the floor is at canvas height v, as a magnification. */
const nearness = (v: number) => {
  const horizon = room.foot - room.eye;
  return Math.max(1, (v - horizon) / room.eye);
};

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
    .map(([x, y]): Dot => ({ x: x - margin, y: y - margin, gap, onFloor: false }));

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
  if (dot.onFloor) return dot;
  const openAt = (x: number, y: number) =>
    isOpen(x / width - 0.5, room.foot - y / width);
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
 * A threshold from 0 to 1 for every dot, as unlike its neighbours' as can be found, so that any
 * few dots side by side cover the whole range and average out over a short distance.
 */
function chooseThresholds(dots: Dot[]): Float32Array {
  const near = neighbours(dots, 1.9);
  const thresholds = new Float32Array(dots.length).fill(-1);
  dots.forEach((_, i) => {
    const taken = near[i].map((j) => thresholds[j]).filter((t) => t >= 0);
    let widest = -1;
    for (let n = 0; n < 10; n++) {
      const t = Random.value();
      const room = taken.reduce((least, u) => {
        const apart = Math.abs(t - u);
        return Math.min(least, apart, 1 - apart);
      }, 1);
      if (room > widest) [widest, thresholds[i]] = [room, t];
    }
  });
  return thresholds;
}

/** Everything about the sun that changes over the loop, which starts and ends in the dark. */
function sunAt(playhead: number) {
  // A little of the loop is spent below the horizon at either end.
  const angle = lerp(-0.12, 1.12, playhead) * Math.PI;
  const height = Math.sin(angle);
  const ease = (from: number, to: number) => {
    const t = clamp((height - from) / (to - from), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const x = -Math.cos(angle) * config.sweep;
  return {
    position: [x, HORIZON + height * config.climb],
    height: Math.max(0, height),
    /** Glare and glow, which fade out completely so the loop closes. */
    day: ease(-0.3, 0.2),
    /** Direct light, only while the sun is up. */
    beam: ease(0, 0.25),
    /** Slope of the light: how far down and across it travels per unit into the room. */
    fall: lerp(0.6, 1.7, Math.max(0, height)),
    drift: -x * 3,
  };
}

const f = (v: number) => v.toFixed(5);
const vec3 = (c: RGB) => `vec3(${c.map(f).join(', ')})`;

const vert = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

#define PIGMENTS ${pigments.length}
#define STOPS ${haze.length}
/** How many pigments each dot mixes in its head before choosing one. */
#define PARTS 12
#define RAYS 24

in vec4 position; // x, y and gap in canvas px, then 1 on the floor
in vec2 chance; // threshold, seed

uniform sampler2D uScreen;
uniform vec2 uSize;
uniform float uPixelRatio;
uniform vec2 uSun;
uniform float uHeight, uDay, uBeam, uFall, uDrift, uTwilight, uRadius;
uniform vec3 uPigments[PIGMENTS];
uniform vec3 uHaze[STOPS];
uniform float uHazeAt[STOPS];

flat out vec3 vColor;
flat out vec2 vShape; // radius in device px, 1 on the floor
flat out float vPoint;

const float EYE = ${f(room.eye)};
const float DISTANCE = ${f(room.distance)};
const float FOOT = ${f(room.foot)};
const float HORIZON = ${f(HORIZON)};
/** Thickness of the stone, in world units. */
const float SLAB = 0.022;
const vec3 GROUND = ${vec3(light.ground.rgb)};
const vec3 STONE = ${vec3(light.stone)};
const vec3 CROWN = ${vec3(light.crown)};
const vec3 RIM = ${vec3(light.rim)};
const vec3 WALL = ${vec3(light.wall)};
const vec3 FLOOR = ${vec3(light.floor)};
const vec3 GLOW = ${vec3(light.glow)};
const vec3 HALO = ${vec3(light.halo)};
const vec3 REVEAL = ${vec3(light.reveal ?? light.rim)};
const vec3 DISC = ${vec3(disc)};
const vec3 AUREOLE = ${vec3(aureole)};
const vec3 LOW_BEAM = ${vec3(lowBeam)};
const vec3 HIGH_BEAM = ${vec3(highBeam)};

float brightness(vec3 c) { return sqrt(dot(max(c, 0.0), vec3(0.23, 0.69, 0.08))); }
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** Red is open, green is anywhere inside the rim, blue is stone within it. */
vec3 screenAt(vec2 p) {
  vec2 uv = vec2(p.x / ${f(raster.span)} + 0.5, (p.y + ${f(raster.drop)}) / ${f(raster.span)});
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(0.0);
  return textureLod(uScreen, uv, 0.0).rgb;
}

vec3 sky(vec2 p) {
  float away = distance(p, uSun);
  // The sun reddens as it nears the land.
  if (away < 0.034 && p.y > HORIZON) return mix(AUREOLE, DISC, smoothstep(0.0, 0.35, uHeight));
  vec3 air = uHaze[0];
  for (int i = 1; i < STOPS; i++) {
    air = mix(air, uHaze[i], clamp((p.y - uHazeAt[i - 1]) / (uHazeAt[i] - uHazeAt[i - 1]), 0.0, 1.0));
  }
  air *= mix(uTwilight, 1.0, uDay);
  float glow = exp(-pow(away / 0.1, 2.0)) * 0.6 * uDay;
  return mix(air, AUREOLE, p.y > HORIZON ? glow : glow * 0.35);
}

/** Light on the wall, or in the openings, at world p. */
vec3 wallLight(vec2 p) {
  vec3 stone = screenAt(p);
  float ambient = mix(0.5, 1.0, uDay);
  if (stone.r > 0.5) {
    // Looking through at an angle, the back of the slab hides some sky and shows its side.
    vec2 back = p + vec2(p.x, p.y - EYE) * SLAB / DISTANCE;
    return screenAt(back).r < 0.5 ? REVEAL * mix(uTwilight, 1.0, uDay) : sky(p);
  }
  if (stone.g > 0.5) {
    // Glare: light leaks over the edges of whatever stands in front of it.
    float near = exp(-(pow((p.x - uSun.x) * 1.1, 2.0) + pow(p.y - uSun.y, 2.0)) / 0.022);
    bool body = abs(p.x) < ${f(opening.half)} && p.y > ${f(opening.sill)} && p.y < ${f(opening.shoulder)};
    vec3 face = body ? STONE : stone.b > 0.5 ? CROWN : mix(STONE, RIM, 0.7);
    return face * ambient + GLOW * near * 0.07 * uDay;
  }
  float outside = length(max(vec2(0.0), vec2(abs(p.x) - 0.2, p.y - 0.42)));
  float around = exp(-outside / 0.09) * 0.1 * uDay;
  // The lit floor sends some of its colour back up the wall.
  float bounce = exp(-p.y / 0.1) * exp(-pow(p.x - uDrift * 0.2, 2.0) / 0.09) * 0.1 * uBeam;
  return mix(WALL * ambient, HALO, around) + GLOW * bounce;
}

/** Light on the floor at world (x, z): follow it back up to the screen it came through. */
vec3 floorLight(vec2 p) {
  vec2 from = vec2(p.x - p.y * uDrift, p.y * uFall);
  float blur = ${f(light.blur)} * length(vec2(p.y, from.y)) * 2.0;
  float open = 0.0;
  for (int i = 0; i < RAYS; i++) {
    float a = float(i) * 2.39996;
    float r = sqrt((float(i) + 0.5) / float(RAYS));
    open += screenAt(from + vec2(cos(a), sin(a)) * r * blur).r;
  }
  vec3 beam = mix(LOW_BEAM, HIGH_BEAM, clamp(from.y / 0.6, 0.0, 1.0));
  float pool = exp(-pow(p.x - uDrift * 0.4, 2.0) / 0.12 - pow(p.y - 0.2, 2.0) / 0.08);
  return FLOOR * mix(0.5, 1.0, uDay) + beam * uBeam * open / float(RAYS) + GLOW * pool * 0.035 * uBeam;
}

vec3 lightAt(vec2 canvas, bool onFloor) {
  vec2 p = vec2(canvas.x - 0.5, canvas.y);
  if (!onFloor) return wallLight(vec2(p.x, FOOT - p.y));
  float scale = max(1.0, (p.y - (FOOT - EYE)) / EYE);
  return floorLight(vec2(p.x / scale, DISTANCE * (1.0 - 1.0 / scale)));
}

/**
 * Find PARTS pigments that average to the light, each making up for the ones before it, then
 * line them up from dark to light and take the one the dot's threshold points at.
 */
int choose(vec3 seen) {
  float bright = brightness(seen);
  // The ground between dots takes part in the average, so the dots make up for it.
  float cover = 0.7 + ${f(light.swell)} * 0.25 * bright;
  vec3 want = (seen - GROUND * (1.0 - cover)) / cover;
  // Extra strays belong to the light; in the shade they would read as sparks.
  float shimmer = mix(min(0.2, ${f(light.shimmer)}), ${f(light.shimmer)}, clamp(bright, 0.0, 1.0));

  float stray[PIGMENTS];
  int count[PIGMENTS];
  for (int p = 0; p < PIGMENTS; p++) {
    stray[p] = hash(vec2(chance.y * 4096.0, float(p) * 17.0 + 3.0)) * shimmer;
    count[p] = 0;
  }
  vec3 owed = vec3(0.0);
  for (int n = 0; n < PARTS; n++) {
    int best = 0;
    float closest = 1e9;
    for (int p = 0; p < PIGMENTS; p++) {
      float miss = distance(want + owed, uPigments[p]) + stray[p];
      if (miss < closest) { closest = miss; best = p; }
    }
    count[best]++;
    owed = clamp(owed + want - uPigments[best], -1.5, 1.5);
  }
  int place = int(chance.x * float(PARTS));
  for (int p = 0; p < PIGMENTS; p++) {
    place -= count[p];
    if (place < 0) return p;
  }
  return PIGMENTS - 1;
}

vec3 encode(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  bool onFloor = position.w > 0.5;
  vec3 pigment = uPigments[choose(lightAt(position.xy / uSize.x, onFloor))];
  float r = position.z * uRadius * (1.0 + ${f(light.swell)} * brightness(pigment)) * uPixelRatio;
  vColor = encode(pigment);
  vShape = vec2(r, position.w);
  vPoint = ceil(2.0 * r + 2.0);
  gl_PointSize = vPoint;
  gl_Position = vec4(position.xy / uSize * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}
`;

const frag = /* glsl */ `#version 300 es
precision highp float;
flat in vec3 vColor;
flat in vec2 vShape;
flat in float vPoint;
out vec4 outColor;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * vPoint;
  // Dabs on the floor lie flat.
  if (vShape.y > 0.5) p.y *= ${f(FLAT)};
  float cover = clamp(vShape.x - length(p) + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;
  outColor = vec4(vColor, cover);
}
`;

export const sketch: Sketch<'webgl2'> = ({ wrap, canvas, width, height, pixelRatio, ...props }) => {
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

  const placed = placeDots(width, height);
  const arrange = () => placed.map((dot) => standClear(dot, width));
  const dots = arrange();
  const thresholds = chooseThresholds(dots);
  console.log('dots:', dots.length);

  const renderer = new Renderer({ canvas, width, height, dpr: pixelRatio });
  const gl = renderer.gl;
  // The pigments are P3; without this they would be read as sRGB.
  gl.drawingBufferColorSpace = 'display-p3';
  const encode = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const [r, g, b] = light.ground.rgb.map(encode);
  gl.clearColor(r, g, b, 1);

  const screenTexture = new Texture(gl, {
    image: screen as unknown as HTMLImageElement,
    flipY: false,
    generateMipmaps: false,
    minFilter: gl.LINEAR,
  });
  const program = new Program(gl, {
    vertex: vert,
    fragment: frag,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uScreen: { value: screenTexture },
      uSize: { value: [width, height] },
      uPixelRatio: { value: pixelRatio },
      uPigments: { value: pigments.map(({ rgb }) => rgb) },
      uHaze: { value: haze.map(([, rgb]) => rgb) },
      uHazeAt: { value: haze.map(([at]) => at) },
      uRadius: { value: config.radius },
      uTwilight: { value: config.twilight },
      uSun: { value: [0, 0] },
      uHeight: { value: 0 },
      uDay: { value: 0 },
      uBeam: { value: 0 },
      uFall: { value: 1 },
      uDrift: { value: 0 },
    },
  });
  program.setBlendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const positions = (from: Dot[]) =>
    new Float32Array(from.flatMap(({ x, y, gap, onFloor }) => [x, y, gap, onFloor ? 1 : 0]));
  const geometry = new Geometry(gl, {
    position: { size: 4, data: positions(dots) },
    chance: {
      size: 2,
      data: new Float32Array(dots.flatMap((_, i) => [thresholds[i], Random.value()])),
    },
  });
  const mesh = new Mesh(gl, { geometry, program, mode: gl.POINTS, frustumCulled: false });

  addWindowControls(pane, config.window, () => {
    screen = pierce();
    isOpen = readOpenings();
    screenTexture.image = screen as unknown as HTMLImageElement;
    screenTexture.needsUpdate = true;
    // The same dots, nudged clear of the new outline.
    geometry.attributes.position.data = positions(arrange());
    geometry.attributes.position.needsUpdate = true;
  });

  wrap.render = ({ playhead }) => {
    const sun = sunAt(playhead);
    const { uniforms } = program;
    uniforms.uSun.value = sun.position;
    uniforms.uHeight.value = sun.height;
    uniforms.uDay.value = sun.day;
    uniforms.uBeam.value = sun.beam;
    uniforms.uFall.value = sun.fall;
    uniforms.uDrift.value = sun.drift;
    uniforms.uTwilight.value = config.twilight;
    renderer.render({ scene: mesh });
  };
};

export const settings: SketchSettings = {
  mode: 'webgl2',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 30000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
  attributes: { preserveDrawingBuffer: true },
};

ssam(sketch as Sketch<'webgl2'>, settings);
