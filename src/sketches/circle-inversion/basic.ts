import { ssam } from 'ssam';
import type { Sketch, SketchSettings } from 'ssam';
import { Mesh, Program, Renderer, Triangle } from 'ogl';
import Random from 'canvas-sketch-util/random';
import { converter } from 'culori';
import { cuspPalette } from '../../colors/cusphanger';

// Repeated circle inversion. A few uneven circles nearly touch; every pixel is
// reflected through whichever circle it is in until it lands outside all of them.
// The technique is in `fold` in the fragment shader.

const config = {
  seed: Random.getRandomSeed(),
  /** How far each circle drifts over the loop, in half-canvas units. */
  drift: 0.015,
  /**
   * Space left between neighbouring circles, in half-canvas units. Keep it over twice `drift`,
   * or two circles drifting toward each other overlap and the copies get cut off at the seam.
   */
  gap: 0.035,
};

const CIRCLES = 6;
const COLORS = 4;

type Circle = { x: number; y: number; r: number; phase: number };

Random.setSeed(config.seed);
console.log('seed:', Random.getSeed());

/** Grow a cluster: each new circle nearly touches an earlier one and overlaps none. */
function placeCircles(): Circle[] {
  const circles: Circle[] = [
    { x: Random.range(-0.4, 0.4), y: Random.range(-0.4, 0.4), r: 0.55, phase: 0 },
  ];
  for (let tries = 0; circles.length < CIRCLES && tries < 5000; tries++) {
    const from = Random.pick(circles) as Circle;
    const r = Random.range(0.2, 0.9);
    const angle = Random.range(0, Math.PI * 2);
    const d = from.r + r + config.gap;
    const x = from.x + Math.cos(angle) * d;
    const y = from.y + Math.sin(angle) * d;
    const onCanvas = Math.abs(x) < 1.2 && Math.abs(y) < 1.2;
    const clear = circles.every(
      (c) => Math.hypot(c.x - x, c.y - y) >= c.r + r + config.gap - 1e-6,
    );
    if (onCanvas && clear) circles.push({ x, y, r, phase: Random.range(0, Math.PI * 2) });
  }
  // The shader's array has a fixed length; a circle of radius 0 contains nothing.
  while (circles.length < CIRCLES) circles.push({ x: 9, y: 9, r: 0, phase: 0 });
  return circles;
}

const circles = placeCircles();

const toRgb = converter('rgb');
const palette = cuspPalette({ count: 2, gamut: 'srgb' });
const rgbOf = (hex: string) => {
  const c = toRgb(hex)!;
  return [c.r, c.g, c.b];
};
const colors = [palette.bg, ...palette.tiers.mid, palette.tiers.high[0]].map((s) => rgbOf(s.hex));

const vert = /* glsl */ `#version 300 es
in vec2 position;
out vec2 vPos;
void main() {
  vPos = position;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

const frag = /* glsl */ `#version 300 es
precision highp float;

#define CIRCLES ${CIRCLES}
#define COLORS ${COLORS}
#define MAX_STEPS 50

uniform vec3 uCircles[CIRCLES]; // xy = centre, z = radius
uniform vec3 uColors[COLORS];
in vec2 vPos;
out vec4 outColor;

/** The circle containing p, or -1 when p is outside all of them. */
int circleAt(vec2 p) {
  for (int i = 0; i < CIRCLES; i++) {
    if (distance(p, uCircles[i].xy) < uCircles[i].z) return i;
  }
  return -1;
}

// Inversion swaps a circle's inside and outside: a point at distance d from the centre moves
// to distance r * r / d along the same ray. A pixel inside a circle is therefore showing what
// lies outside it, including the other circles, which is where the nested copies come from.
// Every landing in another circle is one more level of nesting.
int fold(inout vec2 p, out int last) {
  last = -1;
  for (int n = 0; n < MAX_STEPS; n++) {
    int i = circleAt(p);
    if (i < 0) return n;
    vec2 d = p - uCircles[i].xy;
    float r = uCircles[i].z;
    // The max() keeps the exact centre, which belongs at infinity, from dividing by zero.
    p = uCircles[i].xy + d * r * r / max(dot(d, d), 1e-12);
    last = i;
  }
  return MAX_STEPS;
}

vec3 shade(vec2 p) {
  int last;
  int steps = fold(p, last);
  if (steps == 0) return uColors[0];
  // Things to try: steps % 2, 'last' alone, or where p ended up.
  return uColors[(steps + last) % COLORS];
}

void main() {
  // Four samples a pixel: the nested copies get small quickly.
  vec2 dx = dFdx(vPos) * 0.25;
  vec2 dy = dFdy(vPos) * 0.25;
  vec3 c = shade(vPos + dx + dy) + shade(vPos + dx - dy)
         + shade(vPos - dx + dy) + shade(vPos - dx - dy);
  outColor = vec4(c / 4.0, 1.0);
}
`;

export const sketch: Sketch<'webgl2'> = ({ wrap, canvas, width, height, pixelRatio, ...props }) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const renderer = new Renderer({ canvas, width, height, dpr: pixelRatio });
  const gl = renderer.gl;
  const program = new Program(gl, {
    vertex: vert,
    fragment: frag,
    uniforms: {
      uCircles: { value: circles.map((c) => [c.x, c.y, c.r]) },
      uColors: { value: colors },
    },
  });
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });

  wrap.render = ({ playhead }) => {
    program.uniforms.uCircles.value = circles.map((c) => {
      const a = playhead * Math.PI * 2 + c.phase;
      return [c.x + Math.cos(a) * config.drift, c.y + Math.sin(a) * config.drift, c.r];
    });
    renderer.render({ scene: mesh });
  };
};

export const settings: SketchSettings = {
  mode: 'webgl2',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 12000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
  attributes: { preserveDrawingBuffer: true },
};

ssam(sketch as Sketch<'webgl2'>, settings);
