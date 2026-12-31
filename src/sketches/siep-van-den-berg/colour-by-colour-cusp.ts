import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { toCss } from 'nutelch';
import { Pane } from 'tweakpane';
import { contrastOf, cuspPalette } from '../../colors/cusphanger';
import type { Ground } from '../../colors/cusphanger';
import { applyNoise } from '../../noise-texture';
import { HEIGHT, LAYERS, NO_250, RULES, compose, pieces } from './system';
import type { Block, Layer, Paint } from './system';

/**
 * colour-by-colour with its paints mixed by cusphanger. The painting's five colours keep their
 * jobs and their order from light to dark, as contrast against the ground: a bright, a warm, a deep,
 * a dull version of the deep, and an ink. The hues come off the cusp ring, a different one each.
 * On a dark ground the whole order turns over, so the ink is the lightest.
 * `?seed=` picks a composition, `?colours=` a palette. Seed 0 is the painting itself.
 */
type Mix = {
  /** Which of the three hues. */
  hue: number;
  /** Contrast against the ground. */
  contrast: number;
  /** Share of the hue's chroma that is kept. */
  chroma: number;
};
const MIXES: Record<Exclude<Paint, 'bare'>, Mix> = {
  yellow: { hue: 0, contrast: 2, chroma: 1 },
  red: { hue: 1, contrast: 3.8, chroma: 1 },
  blue: { hue: 2, contrast: 8.5, chroma: 1 },
  slate: { hue: 2, contrast: 4.6, chroma: 0.35 },
  black: { hue: 2, contrast: 15, chroma: 0.5 },
  white: { hue: 0, contrast: 1.12, chroma: 0.5 },
  grey: { hue: 0, contrast: 2.2, chroma: 0.25 },
};

const PICTURE = [1599, 1326];
/** Plain ground around the picture, the same on all four sides. */
const MARGIN = 110;

const given = (name: string, otherwise: number) => {
  const asked = Number(new URLSearchParams(location.search).get(name) ?? otherwise);
  return Number.isFinite(asked) ? Math.max(0, Math.round(asked)) : otherwise;
};
const config = {
  seed: given('seed', 3),
  colours: given('colours', 6),
  hueAngle: 72,
  saturation: 0.8,
  ground: 'light' as Ground,
  view: 'finished' as 'finished' | 'layers' | Layer,
  settled: true,
  grain: 14,
  offBalance: RULES.maxOff,
  thinnest: RULES.minPiece,
  module: RULES.module,
};

function mixPaints(): Record<Paint, string> {
  Random.setSeed(config.colours);
  const { bg, ramps } = cuspPalette({
    angle: config.hueAngle,
    saturation: config.saturation,
    ground: config.ground,
  });
  const byJob = Random.shuffle(ramps) as typeof ramps;
  const mix = ({ hue, contrast, chroma }: Mix) => {
    const off = (c: (typeof ramps)[number][number]) => Math.abs(contrastOf(c, bg.color) - contrast);
    const nearest = byJob[hue].reduce((a, b) => (off(b) < off(a) ? b : a));
    return toCss({ ...nearest, c: nearest.c * chroma });
  };
  const paints = Object.fromEntries(Object.entries(MIXES).map(([k, m]) => [k, mix(m)]));
  return { ...(paints as Record<Exclude<Paint, 'bare'>, string>), bare: bg.css };
}

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Colour by colour, cusp' }) as any;
  if (pane.containerElem_) pane.containerElem_.style.zIndex = '1';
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

  let laid: Block[] = [];
  let finished: Block[] = [];
  const build = () => {
    const { offBalance: maxOff, thinnest: minPiece, module } = config;
    const made = config.seed === 0 ? null : compose(config.seed, { maxOff, minPiece, module });
    laid = made?.laid ?? NO_250;
    finished = made?.blocks ?? NO_250;
  };
  build();
  let paints = mixPaints();
  const recolour = () => {
    paints = mixPaints();
    props.render();
  };

  const rebuild = () => {
    build();
    props.render();
  };
  // Rebuild when a slider is let go: a composition takes a few seconds to settle.
  const letGo = (event: { last?: boolean }) => event.last !== false && rebuild();
  pane.addBinding(config, 'seed', { min: 0, max: 9999, step: 1 }).on('change', letGo);
  pane.addButton({ title: 'Next seed' }).on('click', () => {
    config.seed += 1;
    pane.refresh();
  });
  const colour = pane.addFolder({ title: 'Colour' });
  colour.addBinding(config, 'colours', { min: 0, max: 999, step: 1 }).on('change', recolour);
  colour
    .addBinding(config, 'hueAngle', { label: 'hue angle', min: 10, max: 180, step: 1 })
    .on('change', recolour);
  colour.addBinding(config, 'saturation', { min: 0, max: 1, step: 0.01 }).on('change', recolour);
  colour
    .addBinding(config, 'ground', { options: { light: 'light', dark: 'dark' } })
    .on('change', recolour);
  colour.addButton({ title: 'New colours' }).on('click', () => {
    config.colours = Math.floor(Math.random() * 1000);
    pane.refresh();
  });
  pane
    .addBinding(config, 'view', {
      options: Object.fromEntries(['finished', 'layers', ...LAYERS].map((v) => [v, v])),
    })
    .on('change', () => props.render());
  pane.addBinding(config, 'settled').on('change', () => props.render());
  pane.addBinding(config, 'grain', { min: 0, max: 50, step: 1 }).on('change', () => props.render());
  const rules = pane.addFolder({ title: 'Rules', expanded: false });
  rules
    .addBinding(config, 'offBalance', { label: 'off balance', min: 0.02, max: 0.25, step: 0.005 })
    .on('change', letGo);
  rules.addBinding(config, 'thinnest', { min: 0.02, max: 0.06, step: 0.005 }).on('change', letGo);
  rules.addBinding(config, 'module', { min: 0.13, max: 0.18, step: 0.005 }).on('change', letGo);

  /** Draw at x, y with the given width. With a layer, only that colour's blocks, uncovered. */
  const draw = (x: number, y: number, w: number, layer?: Layer) => {
    const blocks = config.settled ? finished : laid;
    const own = layer ? blocks.filter((b) => b.layer === layer) : blocks;
    const at = (v: number) => Math.round(v * w);
    context.fillStyle = paints.bare;
    context.fillRect(x, y, w, at(HEIGHT));
    // Alone, a colour shows its whole blocks, so black crossing black stays black.
    const shapes = layer ? own.map((b) => ({ ...b, paint: layer as Paint })) : pieces(own);
    for (const p of shapes) {
      context.fillStyle = paints[p.paint];
      const [x0, x1, y0, y1] = [at(p.x0), at(p.x1), at(p.y0), at(p.y1)];
      context.fillRect(x + x0, y + y0, x1 - x0, y1 - y0);
    }
  };

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = paints.bare;
    context.fillRect(0, 0, width, height);
    const inner = width - MARGIN * 2;
    if (config.view === 'finished') draw(MARGIN, MARGIN, inner);
    else if (config.view !== 'layers') draw(MARGIN, MARGIN, inner, config.view);
    else {
      const gap = Math.round(inner * 0.03);
      const w = Math.floor((inner - gap * 2) / 3);
      const h = Math.round(w * HEIGHT);
      const top = Math.round((height - h * 2 - gap) / 2);
      [...LAYERS, undefined].forEach((layer, i) =>
        draw(MARGIN + (i % 3) * (w + gap), top + Math.floor(i / 3) * (h + gap), w, layer),
      );
    }
    if (!config.grain) return;
    // Over everything, margin included, one speck per canvas pixel. Denser screens blend their
    // specks together, so those get stronger ones and the grain reads the same.
    const { canvas } = context;
    const amount = (config.grain * canvas.width) / width;
    context.putImageData(applyNoise(context, canvas.width, canvas.height, amount, 'grayscale'), 0, 0);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [PICTURE[0] + MARGIN * 2, PICTURE[1] + MARGIN * 2],
  pixelRatio: window.devicePixelRatio,
  animate: false,
  attributes: { colorSpace: 'display-p3' },
};

ssam(sketch as Sketch<'2d'>, settings);
