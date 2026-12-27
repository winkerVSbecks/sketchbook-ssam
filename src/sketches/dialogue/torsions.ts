import { ssam } from 'ssam';
import type { Sketch, SketchSettings } from 'ssam';
import { Mesh, Program, Renderer, Texture, Triangle } from 'ogl';
import { converter } from 'culori';
import { slowAnswer, type Answer } from './light';

// Dialogue with light, after Walter Leblanc's Torsions and Mobilo-Static: upright strips of
// plastic, twisted in front of a board. See ./light for who answers whom.

type Version = {
  field: Partial<Answer>;
  /** Where the lamp starts, as shares of the page, and how far it floats above it, in strips. */
  lamp: [number, number, number];
  front: string;
  back: string;
  board: string;
};

const versions = {
  'white on black': {
    field: { strips: 60, turns: 7 },
    lamp: [0.24, 0.2, 9],
    front: '#f1eee6',
    back: '#f1eee6',
    board: '#101013',
  },
  'two sides': {
    field: { strips: 60, turns: 7 },
    lamp: [0.72, 0.16, 10],
    front: '#ff5a1f',
    back: '#2f6bff',
    board: '#0b0b12',
  },
  'white on white': {
    field: { strips: 48, turns: 5, leak: 0.2 },
    lamp: [0.3, 0.3, 7],
    front: '#f4f1ea',
    back: '#f4f1ea',
    board: '#f4f1ea',
  },
  red: {
    field: { strips: 72, turns: 10 },
    lamp: [0.62, 0.42, 12],
    front: '#e8261c',
    back: '#e8261c',
    board: '#3a0505',
  },
} satisfies Record<string, Version>;

const version: keyof typeof versions = 'two sides';

const linear = converter('lrgb');
const ink = (css: string) => {
  const { r, g, b } = linear(css)!;
  return [r, g, b];
};

const sketch: Sketch<'webgl2'> = ({ wrap, canvas, width, height, pixelRatio, ...props }) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const renderer = new Renderer({ canvas, width, height, dpr: pixelRatio, webgl: 2 });
  const gl = renderer.gl as WebGL2RenderingContext & typeof renderer.gl;

  const { front, back, board, lamp: start, ...rest }: Version = versions[version];
  const field: Answer = {
    strips: 60,
    rows: 512,
    turns: 7,
    leak: 0.1,
    stiffness: 1.2,
    ...rest.field,
    height: rest.field.strips ?? 60,
  };
  /** The lamp wanders a closed loop, slowest where it starts. */
  const lampAt = (playhead: number) => {
    const a = playhead * Math.PI * 2;
    return {
      x: (start[0] + (0.5 - start[0]) * (1 - Math.cos(a))) * field.strips,
      y: (start[1] + 0.12 * Math.sin(a)) * field.height,
    };
  };
  const anglesAt = (playhead: number) =>
    slowAnswer(
      Array.from({ length: 8 }, (_, i) => lampAt(playhead - i * 0.008)),
      field,
    );

  const angles = new Texture(gl, {
    image: anglesAt(0),
    width: field.strips,
    height: field.rows,
    type: gl.FLOAT,
    format: gl.RED,
    internalFormat: gl.R32F,
    minFilter: gl.NEAREST,
    magFilter: gl.NEAREST,
    generateMipmaps: false,
    flipY: false,
  });

  const vertex = /* glsl */ `#version 300 es
    in vec2 position;
    void main() { gl_Position = vec4(position, 0.0, 1.0); }
  `;

  const fragment = /* glsl */ `#version 300 es
    precision highp float;
    uniform highp sampler2D uAngles;
    uniform vec2 uPixels;
    uniform vec2 uField;   // strips, height
    uniform vec3 uLamp;
    uniform vec3 uFront;
    uniform vec3 uBack;
    uniform vec3 uBoard;
    out vec4 color;

    const float HALF = 0.485;  // half a strip's width, in pitches
    const float DEPTH = 0.75;  // from the strips' axis back to the board
    const float ROWS = ${field.rows}.0;

    float angleAt(float strip, float y) {
      float r = clamp(y / uField.y * ROWS, 0.0, ROWS - 1.001);
      int i = int(strip), k = int(r);
      return mix(texelFetch(uAngles, ivec2(i, k), 0).r, texelFetch(uAngles, ivec2(i, k + 1), 0).r, fract(r));
    }

    /** How much of the lamp a point can see past the strips between them. */
    float seen(vec3 p, float own) {
      vec3 l = normalize(uLamp - p);
      float dir = l.x > 0.0 ? 1.0 : -1.0;
      float light = 1.0;
      float start = floor(p.x);
      float run = max(abs(l.x), 1e-3);
      for (int n = -1; n < 10; n++) {
        float j = start + dir * float(n);
        if (j == own || j < 0.0 || j >= uField.x) continue;
        float a = p.x - (j + 0.5);
        // The stretch of the ray that is over this strip. Walk it to find where it goes through.
        float mid = -a * dir / run;
        float t0 = max(mid - 0.53 / run, 0.01);
        float t1 = min(mid + 0.53 / run, (HALF - p.z) / max(l.z, 1e-3));
        if (t1 <= t0) {
          if (mid > 0.0) break;
          continue;
        }
        float was = 0.0, tWas = t0;
        for (int k = 0; k <= 7; k++) {
          float t = mix(t0, t1, float(k) / 7.0);
          float th = angleAt(j, p.y + t * l.y);
          float side = (a + t * l.x) * sin(th) - (p.z + t * l.z) * cos(th);
          if (k > 0 && side * was < 0.0) {
            float at = mix(tWas, t, was / (was - side));
            float turn = angleAt(j, p.y + at * l.y);
            float s = (a + at * l.x) * cos(turn) + (p.z + at * l.z) * sin(turn);
            float soft = 0.012 + at * 0.03;
            light *= smoothstep(HALF - soft, HALF + soft, abs(s));
          }
          was = side;
          tWas = t;
        }
        if (light < 0.01) return 0.0;
      }
      return light;
    }

    vec3 shade(vec2 at) {
      float strip = floor(at.x);
      float th = angleAt(strip, at.y);
      float c = cos(th), si = sin(th);
      float s = (at.x - strip - 0.5) / (abs(c) < 1e-4 ? 1e-4 : c);
      vec3 p, n, base;
      float own = -1.0, gloss = 0.0;
      if (abs(s) < HALF) {
        float bend = (angleAt(strip, at.y + 0.05) - angleAt(strip, at.y - 0.05)) / 0.1;
        p = vec3(at, s * si);
        n = normalize(vec3(-si, -s * bend, c));
        base = c > 0.0 ? uFront : uBack;
        if (c < 0.0) n = -n;
        own = strip;
        gloss = 1.0;
      } else {
        p = vec3(at, -DEPTH);
        n = vec3(0.0, 0.0, 1.0);
        base = uBoard;
      }
      vec3 to = uLamp - p;
      float d = length(to);
      vec3 l = to / d;
      float reach = 1.0 / (1.0 + pow(d / (uField.y * 0.6), 2.0));
      float face = dot(n, l);
      float see = seen(p, own);
      // The strips are plastic: a little light comes through from behind.
      float diffuse = max(face, 0.0) + gloss * 0.22 * max(-face, 0.0);
      vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
      float sheen = gloss * (0.5 * pow(max(dot(n, h), 0.0), 60.0) + 0.12 * pow(max(dot(n, h), 0.0), 8.0));
      return base * (0.035 + 2.1 * reach * see * diffuse) + reach * see * sheen;
    }

    void main() {
      vec2 px = vec2(gl_FragCoord.x, uPixels.y - gl_FragCoord.y);
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 6; i++) {
        vec2 o = vec2((float(i) + 0.5) / 6.0, fract(float(i) * 0.5 + 0.25));
        sum += shade((px - 0.5 + o) / uPixels.y * uField.y);
      }
      vec3 v = sum / 6.0;
      v = v / (1.0 + v * 0.35);
      color = vec4(pow(v, vec3(1.0 / 2.2)), 1.0);
    }
  `;

  const program = new Program(gl, {
    vertex,
    fragment,
    uniforms: {
      uAngles: { value: angles },
      uPixels: { value: [gl.drawingBufferWidth, gl.drawingBufferHeight] },
      uField: { value: [field.strips, field.height] },
      uLamp: { value: [0, 0, start[2]] },
      uFront: { value: ink(front) },
      uBack: { value: ink(back) },
      uBoard: { value: ink(board) },
    },
  });
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });

  wrap.render = ({ playhead }) => {
    const { x, y } = lampAt(playhead);
    angles.image = anglesAt(playhead);
    angles.needsUpdate = true;
    program.uniforms.uLamp.value = [x, y, start[2]];
    program.uniforms.uPixels.value = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    renderer.render({ scene: mesh });
  };
};

export const settings: SketchSettings = {
  mode: 'webgl2',
  attributes: { preserveDrawingBuffer: true },
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 24_000,
  playFps: 30,
  exportFps: 30,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'webgl2'>, settings);
