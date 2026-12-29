/** Triangles for the stepwell: boxes and arches in, one interleaved buffer out. No DOM. */
import { archAt, pointOn } from './well';
import type { Arch, Box, Vec3 } from './well';

/** Floats per vertex: position, then normal. */
export const STRIDE = 6;

export function meshOf(boxes: Box[], arches: Arch[]): Float32Array {
  const out: number[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3) => {
    for (const p of [a, b, c, a, c, d]) out.push(...p, ...n);
  };

  for (const { min, max } of boxes) {
    for (let axis = 0; axis < 3; axis++) {
      const [e, f] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const sign of [-1, 1]) {
        const corner = (s: number, t: number): Vec3 => {
          const p: Vec3 = [0, 0, 0];
          p[axis] = sign < 0 ? min[axis] : max[axis];
          p[e] = s ? max[e] : min[e];
          p[f] = t ? max[f] : min[f];
          return p;
        };
        const n: Vec3 = [0, 0, 0];
        n[axis] = sign;
        quad(corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1), n);
      }
    }
  }

  const PARTS = 14;
  for (const { side, u, r, z } of arches) {
    const wide = u[1] - u[0];
    const zero = pointOn(side, 0, 0, 0);
    const out1 = pointOn(side, 0, 1, 0).map((v, i) => v - zero[i]) as Vec3;
    const in1 = out1.map((v) => -v) as Vec3;
    for (let i = 0; i < PARTS; i++) {
      const [k0, k1] = [i / PARTS, (i + 1) / PARTS];
      const [u0, u1] = [u[0] + k0 * wide, u[0] + k1 * wide];
      const [z0, z1] = [k0, k1].map((k) => Math.min(z[1], z[0] + archAt(k, wide)));
      for (const [at, n] of [
        [r[0], in1],
        [r[1], out1],
      ] as const) {
        quad(
          pointOn(side, u0, at, z0),
          pointOn(side, u1, at, z1),
          pointOn(side, u1, at, z[1]),
          pointOn(side, u0, at, z[1]),
          n,
        );
      }
      // the underside
      const slope = Math.atan2(z1 - z0, u1 - u0);
      const n = pointOn(side, Math.sin(slope), 0, -Math.cos(slope));
      quad(
        pointOn(side, u0, r[0], z0),
        pointOn(side, u1, r[0], z1),
        pointOn(side, u1, r[1], z1),
        pointOn(side, u0, r[1], z0),
        n,
      );
    }
  }
  return new Float32Array(out);
}
