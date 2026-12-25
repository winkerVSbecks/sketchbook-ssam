import { ssam } from 'ssam';
import type { Sketch, SketchSettings } from 'ssam';
import { Mesh, Program, Renderer, RenderTarget, Texture, Triangle } from 'ogl';
import Random from 'canvas-sketch-util/random';
import { converter } from 'culori';
import { Pane } from 'tweakpane';
import { createNaleeSystem, makeDomain } from '..';
import type { DomainToWorld, Walker } from '..';

// Nalee as liquid chrome lettering, after turn-of-the-millennium tour logos:
// a coarse grid sheared into an italic, filled with fat pipes. A walker that
// dies on its first cell has no direction to be a pipe in, so it becomes a
// four-pointed star.
//
// Two passes. The field pass runs only when the layout changes and stores, per
// pixel, where it sits on the nearest pipe (across and along). The chrome pass
// runs every frame: it inflates that into a normal and looks up a streaked
// horizon, with the streaks laid along the pipe so they follow it round bends.

/** Page lightness for each background. */
const GROUNDS = { white: 1, pale: 0.92, dark: 0.16 };

const config = {
  /** Grid steps; one more node than this each way. Low = chunky. */
  resolution: [4, 5],
  walkerCount: 3,
  padding: 0.09,
  /** Horizontal lean per vertical step. */
  shear: 0.2,
  /** Pipe thickness as a fraction of the grid pitch. Past ≈0.82 the inside of a
   * leaning bend is tighter than the pipe and starts to pinch. */
  thickness: 0.82,
  hue: 285,
  chroma: 0.13,
  /** Lightness of the page, tinted with `hue`. */
  ground: GROUNDS.dark,
  streaks: 0.75,
  glow: 0.6,
};

const MAX_GLINTS = 3;

/** One texel row pair: a line (a → b) or an arc (centre, radius, angles). */
interface Primitive {
  kind: 'line' | 'arc' | 'star';
  /** line: ax, ay, bx, by · arc: cx, cy, start angle, sweep · star: cx, cy */
  shape: [number, number, number, number];
  radius: number;
  /** Distance along the walker at which the primitive starts. */
  start: number;
}

interface Layout {
  primitives: Primitive[];
  glints: Point[];
  pitch: number;
}

const vert = /* glsl */ `#version 300 es
  in vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

// Output: xy = direction from the centreline × distance (1 at the pipe's edge),
// z = distance along, w = signed distance across. All in units of pipe radius.
const fieldFrag = /* glsl */ `#version 300 es
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uPrimitives;
  uniform int uCount;
  uniform float uDpr;
  uniform float uRadius;
  uniform float uStar;
  out vec4 outColor;

  const float TAU = 6.28318530718;

  void main() {
    vec2 p = gl_FragCoord.xy / uDpr;
    float best = 1e9;
    vec4 result = vec4(1e3, 0.0, 0.0, 0.0);

    for (int i = 0; i < uCount; i++) {
      vec4 shape = texelFetch(uPrimitives, ivec2(0, i), 0);
      vec4 info = texelFetch(uPrimitives, ivec2(1, i), 0);
      vec2 closest;
      vec2 tangent;
      float along;

      if (info.x < 0.5) {
        vec2 ab = shape.zw - shape.xy;
        float len = length(ab);
        tangent = ab / max(len, 1e-4);
        along = clamp(dot(p - shape.xy, tangent), 0.0, len);
        closest = shape.xy + tangent * along;
      } else if (info.x < 1.5) {
        vec2 q = p - shape.xy;
        float dir = sign(shape.w);
        float sweep = abs(shape.w);
        // Centre the wrap on the arc's middle so both ends clamp correctly.
        float a = (atan(q.y, q.x) - shape.z) * dir - sweep * 0.5;
        a = clamp(a - TAU * round(a / TAU), -sweep * 0.5, sweep * 0.5) + sweep * 0.5;
        float angle = shape.z + a * dir;
        vec2 radial = vec2(cos(angle), sin(angle));
        closest = shape.xy + radial * info.y;
        tangent = vec2(-radial.y, radial.x) * dir;
        along = a * info.y;
      } else {
        // Superellipse with concave sides; f = 1 on the outline.
        vec2 q = (p - shape.xy) / uStar;
        vec2 m = abs(q) + 1e-3;
        vec2 root = sqrt(m);
        float f = (root.x + root.y) * (root.x + root.y);
        vec2 grad = (root.x + root.y) / root * sign(q);
        float edge = (f - 1.0) / length(grad) * uStar;
        if (edge < best) {
          best = edge;
          // Inside, height falls from the centre; outside, keep true distance.
          float t = edge < 0.0 ? max(f, 1.0 + edge / uRadius) : 1.0 + edge / uRadius;
          vec2 d = normalize(grad) * t;
          result = vec4(d, info.z / uRadius + q.x + q.y, d.x);
        }
        continue;
      }

      vec2 d = p - closest;
      float edge = length(d) - uRadius;
      if (edge < best) {
        best = edge;
        d /= uRadius;
        // Past a cap the pipe keeps going as far as the streaks are concerned.
        result = vec4(d, (info.z + along) / uRadius + dot(d, tangent),
          tangent.x * d.y - tangent.y * d.x);
      }
    }
    outColor = result;
  }
`;

const chromeFrag = /* glsl */ `#version 300 es
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uField;
  uniform vec3 uRamp[5];
  uniform vec3 uHaze;
  uniform vec3 uGround;
  uniform vec2 uGlints[${MAX_GLINTS}];
  uniform int uGlintCount;
  uniform float uDpr;
  uniform float uRadius;
  uniform float uPhase;
  uniform float uStreaks;
  uniform float uGlow;
  out vec4 outColor;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(
      mix(hash(i), hash(i + vec2(1, 0)), f.x),
      mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
      sum += amp * noise(p);
      p = mat2(1.6, 0.5, -0.5, 1.6) * p + 17.3;
      amp *= 0.5;
    }
    return sum / 0.97;
  }

  // 0 = black … 4 = white
  vec3 ramp(float x) {
    x = clamp(x, 0.0, 3.999);
    int i = int(x);
    return mix(uRamp[i], uRamp[i + 1], smoothstep(0.0, 1.0, fract(x)));
  }

  // The room the chrome reflects: white overhead, violet sky down to a bright
  // horizon, a hard black ground line, then a floor that lifts to pale again.
  float room(float e, float soft) {
    float sky = mix(4.0, 2.1, smoothstep(0.02, 0.45, e));
    sky = mix(sky, 4.0, smoothstep(0.5, 0.85, e));
    float ground = mix(0.0, 1.5, smoothstep(0.0, 0.3, -e));
    ground = mix(ground, 3.7, smoothstep(0.3, 0.8, -e));
    return mix(ground, sky, smoothstep(-soft, soft, e));
  }

  void main() {
    vec4 field = texture(uField, gl_FragCoord.xy / vec2(textureSize(uField, 0)));
    vec2 p = gl_FragCoord.xy / uDpr;
    float t = length(field.xy);
    float edge = (t - 1.0) * uRadius;

    // Flat-topped inflation: most of the turn happens near the rim.
    vec2 dir = field.xy / max(t, 1e-4);
    float tilt = pow(min(t, 1.0), 1.5) * 1.35;
    vec3 n = vec3(dir * sin(tilt), cos(tilt));

    // Liquid: a slow swell plus fine streaks, both stretched along the pipe.
    vec2 orbit = vec2(cos(uPhase), sin(uPhase));
    vec2 flow = vec2(field.z * 0.3, field.w * 1.3);
    float swell = fbm(flow + orbit * 0.22);
    float fine = fbm(vec2(field.z * 0.55, field.w * 5.0) + swell * 2.6 - orbit.yx * 0.18 + 40.0);

    vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
    float e = dot(r, normalize(vec3(-0.45, 1.0, 0.25)));
    // Streaks meet a cap end-on and would fray its reflection, so calm them there.
    float cap = sqrt(max(t * t - field.w * field.w, 0.0));
    float streaks = uStreaks * mix(1.0, 0.25, smoothstep(0.0, 0.6, cap));
    e += (swell - 0.5) * 1.5 * uStreaks + (fine - 0.5) * 1.3 * streaks;
    float tone = room(e, clamp(fwidth(e), 0.025, 0.2));

    // Thin frayed lines where the fine noise crosses its middle.
    tone += (smoothstep(0.52, 0.66, fine) - (1.0 - smoothstep(0.34, 0.48, fine))) * 1.1 * streaks;

    // The rim catches the light, then closes with a dark hairline.
    tone = mix(tone, 3.7, smoothstep(0.88, 0.96, t) * 0.75);
    tone = mix(tone, 0.9, smoothstep(-2.2, -0.8, edge) * 0.75);
    vec3 chrome = ramp(tone);

    // Overhead softbox: a clean highlight on the upper-left shoulder.
    vec3 h = normalize(normalize(vec3(-0.5, 0.75, 0.9)) + vec3(0.0, 0.0, 1.0));
    chrome += pow(max(dot(n, h), 0.0), 90.0) * 0.7;

    float haze = 0.0;
    float flare = 0.0;
    for (int i = 0; i < uGlintCount; i++) {
      vec2 g = (p - uGlints[i]) / uRadius;
      float pulse = 0.8 + 0.2 * sin(uPhase + float(i) * 2.1);
      float d2 = dot(g, g);
      haze += exp(-d2 * 0.28) * pulse;
      // Two crossed needles and a hot core.
      flare += (exp(-d2 * 7.0)
        + exp(-abs(g.x) * 2.2 - g.y * g.y * 900.0)
        + exp(-abs(g.y) * 1.5 - g.x * g.x * 900.0)) * pulse;
    }

    vec3 page = mix(uGround, uHaze, min(haze, 1.0) * uGlow);
    float cover = 1.0 - smoothstep(-0.5, 0.5, edge * uDpr);
    vec3 color = mix(page, chrome, cover);
    color = mix(color, vec3(1.0), clamp(flare * uGlow * 1.4, 0.0, 1.0));
    outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

let seed = new URLSearchParams(window.location.search).get('seed') ?? Random.getRandomSeed();

export const sketch: Sketch<'webgl2'> = ({ wrap, canvas, width, height, pixelRatio, ...props }) => {
  const pane = new Pane() as any;
  pane.containerElem_.style.zIndex = 1;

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

  const renderer = new Renderer({ canvas, width, height, dpr: pixelRatio, webgl: 2 });
  const gl = renderer.gl as WebGL2RenderingContext & typeof renderer.gl;
  gl.getExtension('EXT_color_buffer_float');

  const geometry = new Triangle(gl);
  const fieldTarget = new RenderTarget(gl, {
    width: width * pixelRatio,
    height: height * pixelRatio,
    type: gl.FLOAT,
    format: gl.RGBA,
    internalFormat: gl.RGBA32F,
    minFilter: gl.NEAREST,
    magFilter: gl.NEAREST,
    depth: false,
  });

  const fieldProgram = new Program(gl, {
    vertex: vert,
    fragment: fieldFrag,
    uniforms: {
      uPrimitives: { value: new Texture(gl) },
      uCount: { value: 0 },
      uDpr: { value: pixelRatio },
      uRadius: { value: 1 },
      uStar: { value: 1 },
    },
    depthTest: false,
  });
  const fieldMesh = new Mesh(gl, { geometry, program: fieldProgram });

  const chromeProgram = new Program(gl, {
    vertex: vert,
    fragment: chromeFrag,
    uniforms: {
      uField: { value: fieldTarget.texture },
      uRamp: { value: [] as number[][] },
      uHaze: { value: [1, 1, 1] },
      uGround: { value: [1, 1, 1] },
      uGlints: { value: Array.from({ length: MAX_GLINTS }, () => [0, 0]) },
      uGlintCount: { value: 0 },
      uDpr: { value: pixelRatio },
      uRadius: { value: 1 },
      uPhase: { value: 0 },
      uStreaks: { value: config.streaks },
      uGlow: { value: config.glow },
    },
    depthTest: false,
  });
  const chromeMesh = new Mesh(gl, { geometry, program: chromeProgram });

  function updateLayout(): void {
    const { primitives, glints, pitch } = makeLayout(seed, width, height);
    const radius = (pitch * config.thickness) / 2;

    gl.deleteTexture(fieldProgram.uniforms.uPrimitives.value.texture);
    fieldProgram.uniforms.uPrimitives.value = new Texture(gl, {
      image: packPrimitives(primitives),
      width: 2,
      height: primitives.length,
      type: gl.FLOAT,
      format: gl.RGBA,
      internalFormat: gl.RGBA32F,
      minFilter: gl.NEAREST,
      magFilter: gl.NEAREST,
      generateMipmaps: false,
      flipY: false,
    });
    fieldProgram.uniforms.uCount.value = primitives.length;
    fieldProgram.uniforms.uRadius.value = radius;
    fieldProgram.uniforms.uStar.value = pitch * 0.56;
    renderer.render({ scene: fieldMesh, target: fieldTarget });

    chromeProgram.uniforms.uRadius.value = radius;
    chromeProgram.uniforms.uGlintCount.value = glints.length;
    chromeProgram.uniforms.uGlints.value = Array.from(
      { length: MAX_GLINTS },
      (_, i) => glints[i] ?? [0, 0],
    );
  }

  function updateColors(): void {
    const { ramp, haze, ground } = chromeColors(config.hue, config.chroma, config.ground);
    chromeProgram.uniforms.uRamp.value = ramp;
    chromeProgram.uniforms.uHaze.value = haze;
    chromeProgram.uniforms.uGround.value = ground;
  }

  pane
    .addBinding(config, 'thickness', { min: 0.5, max: 0.96, step: 0.01 })
    .on('change', updateLayout);
  pane.addBinding(config, 'shear', { min: -0.4, max: 0.4, step: 0.01 }).on('change', updateLayout);
  pane.addBinding(config, 'hue', { min: 0, max: 360, step: 1 }).on('change', updateColors);
  pane.addBinding(config, 'chroma', { min: 0, max: 0.2, step: 0.005 }).on('change', updateColors);
  pane.addBinding(config, 'ground', { options: GROUNDS }).on('change', updateColors);
  pane.addBinding(config, 'streaks', { min: 0, max: 1.5, step: 0.01 });
  pane.addBinding(config, 'glow', { min: 0, max: 1, step: 0.01 });
  pane.addButton({ title: 'New layout' }).on('click', () => {
    seed = Random.getRandomSeed();
    updateLayout();
  });

  updateLayout();
  updateColors();

  wrap.render = ({ playhead }) => {
    chromeProgram.uniforms.uPhase.value = playhead * Math.PI * 2;
    chromeProgram.uniforms.uStreaks.value = config.streaks;
    chromeProgram.uniforms.uGlow.value = config.glow;
    renderer.render({ scene: chromeMesh });
  };
};

export const settings: SketchSettings = {
  mode: 'webgl2',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 8000,
  framesFormat: ['mp4'],
  playFps: 60,
  exportFps: 60,
  // Exports read the canvas outside the frame that drew it.
  attributes: { preserveDrawingBuffer: true },
};

ssam(sketch, settings);

// World space is y-up CSS pixels, matching gl_FragCoord / dpr.
function makeLayout(seed: string, width: number, height: number): Layout {
  Random.setSeed(seed);
  console.log('seed', seed);

  const [cols, rows] = config.resolution;
  const lean = Math.abs(config.shear) * rows;
  const pitch = Math.min(
    (width * (1 - 2 * config.padding)) / (cols + lean + config.thickness),
    (height * (1 - 2 * config.padding)) / (rows + config.thickness),
  );
  const domainToWorld: DomainToWorld = (x, y) => [
    width / 2 + (x - cols / 2 - (y - rows / 2) * config.shear) * pitch,
    height / 2 - (y - rows / 2) * pitch,
  ];

  const system = createNaleeSystem(
    makeDomain(config.resolution, domainToWorld),
    {
      resolution: config.resolution,
      size: pitch * config.thickness,
      stepSize: pitch,
      walkerCount: config.walkerCount,
      flat: true,
      padding: config.padding,
      pathStyle: 'solidStyle',
      quiet: true,
    },
    domainToWorld,
  );

  const lines = system.walkers.map((walker: Walker) =>
    walker.path.map(({ x, y }) => domainToWorld(x, y)),
  );
  const pipes = lines.filter((line) => line.length > 1);

  // Glints sit on the shoulder of a cap that faces the light.
  const shoulder = pitch * config.thickness * 0.24;

  return {
    // Spread the walkers out along the noise so no two share streaks.
    primitives: lines.flatMap((line, i) => lineToPrimitives(line, pitch, i * pitch * 40)),
    glints: Random.shuffle(pipes.map((line) => line[line.length - 1]))
      .slice(0, MAX_GLINTS - 1)
      .map(([x, y]: Point): Point => [x - shoulder, y + shoulder]),
    pitch,
  };
}

// Straight runs joined by arcs. Each corner is cut back half a step, the most
// it can take without running into the next corner.
function lineToPrimitives(points: Point[], pitch: number, offset: number): Primitive[] {
  if (points.length === 1) {
    const [x, y] = points[0];
    return [{ kind: 'star', shape: [x, y, 0, 0], radius: 0, start: offset }];
  }

  const primitives: Primitive[] = [];
  let start = offset;
  let from = points[0];

  const addLine = (to: Point): void => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 1e-3) return;
    primitives.push({ kind: 'line', shape: [...from, ...to], radius: 0, start });
    start += length;
  };

  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i];
    const a = unit(points[i - 1], corner);
    const b = unit(corner, points[i + 1]);
    const cross = a[0] * b[1] - a[1] * b[0];
    if (Math.abs(cross) < 1e-3) continue;

    const turn = Math.atan2(cross, a[0] * b[0] + a[1] * b[1]);
    const cut = pitch / 2;
    const radius = cut / Math.tan(Math.abs(turn) / 2);
    const side = Math.sign(turn);
    const entry: Point = [corner[0] - a[0] * cut, corner[1] - a[1] * cut];
    const centre: Point = [entry[0] - a[1] * radius * side, entry[1] + a[0] * radius * side];

    addLine(entry);
    primitives.push({
      kind: 'arc',
      shape: [...centre, Math.atan2(entry[1] - centre[1], entry[0] - centre[0]), turn],
      radius,
      start,
    });
    start += radius * Math.abs(turn);
    from = [corner[0] + b[0] * cut, corner[1] + b[1] * cut];
  }

  addLine(points[points.length - 1]);
  return primitives;
}

function unit(from: Point, to: Point): Point {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
}

function packPrimitives(primitives: Primitive[]): Float32Array {
  const kinds = { line: 0, arc: 1, star: 2 };
  return new Float32Array(
    primitives.flatMap(({ kind, shape, radius, start }) => [
      ...shape,
      kinds[kind],
      radius,
      start,
      0,
    ]),
  );
}

// Black to white through one hue; the middle stops carry the colour.
function chromeColors(
  hue: number,
  chroma: number,
  ground: number,
): { ramp: number[][]; haze: number[]; ground: number[] } {
  const toRgb = converter('rgb');
  const rgb = (l: number, c: number, h: number): number[] => {
    const { r, g, b } = toRgb({ mode: 'oklch', l, c, h });
    return [r, g, b].map((v) => Math.min(1, Math.max(0, v)));
  };
  return {
    ramp: [
      rgb(0.1, chroma * 0.3, hue),
      rgb(0.4, chroma, hue - 5),
      rgb(0.64, chroma * 0.85, hue),
      rgb(0.86, chroma * 0.45, hue + 8),
      rgb(0.995, chroma * 0.02, hue),
    ],
    haze: rgb(0.82, chroma * 0.75, hue + 25),
    // White stays neutral; the tint deepens as the page darkens.
    ground: rgb(ground, chroma * 0.55 * Math.sqrt(1 - ground), hue),
  };
}
