import { ssam } from 'ssam';
import type { Sketch, SketchSettings } from 'ssam';
import { Mesh, Program, Renderer, RenderTarget, Texture, Triangle } from 'ogl';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { createNaleeSystem, makeDomain } from '..';
import type { DomainToWorld, Walker } from '..';

// Nalee pipes with an iridescent fill, after Zach Lieberman's soft blobs.
//
// Nothing here is lit. Values are pinned to the outline of each pipe and
// diffused inwards until they settle (Laplace's equation, as in diffusion
// curves), so bands run along the pipe, bunch on the inside of a bend and curl
// round the caps. The settled value then runs through a cosine palette with the
// channels slightly out of step, which is where the blue and orange fringes
// come from.
//
// Three passes. The field pass runs only when the layout changes and stores
// where each pixel sits on the nearest pipe. The solve pass runs a few times a
// frame at half size: a harmonic function equals its own average round any
// circle, so each step replaces a pixel with the average round the largest
// circle that fits in the pipe. The colour pass maps the result to the canvas.

type Format = 'square' | 'reel';

interface FormatSettings {
  dimensions: [number, number];
  /** Grid steps; one more node than this each way. Low = chunky. */
  resolution: [number, number];
  /** Horizontal lean per vertical step. Taller grids lean further overall. */
  shear: number;
}

const FORMATS: Record<Format, FormatSettings> = {
  square: { dimensions: [1080, 1080], resolution: [4, 5], shear: 0.2 },
  reel: { dimensions: [1080, 1920], resolution: [5, 10], shear: 0.1 },
};

const query = new URLSearchParams(window.location.search);
/** The panel switches it live; `?format=reel` opens in it. */
const initialFormat: Format = query.get('format') === 'reel' ? 'reel' : 'square';

const config = {
  format: initialFormat,
  resolution: FORMATS[initialFormat].resolution,
  walkerCount: 3,
  padding: 0.09,
  shear: FORMATS[initialFormat].shear,
  /** Pipe thickness as a fraction of the grid pitch. Much past 0.7 the inside
   * of a leaning bend closes to a point; a high `wander` then streaks from it. */
  thickness: 0.9,
  /** Difference in value between the two sides of a pipe. */
  across: 1.04,
  /** How much the value wanders along the outline. */
  wander: 0.2,
  /** Length of that wander; higher = more, shorter bands. */
  frequency: 0.26,
  /** Phase step between red, green and blue. 0 = greyscale. */
  split: 0.14,
  contrast: 1,
  grain: 0.08,
  /** Whole palette cycles per loop. */
  drift: -2,
};

/** Solve steps per frame. The first guess is close, so few are needed. */
const SOLVE_STEPS = 20;
const SOLVE_SCALE = 0.5;

/** Two texels: a line (a → b) or an arc (centre, radius, angles). */
interface Primitive {
  kind: 'line' | 'arc';
  /** line: ax, ay, bx, by · arc: cx, cy, start angle, sweep */
  shape: [number, number, number, number];
  radius: number;
  /** Distance along the walker at which the primitive starts. */
  start: number;
}

interface Layout {
  primitives: Primitive[];
  pitch: number;
}

const vert = /* glsl */ `#version 300 es
  in vec2 position;
  void main() {
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

// Output: x = signed distance to the outline in pixels (negative inside),
// y = distance along, z = across (-1 … 1 between the two sides),
// w = distance from the centreline. y to w are in units of pipe radius.
const fieldFrag = /* glsl */ `#version 300 es
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uPrimitives;
  uniform int uCount;
  uniform float uDpr;
  uniform float uRadius;
  out vec4 outColor;

  const float TAU = 6.28318530718;

  void main() {
    vec2 p = gl_FragCoord.xy / uDpr;
    float best = 1e9;
    vec4 result = vec4(1e3, 0.0, 0.0, 1.0);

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
      } else {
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
      }

      vec2 d = p - closest;
      float edge = length(d) - uRadius;
      if (edge < best) {
        best = edge;
        d /= uRadius;
        // Running on past a cap keeps the values continuous round it.
        result = vec4(edge, (info.z + along) / uRadius + dot(d, tangent),
          tangent.x * d.y - tangent.y * d.x, length(d));
      }
    }
    outColor = result;
  }
`;

// Output: x = palette position, y = local contrast.
const solveFrag = /* glsl */ `#version 300 es
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uField;
  uniform sampler2D uPrevious;
  uniform vec2 uSize;
  uniform int uStep;
  uniform float uPhase;
  uniform float uAcross;
  uniform float uWander;
  uniform float uFrequency;
  out vec4 outColor;

  const float TAU = 6.28318530718;
  const int SAMPLES = 12;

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

  vec2 outline(float along, float across) {
    vec2 orbit = vec2(cos(uPhase), sin(uPhase));
    vec2 q = vec2(along * uFrequency, across * 0.6);
    float value = noise(q + orbit * 0.35)
      + 0.5 * noise(q * 2.1 - orbit.yx * 0.3 + 40.0);
    float strength = noise(q * 0.8 + orbit.yx * 0.25 + 90.0);
    return vec2(across * uAcross * 0.5 + value * uWander, strength);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / uSize;
    vec4 field = texture(uField, uv);
    vec2 texel = 1.0 / uSize;
    float room = -field.x * ${SOLVE_SCALE.toFixed(2)};

    // On the outline and beyond, the value is fixed.
    if (room < 1.0) {
      outColor = vec4(outline(field.y, field.z / max(field.w, 1e-3)), 0.0, 1.0);
      return;
    }
    if (uStep == 0) {
      outColor = vec4(outline(field.y, field.z), 0.0, 1.0);
      return;
    }

    vec2 sum = vec2(0.0);
    for (int i = 0; i < SAMPLES; i++) {
      float angle = (float(i) + float(uStep) * 0.382) / float(SAMPLES) * TAU;
      sum += texture(uPrevious, uv + vec2(cos(angle), sin(angle)) * room * texel).xy;
    }
    outColor = vec4(sum / float(SAMPLES), 0.0, 1.0);
  }
`;

const colorFrag = /* glsl */ `#version 300 es
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D uField;
  uniform sampler2D uSolved;
  uniform vec2 uSize;
  uniform float uDpr;
  uniform float uPhase;
  uniform float uSplit;
  uniform float uContrast;
  uniform float uGrain;
  uniform float uDrift;
  out vec4 outColor;

  const float TAU = 6.28318530718;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / uSize;
    float edge = texture(uField, uv).x;
    vec2 solved = texture(uSolved, uv).xy;

    vec3 phase = solved.x + vec3(-1.0, 0.0, 1.0) * uSplit;
    vec3 wave = 0.5 + 0.5 * cos(TAU * phase + uPhase * uDrift);
    // Lift the middle so darks are narrow lines between broad pale bands.
    wave = pow(max(wave, 0.0), vec3(0.7));
    // Where the contrast drops, the bands sink into slate or a dusty pink.
    float strength = uContrast * mix(0.3, 1.0, smoothstep(0.25, 0.75, solved.y));
    vec3 rest = mix(vec3(0.27, 0.34, 0.36), vec3(0.76, 0.66, 0.64), wave.g);
    vec3 color = mix(rest, wave * vec3(0.94, 0.85, 0.86), strength);

    vec2 cell = floor(gl_FragCoord.xy / uDpr * 1.5);
    color += (hash(cell) + hash(cell + 71.0) - 1.0) * uGrain;

    float cover = 1.0 - smoothstep(-0.5, 0.5, edge * uDpr);
    outColor = vec4(clamp(color, 0.0, 1.0) * cover, 1.0);
  }
`;

let seed = query.get('seed') ?? Random.getRandomSeed();

export const sketch: Sketch<'webgl2'> = ({ wrap, canvas, pixelRatio, ...props }) => {
  let { width, height } = props;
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
    },
    depthTest: false,
  });
  const fieldMesh = new Mesh(gl, { geometry, program: fieldProgram });

  const getSolveSize = (): [number, number] => [
    Math.round(width * SOLVE_SCALE),
    Math.round(height * SOLVE_SCALE),
  ];
  const solveSize = getSolveSize();
  let [previous, next] = Array.from(
    { length: 2 },
    () =>
      new RenderTarget(gl, {
        width: solveSize[0],
        height: solveSize[1],
        type: gl.HALF_FLOAT,
        format: gl.RGBA,
        internalFormat: gl.RGBA16F,
        minFilter: gl.LINEAR,
        magFilter: gl.LINEAR,
        depth: false,
      }),
  );

  const solveProgram = new Program(gl, {
    vertex: vert,
    fragment: solveFrag,
    uniforms: {
      uField: { value: fieldTarget.texture },
      uPrevious: { value: previous.texture },
      uSize: { value: solveSize },
      uStep: { value: 0 },
      uPhase: { value: 0 },
      uAcross: { value: config.across },
      uWander: { value: config.wander },
      uFrequency: { value: config.frequency },
    },
    depthTest: false,
  });
  const solveMesh = new Mesh(gl, { geometry, program: solveProgram });

  const colorProgram = new Program(gl, {
    vertex: vert,
    fragment: colorFrag,
    uniforms: {
      uField: { value: fieldTarget.texture },
      uSolved: { value: previous.texture },
      uSize: { value: [width * pixelRatio, height * pixelRatio] },
      uDpr: { value: pixelRatio },
      uPhase: { value: 0 },
      uSplit: { value: config.split },
      uContrast: { value: config.contrast },
      uGrain: { value: config.grain },
      uDrift: { value: config.drift },
    },
    depthTest: false,
  });
  const colorMesh = new Mesh(gl, { geometry, program: colorProgram });

  function updateLayout(): void {
    const { primitives, pitch } = makeLayout(seed, width, height);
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
    renderer.render({ scene: fieldMesh, target: fieldTarget });
  }

  function updateFormat(): void {
    const { dimensions, resolution, shear } = FORMATS[config.format];
    [width, height] = dimensions;
    config.resolution = resolution;
    config.shear = shear;

    const solveSize = getSolveSize();
    renderer.setSize(width, height);
    fieldTarget.setSize(width * pixelRatio, height * pixelRatio);
    previous.setSize(...solveSize);
    next.setSize(...solveSize);
    solveProgram.uniforms.uSize.value = solveSize;
    colorProgram.uniforms.uSize.value = [width * pixelRatio, height * pixelRatio];
    updateLayout();
    pane.refresh();

    // Exports take their size from ssam; the event has it fit the new shape to the page.
    props.update({ dimensions });
    window.dispatchEvent(new Event('resize'));
  }

  // Starts from scratch every frame, so an export matches what plays.
  function solve(phase: number): void {
    solveProgram.uniforms.uPhase.value = phase;
    solveProgram.uniforms.uAcross.value = config.across;
    solveProgram.uniforms.uWander.value = config.wander;
    solveProgram.uniforms.uFrequency.value = config.frequency;
    for (let i = 0; i <= SOLVE_STEPS; i++) {
      solveProgram.uniforms.uStep.value = i;
      solveProgram.uniforms.uPrevious.value = previous.texture;
      renderer.render({ scene: solveMesh, target: next });
      [previous, next] = [next, previous];
    }
  }

  pane
    .addBinding(config, 'format', { options: { square: 'square', reel: 'reel' } })
    .on('change', updateFormat);
  pane
    .addBinding(config, 'thickness', { min: 0.5, max: 0.96, step: 0.01 })
    .on('change', updateLayout);
  pane.addBinding(config, 'shear', { min: -0.4, max: 0.4, step: 0.01 }).on('change', updateLayout);
  pane.addBinding(config, 'across', { min: 0, max: 3, step: 0.01 });
  pane.addBinding(config, 'wander', { min: 0, max: 6, step: 0.01 });
  pane.addBinding(config, 'frequency', { min: 0.05, max: 1, step: 0.01 });
  pane.addBinding(config, 'split', { min: 0, max: 0.33, step: 0.005 });
  pane.addBinding(config, 'contrast', { min: 0, max: 1, step: 0.01 });
  pane.addBinding(config, 'grain', { min: 0, max: 0.3, step: 0.01 });
  pane.addBinding(config, 'drift', { min: -2, max: 2, step: 1 });
  pane.addButton({ title: 'New layout' }).on('click', () => {
    seed = Random.getRandomSeed();
    updateLayout();
  });

  updateLayout();

  wrap.render = ({ playhead }) => {
    const phase = playhead * Math.PI * 2;
    solve(phase);
    colorProgram.uniforms.uSolved.value = previous.texture;
    colorProgram.uniforms.uPhase.value = phase;
    colorProgram.uniforms.uSplit.value = config.split;
    colorProgram.uniforms.uContrast.value = config.contrast;
    colorProgram.uniforms.uGrain.value = config.grain;
    colorProgram.uniforms.uDrift.value = config.drift;
    renderer.render({ scene: colorMesh });
  };
};

export const settings: SketchSettings = {
  mode: 'webgl2',
  dimensions: FORMATS[initialFormat].dimensions,
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 12000,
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

  // A walker that dies on its first cell has no direction, so its cell stays empty.
  const lines = system.walkers
    .filter((walker: Walker) => walker.path.length > 1)
    .map((walker: Walker) => walker.path.map(({ x, y }) => domainToWorld(x, y)));

  return {
    // Spread the walkers out along the noise so no two share bands.
    primitives: lines.flatMap((line, i) => lineToPrimitives(line, pitch, i * pitch * 40)),
    pitch,
  };
}

// Straight runs joined by arcs. Each corner is cut back half a step, the most
// it can take without running into the next corner.
function lineToPrimitives(points: Point[], pitch: number, offset: number): Primitive[] {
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
  const kinds = { line: 0, arc: 1 };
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
