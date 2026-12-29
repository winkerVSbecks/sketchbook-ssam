import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { converter, formatHex, interpolate, wcagContrast } from 'culori';
import { logColors, randomPalette } from '../../colors';
import {
  JOINTS,
  TRUE_CELLS,
  calibrate,
  edges,
  gaps,
  isTrue,
  loosen,
  readJoint,
  type Edge,
  type Part,
  type Step,
} from './solver';

/**
 * A Sri Yantra that calibrates itself. Yantra means device.
 *
 * Nine triangles start loose and are adjusted, one crossing at a time, until every
 * crossing that three lines should share is shared. Nothing in the drawing knows
 * the 43 small triangles: a place is coloured by how many of the nine cover it, so
 * the 43 appear only once the lines are right. Until then the gaps show.
 *
 * Round it, where the lotus petals would be, 28 eyepieces each watch one crossing.
 * As a miss closes its eyepiece zooms in to find what is left, so the yantra looks
 * finished long before the machine agrees. Each tooth on a rim is another ×10.
 */

const config = {
  seed: 4,
  // how far out of true the parts start, as a fraction of the circle's radius
  loose: 0.06,
  // the miss at which the machine stops fixing one crossing at a time
  handover: 0.01,
  paletteSeed: 23,
  eyepieces: true,
  pointer: true,
  newEachLoop: false,
  still: false,
  at: 0,
};
const START = { ...config };

const SECONDS = 24;
const FPS = 60;
const FRAMES = SECONDS * FPS;
/** Seconds spent loose, being adjusted, closing together, and being true. The rest knocks it loose again. */
const TIME = { loose: 0.8, adjust: 14.2, together: 3, hold: 4.2 };

/** Sizes as fractions of the canvas width. */
const RADIUS = 0.352;
const RING = 0.43;
const EYE = 0.0395;

const MIN_ZOOM = 1.5;
const MAX_ZOOM = 1e10;

const VERT = /* glsl */ `#version 300 es
in vec2 aPosition;
uniform vec4 uBox;
out vec2 vLocal;
void main() {
  vLocal = aPosition;
  gl_Position = vec4(uBox.xy + aPosition * uBox.zw, 0.0, 1.0);
}`;

// The page and the eyepieces are the same drawing at different zooms. Edges come in
// already measured from the middle of the view and scaled, so ×10^10 needs no more
// precision here than ×1.
const FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vLocal;
uniform vec3 uEdges[27];
uniform vec3 uGaps[66];
uniform vec4 uCircle;
uniform float uPixel;
uniform bool uRound;
uniform highp usampler2D uTrue;
uniform vec3 uPage;
uniform vec3 uGround;
uniform vec3 uGap;
uniform vec3 uRings[5];
out vec4 outColor;

vec3 colorAt(vec2 p) {
  if (uCircle.x + dot(uCircle.yz, p) - uCircle.w * dot(p, p) < 0.0) return uPage;
  int cover = 0;
  int count = 0;
  for (int i = 0; i < 9; i++) {
    vec3 q = vec3(p, 1.0);
    if (dot(uEdges[i * 3], q) > 0.0 && dot(uEdges[i * 3 + 1], q) > 0.0 && dot(uEdges[i * 3 + 2], q) > 0.0) {
      cover |= 1 << i;
      count++;
    }
  }
  // a gap can be covered the way some true cell is elsewhere, so look for those as well
  for (int i = 0; i < 22; i++) {
    vec3 q = vec3(p, 1.0);
    if (dot(uGaps[i * 3], q) > 0.0 && dot(uGaps[i * 3 + 1], q) > 0.0 && dot(uGaps[i * 3 + 2], q) > 0.0) return uGap;
  }
  if (texelFetch(uTrue, ivec2(cover, 0), 0).r == 0u) return uGap;
  return count % 2 == 0 ? uGround : uRings[count / 2];
}

void main() {
  // only a pixel with a line through it needs more than one look
  vec2 v = vLocal;
  float near = abs(uCircle.x + dot(uCircle.yz, v) - uCircle.w * dot(v, v)) * 0.5;
  for (int i = 0; i < 27; i++) near = min(near, abs(dot(uEdges[i], vec3(v, 1.0))));
  vec3 color = vec3(0.0);
  if (near > uPixel) {
    color = colorAt(v);
  } else {
    for (int i = 0; i < 16; i++) {
      vec2 o = (vec2(i % 4, i / 4) + 0.5) / 4.0 - 0.5;
      color += colorAt(v + o * uPixel) / 16.0;
    }
  }
  float alpha = uRound ? clamp((1.0 - length(vLocal)) / uPixel + 0.5, 0.0, 1.0) : 1.0;
  outColor = vec4(color, 1.0) * alpha;
}`;

interface Palette {
  page: string;
  ground: string;
  gap: string;
  ink: string;
  rings: string[];
}

/** One frame of the cycle, worked out ahead so that a recording and a live run agree. */
interface Frame {
  parts: Part[];
  zoom: number[];
  joint: number;
  /** How present the pointer to the current joint is. */
  pointing: number;
}

export const sketch = ({
  wrap,
  context,
  width,
  height,
  pixelRatio,
  render,
  ...props
}: SketchProps) => {
  const view = createView(width, height, pixelRatio);
  let frames: Frame[] = [];
  let slots: number[] = [];
  let palette = pickPalette();
  let laps = 0;

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane.dispose();
      view.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  function build() {
    const steps = findYantra();
    frames = layFrames(steps);
    slots = placeEyepieces(steps[steps.length - 1].parts);
  }

  function recolor() {
    palette = pickPalette();
    logColors([palette.page, palette.ground, palette.gap, ...palette.rings]);
  }

  const pane = new Pane({ title: 'Sri Yantra' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const relay = () => {
    build();
    render();
  };
  pane.addBinding(config, 'seed', { min: 1, max: 9999, step: 1 }).on('change', relay);
  pane.addButton({ title: 'New yantra' }).on('click', () => {
    config.seed = 1 + Math.floor(Math.random() * 9999);
    pane.refresh();
  });
  pane.addBinding(config, 'newEachLoop', { label: 'new each loop' });
  pane.addBinding(config, 'loose', { min: 0.01, max: 0.1, step: 0.005 }).on('change', relay);
  pane
    .addBinding(config, 'handover', { label: 'fix singly to', min: 0.004, max: 0.04, step: 0.001 })
    .on('change', relay);
  pane.addBinding(config, 'eyepieces');
  pane.addBinding(config, 'pointer');
  pane.addBinding(config, 'paletteSeed', { label: 'colours', min: 1, max: 999, step: 1 }).on('change', () => {
    recolor();
    render();
  });
  pane.addButton({ title: 'New colours' }).on('click', () => {
    config.paletteSeed = 1 + Math.floor(Math.random() * 999);
    pane.refresh();
  });
  pane.addBinding(config, 'still', { label: 'stop at' });
  pane.addBinding(config, 'at', { label: 'moment', min: 0, max: 1, step: 0.001 });
  pane.addButton({ title: 'Reset' }).on('click', () => {
    Object.assign(config, START);
    pane.refresh();
  });

  build();
  recolor();

  const cx = width / 2;
  const cy = height / 2;
  const r = width * RADIUS;
  const eye = width * EYE;

  function drawEyepieces({ parts, zoom, joint, pointing }: Frame, all: Edge[][]) {
    slots.forEach((j, slot) => {
      const angle = Math.PI / 2 - (slot / slots.length) * Math.PI * 2;
      const x = cx + Math.cos(angle) * width * RING;
      const y = cy - Math.sin(angle) * width * RING;
      const { at } = readJoint(all, JOINTS[j]);
      const pair = joint >= 0 && partner(joint).includes(j);

      if (config.pointer && pair && pointing > 0) {
        const px = cx + at[0] * r;
        const py = cy - at[1] * r;
        const d = Math.hypot(px - x, py - y);
        const spot = width * 0.0085;
        context.globalAlpha = pointing;
        context.strokeStyle = palette.ink;
        context.lineWidth = width * 0.0016;
        context.beginPath();
        context.moveTo(x + ((px - x) / d) * eye, y + ((py - y) / d) * eye);
        context.lineTo(px - ((px - x) / d) * spot, py - ((py - y) / d) * spot);
        context.moveTo(px + spot, py);
        context.arc(px, py, spot, 0, Math.PI * 2);
        context.stroke();
        context.globalAlpha = 1;
      }

      view.draw(parts, at, r * zoom[j], x, y, eye);

      // the rim, and a tooth for each ×10, clockwise from the outside
      const teeth = Math.log10(zoom[j]);
      const rim = eye * 1.02;
      context.strokeStyle = palette.ink;
      context.lineWidth = width * 0.0016;
      context.beginPath();
      context.arc(x, y, rim, 0, Math.PI * 2);
      for (let k = 0; k < Math.ceil(teeth); k++) {
        const a = angle - (k / 10) * Math.PI * 2;
        const to = rim + width * 0.0065 * Math.min(1, teeth - k);
        context.moveTo(x + Math.cos(a) * rim, y - Math.sin(a) * rim);
        context.lineTo(x + Math.cos(a) * to, y - Math.sin(a) * to);
      }
      context.stroke();
    });
  }

  wrap.render = ({ playhead, loopCount }: SketchProps) => {
    if (config.newEachLoop && loopCount !== laps) {
      config.seed = 1 + (config.seed % 9999);
      build();
    }
    laps = loopCount;
    const moment = config.still ? config.at : playhead;
    const frame = frames[Math.min(FRAMES - 1, Math.floor(moment * FRAMES))];
    const all = frame.parts.map(edges);

    view.clear(palette);
    context.fillStyle = palette.page;
    context.fillRect(0, 0, width, height);
    view.draw(frame.parts, [0, 0], r, cx, cy, 0);
    context.drawImage(view.canvas, 0, 0, width, height);

    if (config.eyepieces) {
      // pointers go under the eyepieces, which are all drawn to one layer of their own
      view.clear(palette);
      drawEyepieces(frame, all);
      context.drawImage(view.canvas, 0, 0, width, height);
    }
  };
};

/** The seed's yantra, passing over starts that would settle with a triangle missing or too thin. */
function findYantra(): Step[] {
  Random.setSeed(config.seed);
  for (let n = 0; n < 60; n++) {
    const steps = calibrate(
      loosen(config.loose, () => Random.gaussian()),
      config.handover,
    );
    const last = steps[steps.length - 1];
    if (steps.length > 40 && steps.length < 220 && isTrue(last.parts)) return steps;
  }
  throw new Error('No start settled into a Sri Yantra');
}

const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);

/** A part let go: past the mark, back, and at rest. */
const recoil = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 2) * Math.cos(c * Math.PI * 2.5);
};

function mix(a: Part, b: Part, t: number): Part {
  const at = (key: keyof Part) => (t >= 1 ? b[key] : a[key] + (b[key] - a[key]) * t);
  return {
    base: at('base'),
    tip: at('tip'),
    half: at('half'),
    shift: at('shift'),
    tilt: at('tilt'),
  };
}

/** Turn the machine's steps into a loop: slow deliberate moves that quicken as the errors shrink. */
function layFrames(steps: Step[]): Frame[] {
  const together = steps.findIndex((s) => s.moved.length === 9);
  const single = together < 0 ? steps.length : together;
  const starts: number[] = [];
  let time = TIME.loose;
  const pace = Array.from({ length: single - 1 }, (_, k) => 0.12 + Math.exp(-k / 14));
  const total = pace.reduce((a, b) => a + b, 0);
  pace.forEach((p) => {
    starts.push(time);
    time += (p / total) * TIME.adjust;
  });
  const last = steps.length - single;
  for (let k = 0; k < last; k++) starts.push(time + (k * TIME.together) / last);
  const release = time + TIME.together + TIME.hold;
  const first = steps[0].parts;
  const solved = steps[steps.length - 1].parts;

  const frames: Frame[] = [];
  for (let f = 0; f < FRAMES; f++) {
    const t = f / FPS;
    let k = 0;
    while (k < starts.length && starts[k] <= t) k++;
    const from = steps[Math.max(0, k - 1)].parts;
    const step = steps[k];
    const length = k > 0 ? (starts[k] ?? release) - starts[k - 1] : 1;
    // a move takes at most this long, then the machine looks at what it did
    const move = k > 0 ? ease((t - starts[k - 1]) / Math.min(length * 0.8, k > single - 1 ? 0.9 : 0.5)) : 1;
    const parts =
      t >= release
        ? solved.map((p, i) =>
            mix(p, first[i], recoil((t - release - i * 0.05) / (SECONDS - release - 0.45))),
          )
        : step.parts.map((p, i) => mix(from[i], p, move));
    const joint = t < release ? step.joint : -1;
    const quick = Math.min(1, Math.max(0, (length - 0.1) / 0.1));
    frames.push({ parts, zoom: [], joint, pointing: joint < 0 ? 0 : quick });
  }
  addZoom(frames);
  return frames;
}

/**
 * Each eyepiece keeps its miss at about a third of its own radius, a little late:
 * the gap is seen to shut, and only then does the view go in to look for more. Two
 * laps, so that the end of the loop runs into the start.
 */
function addZoom(frames: Frame[]) {
  const wanted = frames.map(({ parts }) => {
    const all = parts.map(edges);
    return JOINTS.map((joint) => {
      const { miss } = readJoint(all, joint);
      const zoom = (0.34 * EYE) / (RADIUS * Math.max(miss, 1e-13));
      return Math.log(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)));
    });
  });
  const now = [...wanted[0]];
  for (let lap = 0; lap < 2; lap++) {
    frames.forEach((frame, f) => {
      now.forEach((z, j) => {
        const want = wanted[f][j];
        now[j] = z + (want - z) * (want > z ? 0.045 : 0.16);
      });
      frame.zoom = now.map(Math.exp);
    });
  }
}

/** A joint and its mirror image; the two at the ends of the axis have none. */
function partner(joint: number): number[] {
  if (joint >= JOINTS.length - 2) return [joint];
  const right = joint - (joint % 2);
  return [right, right + 1];
}

/** Joints in the order they sit round the ring, clockwise from the top. */
function placeEyepieces(solved: Part[]): number[] {
  const all = solved.map(edges);
  const right = JOINTS.map((_, j) => j).filter((j) => j < JOINTS.length - 2 && j % 2 === 0);
  const angle = (j: number) => {
    const { at } = readJoint(all, JOINTS[j]);
    return Math.atan2(at[1], at[0]);
  };
  right.sort((a, b) => angle(b) - angle(a));
  const [top, bottom] = [JOINTS.length - 2, JOINTS.length - 1];
  return [top, ...right, bottom, ...right.map((j) => j + 1).reverse()];
}

const toRgb = converter('rgb');

const toLab = converter('oklab');

/** How different two colours look. */
function distance(a: string, b: string): number {
  const [p, q] = [toLab(a)!, toLab(b)!];
  return Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b);
}

/**
 * A random palette, given jobs: the page, the five rings of triangles, and one
 * colour kept back for the gaps, so that it is gone once the yantra is true.
 * Palettes where a triangle would sink into the page, or a gap into a triangle,
 * are passed over.
 */
function pickPalette(): Palette {
  Random.setSeed(config.paletteSeed);
  for (let n = 0; n < 500; n++) {
    const colors = Random.shuffle([
      ...new Set((randomPalette() as string[]).map((c) => formatHex(c)!)),
    ]) as string[];
    const nearest = (c: string) =>
      Math.min(...colors.filter((d) => d !== c).map((d) => distance(c, d)));
    const page = colors.reduce((a, b) => (nearest(b) > nearest(a) ? b : a));
    const rest = colors.filter((c) => c !== page);
    if (rest.length < 4 || nearest(page) < 0.16) continue;
    const gap = rest.reduce((a, b) => (nearest(b) > nearest(a) ? b : a));
    if (nearest(gap) < 0.14 || wcagContrast(gap, page) < 1.8) continue;
    const ink = rest.reduce((a, b) => (wcagContrast(b, page) > wcagContrast(a, page) ? b : a));
    if (wcagContrast(ink, page) < 3) continue;
    // two colours that look alike would run two rings together
    const fills = rest
      .filter((c) => c !== gap)
      .filter((c, i, list) => list.slice(0, i).every((d) => distance(c, d) > 0.09));
    if (fills.length < 3) continue;
    return {
      page,
      ground: formatHex(interpolate([page, ink], 'oklab')(0.07))!,
      gap,
      ink,
      rings: Array.from({ length: 5 }, (_, i) => fills[i % fills.length]),
    };
  }
  throw new Error('No palette fits');
}

function createView(width: number, height: number, ratio: number) {
  const w = width * ratio;
  const h = height * ratio;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!ctx) throw new Error('WebGL2 unavailable');
  const gl: WebGL2RenderingContext = ctx;

  const program = gl.createProgram();
  if (!program) throw new Error('Failed to create program');
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, FRAG],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`Shader compile error: ${gl.getShaderInfoLog(shader) ?? 'unknown'}`);
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program link error: ${gl.getProgramInfoLog(program) ?? 'unknown'}`);
  }
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(
    gl.TEXTURE_2D, 0, gl.R8UI, 512, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE,
    Uint8Array.from({ length: 512 }, (_, cover) => (TRUE_CELLS.has(cover) ? 1 : 0)),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.viewport(0, 0, w, h);

  const rgb = (c: string) => {
    const { r, g, b } = toRgb(c)!;
    return [r, g, b];
  };

  function clear({ page, ground, gap, rings }: Palette) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform3fv(uniform('uPage'), rgb(page));
    gl.uniform3fv(uniform('uGround'), rgb(ground));
    gl.uniform3fv(uniform('uGap'), rgb(gap));
    gl.uniform3fv(uniform('uRings'), rings.flatMap(rgb));
  }

  /**
   * Draw the yantra with `at` in the middle of the view, `scale` page pixels to one
   * radius. With `radius` it is a round eyepiece at x, y; without, it fills the canvas.
   */
  function draw(parts: Part[], at: number[], scale: number, x: number, y: number, radius: number) {
    const size = radius || width / 2;
    // everything below is in units of the view's own half-width
    const zoom = scale / size;
    const all = parts.map(edges);
    const local = (list: Edge[][]) => list.flatMap((tri) =>
      tri.flatMap(([a, b, c]) => {
        const d = (a * at[0] + b * at[1] + c) * zoom;
        return [a, b, Math.max(-1e4, Math.min(1e4, d))];
      }),
    );
    gl.uniform3fv(uniform('uEdges'), local(all));
    gl.uniform3fv(uniform('uGaps'), local(gaps(all)));
    // the circle, 1 - |p|², about `at`
    const inside = (1 - at[0] * at[0] - at[1] * at[1]) * zoom;
    gl.uniform4f(
      uniform('uCircle'),
      Math.max(-1e4, Math.min(1e4, inside)), -2 * at[0], -2 * at[1], 1 / zoom,
    );
    gl.uniform1f(uniform('uPixel'), 1 / (size * ratio));
    gl.uniform1i(uniform('uRound'), radius > 0 ? 1 : 0);
    const half = (size * 2) / width;
    gl.uniform4f(
      uniform('uBox'),
      (x / width) * 2 - 1, 1 - (y / height) * 2, half, (half * width) / height,
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function dispose() {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  return { canvas, clear, draw, dispose };
}

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: SECONDS * 1000,
  playFps: FPS,
  exportFps: FPS,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
