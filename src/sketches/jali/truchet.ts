import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { generateColorRamp, colorToCSS } from 'rampensau';
import Random from 'canvas-sketch-util/random';
import { formatHex } from 'culori';
import { Pane } from 'tweakpane';
import { drawPath } from '@daeinc/draw';
import { clrs } from '../../colors/clrs';
import { palettes as autoAlbers } from '../../colors/auto-albers';
import { palettes as mindfulPalettes } from '../../colors/mindful-palettes';
import { addWindowControls, defaultWindow, outlinePath, windowOutline } from './windows';

const config = {
  resolution: 32,
  scale: 1,
  offset: 50,
  window: { ...defaultWindow },
};

const colors = Random.shuffle(
  Random.chance()
    ? generateColors(6)
    : Random.pick([...autoAlbers, ...mindfulPalettes, ...clrs])
);
const bg = colors.shift()!;
const frame = colors.shift()!;
const jali = colors.shift()!;
const frameSide = colors.shift()!;
const outside = colors.shift()!;

const tiles = [
  (x: number, y: number, w: number, h: number) => {
    const s = [w / 4, h / 4];
    return [
      [0, 4],
      [1, 3],
      [1, 2],
      [2, 2],
      [3, 2],
      [3, 1],
      [4, 0],
    ].map(([dx, dy]) => [x + dx * s[0], y + dy * s[1]]);
  },
  (x: number, y: number, w: number, h: number) => {
    const s = [w / 4, h / 4];
    return [
      [0, 0],
      [1, 1],
      [2, 1],
      [2, 2],
      [2, 3],
      [3, 3],
      [4, 4],
    ].map(([dx, dy]) => [x + dx * s[0], y + dy * s[1]]);
  },
  (x: number, y: number, w: number, h: number) => {
    const s = [w / 4, h / 4];
    return [
      [0, 4],
      [1, 3],
      [2, 3],
      [2, 2],
      [2, 1],
      [3, 1],
      [4, 0],
    ].map(([dx, dy]) => [x + dx * s[0], y + dy * s[1]]);
  },
  (x: number, y: number, w: number, h: number) => {
    const s = [w / 4, h / 4];
    return [
      [0, 0],
      [1, 1],
      [1, 2],
      [2, 2],
      [3, 2],
      [3, 3],
      [4, 4],
    ].map(([dx, dy]) => [x + dx * s[0], y + dy * s[1]]);
  },
];

/** Picked once, so changing the window keeps the pattern. */
const picks = Array.from({ length: config.resolution ** 2 }, () => Random.pick(tiles));

const pane = new Pane() as any;
pane.containerElem_.style.zIndex = 1;

export const sketch = async ({ wrap, context, ...props }: SketchProps) => {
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
  addWindowControls(pane, config.window, () => props.render());

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = bg;
    context.fillRect(0, 0, width, height);
    context.lineWidth = 4;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    const w = width / config.resolution;
    const h = height / config.resolution;

    const [windowWidth, windowHeight] = [width * 0.5, height * 0.8];
    const outline = windowOutline(config.window, windowWidth, windowHeight).map(
      ([x, y]): [number, number] => [width / 2 + x, height * 0.9 - y],
    );
    const opening = outlinePath(outline);

    context.save();
    context.translate(width / 2, height / 2);
    context.scale(config.scale, config.scale);
    context.translate(-width / 2, -height / 2);
    context.translate(-config.offset / 2, 0);

    // The depth: the opening's silhouette slid right a pixel at a time
    context.fillStyle = frameSide;
    context.strokeStyle = frameSide;
    for (let d = config.offset; d >= 0; d--) {
      context.save();
      context.translate(d, 0);
      context.fill(opening);
      context.stroke(opening);
      context.restore();
    }

    // Jali shell (the window)
    context.fillStyle = outside;
    context.save();
    context.fill(opening);
    context.clip(opening);

    // Jali itself
    context.strokeStyle = jali;
    for (let col = 0; col < config.resolution; col++) {
      for (let row = 0; row < config.resolution; row++) {
        const tile = picks[col * config.resolution + row];
        context.beginPath();
        drawPath(context, tile(col * w, row * h, w, h));
        context.stroke();
      }
    }

    context.restore();

    // The front edge: from the point down the left side and along the foot
    context.strokeStyle = frame;
    context.beginPath();
    outline.slice((outline.length - 1) / 2).forEach(([x, y]) => context.lineTo(x, y));
    context.lineTo(...outline[0]);
    context.stroke();
    context.restore();
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: false,
};

ssam(sketch as Sketch<'2d'>, settings);

function generateColors(count: number) {
  const colors = generateColorRamp({
    total: count,
  })
    .reverse()
    .map((color) => formatHex(colorToCSS(color, 'hsl')));

  return colors;
}
