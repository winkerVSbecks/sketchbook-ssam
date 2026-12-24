import type { SketchSettings, WebGL2Props } from 'ssam';
import { Mesh, Program, Renderer, Texture, Triangle } from 'ogl';
import Random from 'canvas-sketch-util/random';
import { converter } from 'culori';
import { cuspPalette } from '../../colors/cusphanger';

// Shapes seen through circle inversion. A flat drawing turns slowly behind a few mirrors, and
// each mirror holds the whole drawing bent, flipped and shrunk, along with the other mirrors.
// Anything drawn in `scenes` works. Unlike basic.ts, the colour comes from where the pixel lands.
// shapes.ts is the one to play with; the other sketches here that import this are saved variants.

type SceneName = 'lines' | 'squares' | 'triangles' | 'letters' | 'mixed';

type InversionConfig = {
  /** Fixes the layout, the drawing and the palette. */
  seed: string;
  scene: SceneName;
  /** Sides each mirror can have; 0 is a circle. Try [3, 4] or [0, 3, 4]. */
  mirrorSides: number[];
  text?: string;
};

/** Space between neighbouring mirrors, in half-canvas units. */
const GAP = 0.03;
const MIRRORS = 5;
/** The drawing covers this far from the centre, in half-canvas units. Past it is plain ground. */
const EXTENT = 2;
const TEXTURE_SIZE = 4096;

/** `r` is the distance to the furthest corner, or the radius of a circle. */
type Mirror = { x: number; y: number; r: number; sides: number; turn: number };
/** A ground and three inks. */
type Inks = [ground: string, a: string, b: string, c: string];
type Draw = (ctx: CanvasRenderingContext2D, inks: Inks, text: string) => void;

/** Grow a cluster: each new mirror nearly touches an earlier one and overlaps none. */
function placeMirrors(mirrorSides: number[]): Mirror[] {
  const mirror = (x: number, y: number, r: number): Mirror => {
    const sides = Random.pick(mirrorSides) as number;
    return { x, y, r, sides, turn: Random.range(0, Math.PI * 2) };
  };
  const mirrors = [mirror(Random.range(-0.35, 0.35), Random.range(-0.35, 0.35), 0.58)];
  for (let tries = 0; mirrors.length < MIRRORS && tries < 5000; tries++) {
    const from = Random.pick(mirrors) as Mirror;
    const r = Random.range(0.22, 0.55);
    const angle = Random.range(0, Math.PI * 2);
    const d = from.r + r + GAP;
    const x = from.x + Math.cos(angle) * d;
    const y = from.y + Math.sin(angle) * d;
    const onCanvas = Math.abs(x) < 1 && Math.abs(y) < 1;
    const clear = mirrors.every(
      (m) => Math.hypot(m.x - x, m.y - y) >= m.r + r + GAP - 1e-6,
    );
    if (onCanvas && clear) mirrors.push(mirror(x, y, r));
  }
  // The shader's array has a fixed length; a mirror of radius 0 contains nothing.
  while (mirrors.length < MIRRORS) mirrors.push({ x: 9, y: 9, r: 0, sides: 0, turn: 0 });
  return mirrors;
}

/** Each reflection swaps between the two sets, so a mirror stands out from what surrounds it. */
function pickInks(): { outside: Inks; inside: Inks } {
  const palette = cuspPalette({ count: 3, gamut: 'srgb' });
  const { high, mid, low } = palette.tiers;
  return {
    outside: [palette.bg.hex, high[0].hex, mid[1].hex, mid[2].hex],
    inside: [high[0].hex, palette.bg.hex, low[1].hex, mid[2].hex],
  };
}

function polygon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, sides: number, turn: number) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = turn + (i / sides) * Math.PI * 2;
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
}

function letter(ctx: CanvasRenderingContext2D, char: string, x: number, y: number, size: number, turn: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  // Fonts misbehave at sizes below a pixel, so draw at 100 and scale down.
  ctx.scale(size / 100, size / 100);
  ctx.font = '900 100px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(char, 0, 0);
  ctx.restore();
}

/** Every cell of a square grid over the drawing, by its top-left corner. */
function eachCell(size: number, visit: (x: number, y: number, column: number, row: number) => void) {
  const n = Math.ceil(EXTENT / size);
  for (let row = -n; row < n; row++) {
    for (let column = -n; column < n; column++) visit(column * size, row * size, column, row);
  }
}

// Drawings in half-canvas units with 0, 0 in the middle. Each is drawn twice, once per ink set,
// from the same random state, so the two match.
const scenes: Record<SceneName, Draw> = {
  lines: (ctx, inks) => {
    for (let x = -EXTENT; x < EXTENT; ) {
      const width = Random.pick([0.03, 0.06, 0.12]) as number;
      ctx.fillStyle = inks[Random.weighted([0, 6, 1, 1])];
      ctx.fillRect(x, -EXTENT, width, EXTENT * 2);
      x += width + (Random.pick([0.05, 0.08]) as number);
    }
  },
  squares: (ctx, inks) => {
    const size = 0.25;
    eachCell(size, (x, y, column, row) => {
      const side = size * (Random.pick([0.4, 0.7, 1]) as number);
      if ((column + row) % 2 !== 0) return;
      ctx.fillStyle = inks[Random.weighted([0, 5, 2, 1])];
      ctx.fillRect(x + (size - side) / 2, y + (size - side) / 2, side, side);
    });
  },
  triangles: (ctx, inks) => {
    const size = 0.3;
    eachCell(size, (x, y) => {
      ctx.fillStyle = inks[Random.weighted([0, 5, 2, 1])];
      const corners = [
        [x, y],
        [x + size, y],
        [x + size, y + size],
        [x, y + size],
      ];
      corners.splice(Random.rangeFloor(0, 4), 1);
      ctx.beginPath();
      corners.forEach(([cx, cy]) => ctx.lineTo(cx, cy));
      ctx.closePath();
      ctx.fill();
    });
  },
  letters: (ctx, inks, text) => {
    const size = 0.4;
    eachCell(size, (x, y, column, row) => {
      const i = column + row * 3 + text.length * 100;
      ctx.fillStyle = inks[Random.weighted([0, 5, 2, 1])];
      letter(ctx, text[i % text.length], x + size / 2, y + size / 2, size * 1.05, 0);
    });
  },
  mixed: (ctx, inks, text) => {
    const size = 0.42;
    eachCell(size, (x, y, column, row) => {
      const cx = x + size / 2 + Random.range(-0.05, 0.05);
      const cy = y + size / 2 + Random.range(-0.05, 0.05);
      const r = Random.range(0.12, 0.21);
      const turn = Random.range(0, Math.PI * 2);
      ctx.fillStyle = inks[Random.weighted([0, 4, 3, 2])];
      const char = Random.pick(text.split('')) as string;
      const kind = (((column + row * 2) % 5) + 5) % 5;
      if (kind === 0) letter(ctx, char, cx, cy, r * 2.4, turn);
      else if (kind === 1) polygon(ctx, cx, cy, r, 3, turn);
      else if (kind === 2) polygon(ctx, cx, cy, r, 4, turn);
      else if (kind === 3) polygon(ctx, cx, cy, r * 0.85, 96, 0);
      else {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(turn);
        ctx.fillRect(-0.24, -0.025, 0.48, 0.05);
        ctx.restore();
      }
    });
  },
};

function drawScene({ seed, scene, text = 'GENUARY' }: InversionConfig, inks: Inks) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = inks[0];
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  ctx.translate(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2);
  ctx.scale(TEXTURE_SIZE / 2 / EXTENT, TEXTURE_SIZE / 2 / EXTENT);
  // A round drawing leaves a round patch of plain ground in the middle of each mirror.
  ctx.beginPath();
  ctx.arc(0, 0, EXTENT * 0.98, 0, Math.PI * 2);
  ctx.clip();
  Random.setSeed(`${seed}-scene`);
  scenes[scene](ctx, inks, text);
  return canvas;
}

const toRgb = converter('rgb');
const rgbOf = (hex: string) => {
  const c = toRgb(hex)!;
  return [c.r, c.g, c.b];
};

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

#define MIRRORS ${MIRRORS}
#define MAX_STEPS 30
#define PI 3.14159265359
#define EXTENT ${EXTENT.toFixed(1)}

uniform vec3 uMirrors[MIRRORS]; // xy = centre, z = distance to the furthest corner
uniform vec2 uShapes[MIRRORS];  // x = sides (0 is a circle), y = turn
uniform vec3 uGrounds[2];
uniform sampler2D uOutside;
uniform sampler2D uInside;
uniform float uTurn;
in vec2 vPos;
out vec4 outColor;

/** Distance from mirror i's centre to its edge, in the direction of d. */
float edgeAt(int i, vec2 d) {
  float r = uMirrors[i].z;
  float sides = uShapes[i].x;
  if (sides < 0.5) return r;
  float wedge = 2.0 * PI / sides;
  float a = mod(atan(d.y, d.x) - uShapes[i].y, wedge) - wedge * 0.5;
  return r * cos(wedge * 0.5) / cos(a);
}

/**
 * Reflect p out of the mirrors and return how many reflections it took. 'scale' ends as how
 * much the drawing is shrunk there. A square or triangle uses the circle's rule, with the
 * distance to its own edge as the radius, so its corners put creases in the reflection.
 */
int fold(inout vec2 p, out float scale) {
  scale = 1.0;
  for (int n = 0; n < MAX_STEPS; n++) {
    bool moved = false;
    for (int i = 0; i < MIRRORS; i++) {
      vec2 d = p - uMirrors[i].xy;
      float r = edgeAt(i, d);
      float dd = max(dot(d, d), 1e-10);
      if (dd < r * r) {
        p = uMirrors[i].xy + d * r * r / dd;
        scale *= r * r / dd;
        moved = true;
        break;
      }
    }
    if (!moved) return n;
  }
  return MAX_STEPS;
}

vec3 shade(vec2 p, float pixel) {
  float scale;
  int layer = fold(p, scale) % 2;
  if (length(p) > EXTENT) return uGrounds[layer];
  float c = cos(uTurn);
  float s = sin(uTurn);
  vec2 uv = mat2(c, s, -s, c) * p / EXTENT * 0.5 + 0.5;
  // Pick the mipmap by hand: neighbouring pixels can land far apart, which fools the GPU.
  float texels = scale * pixel * ${TEXTURE_SIZE}.0 / (2.0 * EXTENT);
  float lod = log2(max(texels, 1.0));
  return layer == 0 ? textureLod(uOutside, uv, lod).rgb : textureLod(uInside, uv, lod).rgb;
}

void main() {
  vec2 dx = dFdx(vPos) * 0.25;
  vec2 dy = dFdy(vPos) * 0.25;
  float pixel = length(dx) * 2.0;
  vec3 c = shade(vPos + dx + dy, pixel) + shade(vPos + dx - dy, pixel)
         + shade(vPos - dx + dy, pixel) + shade(vPos - dx - dy, pixel);
  outColor = vec4(c / 4.0, 1.0);
}
`;

/** Lay out an inversion on the sketch's canvas and draw it every frame. */
export function mountInversion(
  config: InversionConfig,
  { wrap, canvas, width, height, pixelRatio }: WebGL2Props,
) {
  Random.setSeed(config.seed);
  console.log('seed:', Random.getSeed());
  const mirrors = placeMirrors(config.mirrorSides);
  const { outside, inside } = pickInks();

  const renderer = new Renderer({ canvas, width, height, dpr: pixelRatio });
  const gl = renderer.gl;
  const textureOf = (inks: Inks) =>
    new Texture(gl, {
      // ogl's types leave out canvases, which WebGL accepts.
      image: drawScene(config, inks) as unknown as HTMLImageElement,
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
    });
  const program = new Program(gl, {
    vertex: vert,
    fragment: frag,
    uniforms: {
      uMirrors: { value: mirrors.map((m) => [m.x, m.y, m.r]) },
      uShapes: { value: mirrors.map((m) => [m.sides, m.turn]) },
      uGrounds: { value: [rgbOf(outside[0]), rgbOf(inside[0])] },
      uOutside: { value: textureOf(outside) },
      uInside: { value: textureOf(inside) },
      uTurn: { value: 0 },
    },
  });
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });

  wrap.render = ({ playhead }) => {
    program.uniforms.uTurn.value = playhead * Math.PI * 2;
    renderer.render({ scene: mesh });
  };
};

export const settings: SketchSettings = {
  mode: 'webgl2',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 20000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
  attributes: { preserveDrawingBuffer: true },
};
