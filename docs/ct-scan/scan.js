import { flatFrag, rayFrag } from './orange.glsl.js';
import { fieldFrag, partsFrag } from './field.glsl.js';
// One WebGL canvas draws everything. Each picture on the page is a plain canvas that gets a copy.
const gl = document.createElement('canvas').getContext('webgl2', { preserveDrawingBuffer: true });
export const ok = !!gl;
const compile = (frag) => {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.0-1.0,0,1);}'], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
  }
  gl.linkProgram(p);
  const at = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const { name, type } = gl.getActiveUniform(p, i); at[name] = [gl.getUniformLocation(p, name), type]; }
  return { p, at };
};
let flat, ray, fields, solids, volume;
const run = (prog, w, h, set) => {
  gl.useProgram(prog.p); gl.viewport(0, 0, w, h);
  const all = { layers: 5, stretch: 0.42, soft: 0.006, size: [w, h], plane: [0, 0.02, 1, 0], ...set };
  for (const [k, [loc, type]] of Object.entries(prog.at)) {
    const v = all[k] ?? (type === gl.FLOAT_VEC4 ? [0, 0, 0, 0] : type === gl.FLOAT_VEC2 ? [0, 0] : 0);
    if (type === gl.INT || type === gl.SAMPLER_3D) gl.uniform1i(loc, v);
    else if (type === gl.FLOAT) gl.uniform1f(loc, v);
    else if (type === gl.FLOAT_VEC2) gl.uniform2fv(loc, v);
    else gl.uniform4fv(loc, v);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
const N = 160;
/** The scan: ask the orange about every voxel, one layer at a time. */
export function scan() {
  flat = compile(flatFrag); ray = compile(rayFrag); fields = compile(fieldFrag); solids = compile(partsFrag);
  volume = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, volume);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, N, N, N);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  for (let i = 0; i < N; i++) {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, volume, 0, i);
    run(flat, N, N, { mode: 2, y: ((i + 0.5) / N) * 2 - 1, soft: 1.6 * 1.12 / N });
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
function paint(canvas, prog, set) {
  const css = canvas.clientWidth || 300;
  const w = Math.min(900, Math.round(css * Math.min(devicePixelRatio, 2)));
  const h = Math.round(w * (canvas.dataset.ratio || 1));
  if (gl.canvas.width < w || gl.canvas.height < h) { gl.canvas.width = Math.max(w, gl.canvas.width); gl.canvas.height = Math.max(h, gl.canvas.height); }
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  run(prog, w, h, { ...set, soft: 2.2 / h });
  const c = canvas.getContext('2d');
  c.drawImage(gl.canvas, 0, gl.canvas.height - h, w, h, 0, 0, w, h);
  return c;
}
export const slice = (canvas, set) => paint(canvas, flat, { low: 0.02, high: 0.88, ...set });
export const solid = (canvas, set) => paint(canvas, ray, { cut: 0.1, flesh: 5, surface: 1.6, seeds: 1, ghost: 0.9, sharp: 1, steps: 180, turn: [0.6, 0.66], ...set });
/** One shape as a distance field, and its value at a single place. */
export const field = (canvas, set) => paint(canvas, fields, set);
export const parts = (canvas, set) => paint(canvas, solids, set);
let dot;
export function distance(set, probe) {
  if (!dot) {
    dot = { fb: gl.createFramebuffer(), tex: gl.createTexture() };
    gl.bindTexture(gl.TEXTURE_2D, dot.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dot.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dot.tex, 0);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, dot.fb);
  run(fields, 1, 1, { ...set, raw: 1, probe });
  const v = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return ((v[0] + v[1] / 255) / 255 - 0.5) * 4;
}
/** Density at evenly spaced places along a line, read back from the shader. */
let line;
export function along(from, to, n, set) {
  if (!line) {
    line = { fb: gl.createFramebuffer(), tex: gl.createTexture() };
    gl.bindTexture(gl.TEXTURE_2D, line.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, line.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, line.tex, 0);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, line.fb);
  run(flat, n, 1, { mode: 3, ray: [...from, ...to], ...set });
  const out = new Uint8Array(n * 4); gl.readPixels(0, 0, n, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return Array.from({ length: n }, (_, i) => out[i * 4] / 255);
}
