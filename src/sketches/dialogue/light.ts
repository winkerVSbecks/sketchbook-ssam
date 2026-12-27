// The dialogue: a lamp speaks first, and every strip answers it in turn, outward from the lamp.
// A strip turns where light reaches it and rests where it is in shade. Turning opens or closes it,
// and that decides what light is left for the next strip to answer.

export type Lamp = { x: number; y: number };

export type Answer = {
  /** Strips across, and samples down each one. */
  strips: number;
  rows: number;
  /** Strip pitches down the page. */
  height: number;
  /** Turns a strip makes over the whole height when it is fully lit. */
  turns: number;
  /** How much light a closed strip still lets past, 0 to 1. */
  leak: number;
  /** How far a bend spreads along a strip, in pitches: its stiffness. */
  stiffness: number;
};

/** Angle of every strip at every sample, row by row: 0 faces the viewer, a quarter turn is edge-on. */
export function answer(lamp: Lamp, a: Answer): Float32Array {
  const { strips, rows, height } = a;
  const angle = new Float32Array(strips * rows);
  const lit = new Float32Array(strips * rows);
  const at = (field: Float32Array, i: number, y: number) => {
    const r = Math.min(rows - 1.001, Math.max(0, (y / height) * rows));
    const k = Math.floor(r);
    return field[k * strips + i] * (1 - r + k) + field[(k + 1) * strips + i] * (r - k);
  };
  const step = height / rows;
  const ease = 1 - Math.exp(-step / a.stiffness);
  const order = Array.from({ length: strips }, (_, i) => i).sort(
    (i, j) => Math.abs(i + 0.5 - lamp.x) - Math.abs(j + 0.5 - lamp.x),
  );
  for (const i of order) {
    const away = i + 0.5 - lamp.x;
    const toward = i - Math.sign(away);
    // Strips under the lamp are fully lit; easing out of that keeps a moving lamp from jumping.
    const heard =
      toward < 0 || toward >= strips ? 0 : Math.min(1, Math.max(0, (Math.abs(away) - 1) / 2));
    let theta = 0;
    let rate = 0;
    for (let k = 0; k < rows; k++) {
      const y = k * step;
      let light = 1;
      if (heard > 0) {
        // Where the ray from the lamp to here crossed the strip before.
        const from = lamp.y + (y - lamp.y) * (1 - 1 / Math.abs(away));
        const open = Math.abs(Math.sin(at(angle, toward, from)));
        light = open + (1 - open) * a.leak;
        light *= 0.35 + 0.65 * at(lit, toward, from);
        light = 1 - heard + heard * Math.min(1, light * 1.35);
      }
      lit[k * strips + i] = light;
      rate += (light - rate) * ease;
      theta += (rate * a.turns * Math.PI * 2 * step) / height;
      angle[k * strips + i] = theta;
    }
  }
  return angle;
}

/**
 * The same answer from strips with some weight to them: the mean of what they would say to each of
 * the lamp's last few places, so they swing after a moving lamp instead of flickering with it.
 */
export function slowAnswer(lamps: Lamp[], a: Answer): Float32Array {
  const mean = new Float32Array(a.strips * a.rows);
  for (const lamp of lamps) answer(lamp, a).forEach((v, i) => (mean[i] += v / lamps.length));
  return mean;
}
