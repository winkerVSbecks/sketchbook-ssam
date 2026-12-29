import { ssam } from 'ssam';
import type { Sketch, SketchSettings, WebGL2Props } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { converter } from 'culori';
import { Matrix4, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { Pane } from 'tweakpane';
import { meshOf, STRIDE } from './mesh';
import { arcade, chandBaori, edgeOf, flights, SIDES, terraces } from './well';
import type { Side } from './well';
import {
  airFrag,
  bounceFrag,
  depthFrag,
  FAR,
  meshVert,
  screenVert,
  SKY_VIEWS,
  skyFrag,
  stoneFrag,
  sunFrag,
  waterFrag,
} from './volumetric.glsl';

/**
 * Light falling into a stepwell. Chand Baori at full size, thirteen tiers down to the water, seen from
 * the side where the palace stands. A colonnade runs round the rim, so a low sun reaches the well in
 * shafts, and the dust in the air shows them on their way to the stairs.
 *
 * The well (`well.ts`) is drawn as triangles. The sun's own view of it is kept as a depth map, and
 * every pixel then walks through the air and asks that map where the light gets through. The light
 * that is not the sun's comes from two small grids: how much sky each place in the well sees, worked
 * out once, and the sunlight that has come off the stone, worked out every frame.
 */
/** Places to stand, each with the sun where it suits. */
const VIEWS = {
  /** Close on the far wall, where the staggered flights weave their diamonds. */
  diamonds: {
    eye: { x: 1.5, y: 15, z: 23 },
    target: { x: 0, y: -9, z: 8 },
    lens: 51,
    sun: { side: -87, height: 39 },
    haze: 0.004,
  },
  /** Facing the same way with a wide lens, looking across the well and down to the water. */
  across: {
    eye: { x: 4, y: 17.6, z: 24 },
    target: { x: -1.2, y: -5, z: 8.5 },
    lens: 64,
    sun: { side: -78, height: 32 },
    haze: 0.0045,
  },
  /** On the stairs, looking back at the arches with the sun behind them. */
  arches: {
    eye: { x: -13, y: 5, z: 15.5 },
    target: { x: 6, y: -3, z: 12.5 },
    lens: 75,
    sun: { side: -72, height: 27 },
    haze: 0.002,
  },
};
type View = keyof typeof VIEWS;

const config = {
  view: 'diamonds' as View,
  ...structuredClone(VIEWS.diamonds),
  /** How far the sun moves in a loop, along the horizon and up and down. */
  swing: 9,
  climb: 4,
  /** How quickly the dust thins out with depth. */
  fade: 0.02,
  /** How uneven the dust is. */
  clouds: 0.7,
  /** How much brighter the air is toward the sun. */
  forward: 0.35,
  steps: 72,
  water: -0.35,
  ripple: 0.02,
  wear: 0.8,
  bounce: 0.5,
  sky: 1.4,
  exposure: 0.38,
  contrast: 0.6,
  grain: 0.05,
};

/** Low sun on dusty sandstone, and the blue-grey of the sky in the shade. */
const inks = {
  sun: '#ffd9b0',
  sky: '#a3aeb8',
  stone: '#c2a07c',
  water: '#6f8f34',
};
const linear = converter('lrgb');
const rgb = (css: string, k = 1): [number, number, number] => {
  const { r, g, b } = linear(css)!;
  return [r * k, g * k, b * k];
};

const SUN_MAP = 2048;
const SUN_SMALL = 160;
const SKY_MAP = 512;
const SKY_GRID = [88, 88, 56] as const;
const BOUNCE_GRID = [20, 20, 14] as const;
const NOISE = 48;
/** Drawn this much larger than the canvas and averaged down with the multisampling. */
const SAMPLES = 4;

const shape = chandBaori;
const RIM = edgeOf(shape, shape.tiers);
const TOP = shape.tiers * shape.rise;
const OUTER = RIM + 14;
const DEEP = 3;
/** The palace stands on this side, with arches on every storey. */
const PALACE: Side = '+x';
const STOREYS = 3;
const ARCADE = {
  bay: 2.5,
  pillar: 0.55,
  height: 3.7,
  spring: 2.2,
  depth: 3,
  back: 1.3,
  roof: 0.6,
};
const BOX_MIN = [-RIM - 7, -RIM - 7, -1] as const;
const BOX_MAX = [RIM + 7, RIM + 7, TOP + 6] as const;

function buildMesh(): Float32Array {
  const colonnade = SIDES.flatMap((side: Side) =>
    Array.from({ length: side === PALACE ? STOREYS : 1 }, (_, storey) =>
      arcade(shape, side, ARCADE, storey),
    ),
  );
  return meshOf(
    [
      ...terraces(shape, OUTER, DEEP),
      ...SIDES.flatMap((side) => flights(shape, side)),
      ...colonnade.flatMap((c) => c.boxes),
    ],
    colonnade.flatMap((c) => c.arches),
  );
}

function createPanel(onChange: () => void) {
  const pane = new Pane({ title: 'stepwell' }) as any;
  pane.containerElem_.style.zIndex = 1;
  const angle = { min: -180, max: 180, step: 1 };
  const place = { min: -30, max: 30, step: 0.1 };

  pane
    .addBinding(config, 'view', { options: { diamonds: 'diamonds', across: 'across', arches: 'arches' } })
    .on('change', ({ value }: { value: View }) => {
      const { eye, target, lens, haze, sun: light } = structuredClone(VIEWS[value]);
      Object.assign(config, { eye, target, lens, haze });
      Object.assign(config.sun, light);
      pane.refresh();
    });

  const sun = pane.addFolder({ title: 'sun' });
  sun.addBinding(config.sun, 'side', angle);
  sun.addBinding(config.sun, 'height', { min: 5, max: 85, step: 1 });
  sun.addBinding(config, 'swing', { min: 0, max: 60, step: 1 });
  sun.addBinding(config, 'climb', { min: 0, max: 30, step: 1 });

  const air = pane.addFolder({ title: 'air' });
  air.addBinding(config, 'haze', { min: 0, max: 0.03, step: 0.0005 });
  air.addBinding(config, 'fade', { min: 0, max: 0.2, step: 0.005 });
  air.addBinding(config, 'clouds', { min: 0, max: 1, step: 0.01 });
  air.addBinding(config, 'forward', { min: 0, max: 0.8, step: 0.01 });
  air.addBinding(config, 'steps', { min: 16, max: 200, step: 1 });

  const well = pane.addFolder({ title: 'well' });
  well.addBinding(config, 'water', { min: -2.5, max: 12, step: 0.05 });
  well.addBinding(config, 'ripple', { min: 0, max: 0.3, step: 0.005 });
  well.addBinding(config, 'wear', { min: 0, max: 1, step: 0.01 });
  well.addBinding(config, 'bounce', { min: 0, max: 2, step: 0.01 });
  well.addBinding(config, 'sky', { min: 0, max: 5, step: 0.05 });

  const camera = pane.addFolder({ title: 'camera', expanded: false });
  camera.addBinding(config, 'eye', { x: place, y: place, z: { min: 0.5, max: 70, step: 0.1 } });
  camera.addBinding(config, 'target', { x: place, y: place, z: place });
  camera.addBinding(config, 'lens', { min: 20, max: 100, step: 1 });

  const film = pane.addFolder({ title: 'film', expanded: false });
  film.addBinding(config, 'exposure', { min: 0.05, max: 1.5, step: 0.01 });
  film.addBinding(config, 'contrast', { min: 0, max: 1, step: 0.01 });
  film.addBinding(config, 'grain', { min: 0, max: 0.2, step: 0.005 });
  for (const ink of Object.keys(inks)) film.addBinding(inks, ink);

  pane.on('change', onChange);
  return pane;
}

export const sketch: Sketch<'webgl2'> = ({ wrap, gl, ...props }) => {
  let pane: ReturnType<typeof createPanel> | undefined;
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      pane?.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  if (!gl.getExtension('EXT_color_buffer_float')) throw Error('Float render targets are missing');
  gl.getExtension('OES_texture_float_linear');

  /* ---------- helpers ---------- */

  const program = (vert: string, frag: string) => {
    const p = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw Error(gl.getShaderInfoLog(shader) ?? 'shader');
      }
      gl.attachShader(p, shader);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p) ?? 'link');
    const places = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name));
      return places.get(name)!;
    };
    return { p, at };
  };
  type Program = ReturnType<typeof program>;

  const texture = (target: number, linear: boolean, wrapMode: number = gl.CLAMP_TO_EDGE) => {
    const t = gl.createTexture()!;
    gl.bindTexture(target, t);
    const filter = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
      gl.texParameteri(target, axis, wrapMode);
    }
    return t;
  };
  const shadowTexture = (target: number) => {
    const t = texture(target, true);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    return t;
  };
  const bind = (prog: Program, name: string, unit: number, target: number, t: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, t);
    gl.uniform1i(prog.at(name), unit);
  };
  const set3 = (prog: Program, name: string, v: readonly number[]) =>
    gl.uniform3f(prog.at(name), v[0], v[1], v[2]);
  const set1 = (prog: Program, name: string, v: number) => gl.uniform1f(prog.at(name), v);
  const setM = (prog: Program, name: string, m: Matrix4) =>
    gl.uniformMatrix4fv(prog.at(name), false, m.elements);
  const setBox = (prog: Program) => {
    set3(prog, 'uBoxMin', BOX_MIN);
    set3(prog, 'uBoxMax', BOX_MAX);
  };

  /* ---------- what is drawn ---------- */

  const vertices = buildMesh();
  const load = (data: Float32Array) => {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE * 4, 12);
    return { vao, count: data.length / STRIDE };
  };
  const stone = load(vertices);
  const pool = load(
    new Float32Array(
      [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1].flatMap((v, i, all) =>
        i % 2 ? [] : [v * RIM, all[i + 1] * RIM, 0, 0, 0, 1],
      ),
    ),
  );
  const blank = gl.createVertexArray()!;
  const drawStone = () => {
    gl.bindVertexArray(stone.vao);
    gl.drawArrays(gl.TRIANGLES, 0, stone.count);
  };
  const drawScreen = () => {
    gl.bindVertexArray(blank);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const depthPass = program(meshVert, depthFrag);
  const sunPass = program(meshVert, sunFrag);
  const skyPass = program(screenVert, skyFrag);
  const bouncePass = program(screenVert, bounceFrag);
  const stonePass = program(meshVert, stoneFrag);
  const waterPass = program(meshVert, waterFrag);
  const airPass = program(screenVert, airFrag);

  /** A camera far off in one direction that sees the whole well. */
  const lightMatrix = (from: Vector3) => {
    const reach = RIM * 1.62;
    const camera = new OrthographicCamera(-reach, reach, reach, -reach, 1, 140);
    camera.up.set(0, 0, 1);
    const middle = new Vector3(0, 0, TOP * 0.55);
    camera.position.copy(middle).addScaledVector(from, 70);
    camera.lookAt(middle);
    camera.updateMatrixWorld();
    return new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  };

  /* ---------- once ---------- */

  const noise = texture(gl.TEXTURE_3D, true, gl.REPEAT);
  gl.texImage3D(
    gl.TEXTURE_3D, 0, gl.RG8, NOISE, NOISE, NOISE, 0, gl.RG, gl.UNSIGNED_BYTE, cloudNoise(NOISE),
  );

  const framebuffer = gl.createFramebuffer()!;
  const grid = (size: readonly [number, number, number], format: number) => {
    const t = texture(gl.TEXTURE_3D, true);
    gl.texStorage3D(gl.TEXTURE_3D, 1, format, ...size);
    return t;
  };
  const skyGrid = grid(SKY_GRID, gl.RGBA8);
  const bounceGrid = grid(BOUNCE_GRID, gl.RGBA16F);

  const fillGrid = (t: WebGLTexture, [w, h, d]: readonly [number, number, number], prog: Program) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    setBox(prog);
    for (let slice = 0; slice < d; slice++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, slice);
      set1(prog, 'uSlice', (slice + 0.5) / d);
      drawScreen();
    }
  };

  const bakeSky = () => {
    const views = shadowTexture(gl.TEXTURE_2D_ARRAY);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT16, SKY_MAP, SKY_MAP, SKY_VIEWS);
    const from = Array.from({ length: SKY_VIEWS }, (_, i) => {
      const up = (i + 0.5) / SKY_VIEWS;
      const turn = i * 2.399963;
      const flat = Math.sqrt(1 - up * up);
      return new Vector3(Math.cos(turn) * flat, Math.sin(turn) * flat, up);
    });
    const matrices = from.map(lightMatrix);
    const target = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.drawBuffers([gl.NONE]);
    gl.viewport(0, 0, SKY_MAP, SKY_MAP);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(depthPass.p);
    matrices.forEach((m, i) => {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, views, 0, i);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      setM(depthPass, 'uMatrix', m);
      drawStone();
    });
    gl.useProgram(skyPass.p);
    bind(skyPass, 'uViews', 0, gl.TEXTURE_2D_ARRAY, views);
    gl.uniformMatrix4fv(
      skyPass.at('uViewMatrix'), false, new Float32Array(matrices.flatMap((m) => m.elements)),
    );
    gl.uniform3fv(skyPass.at('uViewFrom'), new Float32Array(from.flatMap((v) => v.toArray())));
    fillGrid(skyGrid, SKY_GRID, skyPass);
    gl.deleteTexture(views);
    gl.deleteFramebuffer(target);
  };
  bakeSky();

  /* ---------- targets ---------- */

  const sunMap = shadowTexture(gl.TEXTURE_2D);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SUN_MAP, SUN_MAP);
  const sunTarget = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, sunTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sunMap, 0);
  gl.drawBuffers([gl.NONE]);

  const renderbuffer = (format: number, w: number, h: number, samples = 0) => {
    const b = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, b);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    return b;
  };
  const sunPosition = texture(gl.TEXTURE_2D, false);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, SUN_SMALL, SUN_SMALL);
  const sunNormal = texture(gl.TEXTURE_2D, false);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, SUN_SMALL, SUN_SMALL);
  const smallTarget = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, smallTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sunPosition, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, sunNormal, 0);
  gl.framebufferRenderbuffer(
    gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER,
    renderbuffer(gl.DEPTH_COMPONENT24, SUN_SMALL, SUN_SMALL),
  );
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

  /** A multisampled picture and the plain texture it is averaged into. */
  const picture = (w: number, h: number) => {
    const many = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, many);
    const color = renderbuffer(gl.RGBA16F, w, h, SAMPLES);
    const depth = renderbuffer(gl.DEPTH_COMPONENT24, w, h, SAMPLES);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const t = texture(gl.TEXTURE_2D, true);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    const one = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, one);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return {
      t,
      w,
      h,
      begin() {
        gl.bindFramebuffer(gl.FRAMEBUFFER, many);
        gl.viewport(0, 0, w, h);
        gl.enable(gl.DEPTH_TEST);
      },
      end() {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, many);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, one);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      },
    };
  };
  const { width: W, height: H } = gl.canvas;
  const scene = picture(W, H);
  const reflection = picture(W >> 1, H >> 1);

  /* ---------- frame ---------- */

  const draw = (playhead: number) => {
    // the loop starts where the shafts stand out best, since the first frame is the still
    const turn = (playhead + 0.68) * Math.PI * 2;
    const side = ((config.sun.side + config.swing * Math.sin(turn)) * Math.PI) / 180;
    const up = ((config.sun.height + config.climb * Math.cos(turn)) * Math.PI) / 180;
    // 0 is behind the far wall, negative to the left
    const sun = new Vector3(
      -Math.sin(side) * Math.cos(up),
      -Math.cos(side) * Math.cos(up),
      Math.sin(up),
    );
    const sunMatrix = lightMatrix(sun);

    const eye = new Vector3(config.eye.x, config.eye.y, config.eye.z);
    const camera = new PerspectiveCamera(config.lens, W / H, 0.2, 200);
    camera.up.set(0, 0, 1);
    camera.position.copy(eye);
    camera.lookAt(config.target.x, config.target.y, config.target.z);
    camera.updateMatrixWorld();
    const view = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const flip = new Matrix4()
      .makeTranslation(0, 0, 2 * config.water)
      .multiply(new Matrix4().makeScale(1, 1, -1));
    const mirrored = view.clone().multiply(flip);

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);

    gl.useProgram(depthPass.p);
    setM(depthPass, 'uMatrix', sunMatrix);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sunTarget);
    gl.viewport(0, 0, SUN_MAP, SUN_MAP);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    drawStone();

    gl.useProgram(sunPass.p);
    setM(sunPass, 'uMatrix', sunMatrix);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smallTarget);
    gl.viewport(0, 0, SUN_SMALL, SUN_SMALL);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawStone();

    gl.useProgram(bouncePass.p);
    bind(bouncePass, 'uSunPosition', 0, gl.TEXTURE_2D, sunPosition);
    bind(bouncePass, 'uSunNormal', 1, gl.TEXTURE_2D, sunNormal);
    fillGrid(bounceGrid, BOUNCE_GRID, bouncePass);

    const [sunColor, stoneColor] = [rgb(inks.sun, 7.5), rgb(inks.stone)];
    const lights = (prog: Program) => {
      gl.useProgram(prog.p);
      setBox(prog);
      bind(prog, 'uSky', 0, gl.TEXTURE_3D, skyGrid);
      bind(prog, 'uBounce', 1, gl.TEXTURE_3D, bounceGrid);
      bind(prog, 'uNoise', 2, gl.TEXTURE_3D, noise);
      bind(prog, 'uShadow', 3, gl.TEXTURE_2D, sunMap);
      setM(prog, 'uSunMatrix', sunMatrix);
      set3(prog, 'uSun', sun.toArray());
      set3(prog, 'uSunColor', sunColor);
      set3(prog, 'uSkyColor', rgb(inks.sky, 0.5 * config.sky));
      // what the sunlit stone gives back, in its own colour: the grid holds an average over the sun's
      // whole view, so it is scaled by the area of that view
      const area = (RIM * 3.24) ** 2 / Math.PI;
      set3(prog, 'uBounceColor', stoneColor.map((v, i) => v * sunColor[i] * area * 0.6 * config.bounce));
      set1(prog, 'uTexel', 1 / SUN_MAP);
      set3(prog, 'uEye', eye.toArray());
      set1(prog, 'uTime', playhead);
    };

    lights(stonePass);
    set3(stonePass, 'uStone', stoneColor);
    set1(stonePass, 'uWater', config.water);
    set1(stonePass, 'uRim', TOP);
    set1(stonePass, 'uWear', config.wear);
    const pass = (into: ReturnType<typeof picture>, matrix: Matrix4, mirror: number) => {
      into.begin();
      gl.clearColor(...rgb(inks.sky, 0.7), FAR);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!mirror) {
        // depth first, so that only the stone in front pays for its light
        gl.useProgram(depthPass.p);
        setM(depthPass, 'uMatrix', matrix);
        gl.colorMask(false, false, false, false);
        drawStone();
        gl.colorMask(true, true, true, true);
        gl.useProgram(stonePass.p);
      }
      setM(stonePass, 'uMatrix', matrix);
      set1(stonePass, 'uMirror', mirror);
      drawStone();
    };
    pass(reflection, mirrored, 1);
    reflection.end();
    pass(scene, view, 0);

    lights(waterPass);
    bind(waterPass, 'uReflection', 4, gl.TEXTURE_2D, reflection.t);
    set3(waterPass, 'uDeep', rgb(inks.water));
    gl.uniform2f(waterPass.at('uSize'), W, H);
    set1(waterPass, 'uRipple', config.ripple);
    setM(waterPass, 'uMatrix', view.clone().multiply(new Matrix4().makeTranslation(0, 0, config.water)));
    gl.bindVertexArray(pool.vao);
    gl.drawArrays(gl.TRIANGLES, 0, pool.count);
    scene.end();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.DEPTH_TEST);
    lights(airPass);
    bind(airPass, 'uScene', 4, gl.TEXTURE_2D, scene.t);
    setM(airPass, 'uUnproject', view.clone().invert());
    gl.uniform2f(airPass.at('uSize'), W, H);
    set1(airPass, 'uHaze', config.haze);
    set1(airPass, 'uFade', config.fade);
    set1(airPass, 'uRim', TOP);
    set1(airPass, 'uClouds', config.clouds);
    set1(airPass, 'uForward', config.forward);
    set1(airPass, 'uExposure', config.exposure);
    set1(airPass, 'uContrast', config.contrast);
    set1(airPass, 'uGrain', config.grain);
    gl.uniform1i(airPass.at('uSteps'), config.steps);
    set3(airPass, 'uGlow', rgb(inks.sky, 0.25));
    drawScreen();
  };

  // The buffer is only sure to hold the picture in the task that drew it, so an export draws first.
  let now = 0;
  // Drawing here as well lets the panel work while the sketch is paused.
  pane = createPanel(() => draw(now));
  import.meta.hot?.on('mcp:export', () => {
    draw(now);
    props.exportFrame();
  });
  wrap.render = ({ playhead }: WebGL2Props) => {
    now = playhead;
    draw(playhead);
  };
};

/** Smooth noise that repeats, two channels of it, in a few octaves. */
function cloudNoise(size: number): Uint8Array {
  const rng = Random.createRandom('dust');
  const out = new Float32Array(size ** 3 * 2);
  [4, 8, 16].forEach((cells, octave) => {
    const lattice = Float32Array.from({ length: cells ** 3 * 2 }, () => rng.value());
    const at = (x: number, y: number, z: number, c: number) =>
      lattice[(((z % cells) * cells + (y % cells)) * cells + (x % cells)) * 2 + c];
    const ease = (t: number) => t * t * (3 - 2 * t);
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    for (let i = 0; i < size ** 3; i++) {
      const p = [i % size, Math.floor(i / size) % size, Math.floor(i / size ** 2)];
      const q = p.map((v) => (v / size) * cells);
      const [x, y, z] = q.map(Math.floor);
      const [fx, fy, fz] = q.map((v) => ease(v % 1));
      for (let c = 0; c < 2; c++) {
        const row = (dy: number, dz: number) =>
          mix(at(x, y + dy, z + dz, c), at(x + 1, y + dy, z + dz, c), fx);
        out[i * 2 + c] +=
          mix(mix(row(0, 0), row(1, 0), fy), mix(row(0, 1), row(1, 1), fy), fz) * [0.5, 0.3, 0.2][octave];
      }
    }
  });
  return Uint8Array.from(out, (v) => Math.round(v * 255));
}

export const settings: SketchSettings = {
  mode: 'webgl2',
  dimensions: [1080, 1080],
  pixelRatio: 1,
  animate: true,
  duration: 14_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
  attributes: { preserveDrawingBuffer: true, antialias: false },
};

ssam(sketch, settings);
