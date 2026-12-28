import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { converter, formatCss } from 'culori';
import { slowAnswer } from './answer';
import {
  brightOn,
  section,
  shadowOn,
  turnAt,
  visible,
  THICK,
  type Block,
  type Point,
  type Side,
} from './block';

// Dialogue with light. It starts from the 2020 animation at varun.ca/writing/torsions, after Walter
// Leblanc's print "Torsions": flat colour, a drawn outline, and a front, a back and a thick edge.
// Here a tube of light passes along the row, and the blocks twist in answer to it (./answer).

type Version = {
  blocks: number;
  /** false plays the 2020 animation as it was, with no lamp. */
  lamp: boolean;
  /** How far the lamp stands out from the row, and how far its light carries, in block widths. */
  out: number;
  reach: number;
};

const versions = {
  original: { blocks: 7, lamp: false, out: 0, reach: 0 },
  seven: { blocks: 7, lamp: true, out: 1.1, reach: 5 },
  many: { blocks: 13, lamp: true, out: 1.1, reach: 14 },
} satisfies Record<string, Version>;

const version: keyof typeof versions = 'seven';

/** From the hanging blocks back to the paper, in block widths. */
const PAPER = -0.6;
const OUTLINE = '#5d7f86';
const GLOW = '#fffbe0';

const inks: Record<Side | 'paper', string> = {
  front: '#9c94cc',
  back: '#f1c3d0',
  edge: '#ffffff',
  paper: '#eeecf6',
};
const parts = ['paper', 'front', 'back', 'edge'] as const;

/** Light comes in flat steps, like the layers of a screenprint. Shade is step 0. */
const STEPS = [0.045, 0.16, 0.5];
const oklch = converter('oklch');
const tones = (css: string) => {
  const c = oklch(css)!;
  const hue = c.h ?? 290;
  // The colour of 2020 is the second brightest step.
  return [0.62, 0.8, 1, 1.09].map((k, i) =>
    formatCss({
      ...c,
      l: Math.min(0.995, c.l * k),
      c: i === 3 ? c.c * 0.8 : c.c + (1 - k) * 0.09,
      h: hue,
    }),
  );
};
const ramps = Object.fromEntries(parts.map((part) => [part, tones(inks[part])])) as Record<
  Side | 'paper',
  string[]
>;

export const sketch = ({ wrap, context, width, height, pixelRatio, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const { blocks: count, lamp: lit, out, reach }: Version = versions[version];
  // A block is two margins wide, as it was in 2020.
  const across = count * 1.5 + 0.5;
  const unit = width / across;
  const margin = unit / 2;
  const top = Math.min(margin, 36);
  const tall = height - top * 2;
  const xs = Array.from({ length: count }, (_, i) => 1 + i * 1.5);

  const lampAt = (playhead: number): Point => [
    across * (0.5 - 0.46 * Math.cos(playhead * Math.PI * 2)),
    out,
  ];
  const blocksAt = (playhead: number): Block[] =>
    lit
      ? slowAnswer(xs, Array.from({ length: 10 }, (_, i) => lampAt(playhead - i * 0.006)), reach)
      : xs.map((x, i) => ({
          x,
          twist: Math.min(0.99, Math.abs(Math.sin(playhead * Math.PI + ((Math.PI / 4) * i) / 6))),
        }));

  wrap.render = ({ playhead }: SketchProps) => {
    const lamp = lampAt(playhead);
    const blocks = blocksAt(playhead);
    context.fillStyle = lit ? ramps.paper[0] : inks.paper;
    context.fillRect(0, 0, width, height);
    const wall: [Point, Point] = [
      [0, PAPER],
      [across, PAPER],
    ];
    if (lit)
      STEPS.forEach((step, i) => {
        const bright = brightOn(lamp, ...wall, step * (5 / reach));
        if (!bright) return;
        context.fillStyle = ramps.paper[i + 1];
        context.fillRect(bright[0] * width, 0, (bright[1] - bright[0]) * width, height);
      });

    // Fill one row of pixels at a time: at any height a block is only a turned rectangle.
    const layers = Object.fromEntries(
      parts.map((part) => [part, ramps[part].map(() => new Path2D())]),
    ) as Record<Side | 'paper', Path2D[]>;
    const shadows = Object.fromEntries(parts.map((part) => [part, new Path2D()])) as Record<
      Side | 'paper',
      Path2D
    >;
    const row = 1 / pixelRatio;
    const first = Math.round(top * pixelRatio);
    const rows = Math.round(tall * pixelRatio);
    for (let r = 0; r < rows; r++) {
      const y = (first + r) * row;
      const down = (r + 0.5) / rows;
      const sections = blocks.map((b) => section(b.x, turnAt(b.twist, down)));
      if (lit)
        for (const s of sections) {
          const shadow = shadowOn(s, lamp, ...wall);
          if (shadow)
            shadows.paper.rect(shadow[0] * width, y, (shadow[1] - shadow[0]) * width, row);
        }
      blocks.forEach((b, i) => {
        for (const [side, a, z] of visible(sections[i], turnAt(b.twist, down))) {
          const [from, wide] = [a[0] * unit, (z[0] - a[0]) * unit];
          const span = (path: Path2D, [s, e]: [number, number]) =>
            path.rect(from + s * wide, y, (e - s) * wide, row);
          span(layers[side][lit ? 0 : 2], [0, 1]);
          if (!lit) continue;
          STEPS.forEach((step, k) => {
            const bright = brightOn(lamp, a, z, step * (5 / reach));
            if (bright) span(layers[side][k + 1], bright);
          });
          sections.forEach((other, j) => {
            const shadow = j === i ? null : shadowOn(other, lamp, a, z);
            if (shadow) span(shadows[side], shadow);
          });
        }
      });
    }
    for (const part of parts) {
      layers[part].forEach((path, i) => {
        context.fillStyle = ramps[part][i];
        context.fill(path);
      });
      context.fillStyle = ramps[part][0];
      context.fill(shadows[part]);
    }

    // Outlines: every corner that can be seen, followed down the block.
    context.strokeStyle = OUTLINE;
    context.lineWidth = Math.max(1, unit * 0.018);
    context.lineJoin = context.lineCap = 'round';
    context.beginPath();
    for (const { x, twist } of blocks) {
      const steps = 160;
      for (let corner = 0; corner < 4; corner++) {
        let drawing = false;
        for (let k = 0; k <= steps; k++) {
          const turn = turnAt(twist, k / steps);
          const s = section(x, turn);
          const seen = visible(s, turn).some(([, a, z]) => a === s[corner] || z === s[corner]);
          const [px, py] = [s[corner][0] * unit, top + (k / steps) * tall];
          if (seen && drawing) context.lineTo(px, py);
          else if (seen) context.moveTo(px, py);
          drawing = seen;
        }
      }
      for (const down of [0, 1]) {
        const ends = section(x, turnAt(twist, down)).map(([px]) => px * unit);
        const seen = down === 0 ? [(x - 0.5) * unit, (x + 0.5) * unit] : ends;
        context.moveTo(Math.min(...seen), top + down * tall);
        context.lineTo(Math.max(...seen), top + down * tall);
      }
    }
    context.stroke();

    if (lit) {
      const wide = THICK * unit;
      context.fillStyle = GLOW;
      context.beginPath();
      context.rect(lamp[0] * unit - wide / 2, -4, wide, height + 8);
      context.fill();
      context.stroke();
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1440, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 12_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
