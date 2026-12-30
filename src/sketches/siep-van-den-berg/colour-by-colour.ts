import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { Pane } from 'tweakpane';
import { applyNoise } from '../../noise-texture';
import { HEIGHT, LAYERS, NO_250, RULES, compose, pieces } from './system';
import type { Block, Layer, Paint } from './system';

/**
 * Siep van den Berg's no. 250 as a system: a few big blocks per colour, each colour balanced on
 * its own, painted yellow, red, blue, slate, black, with the crossings coloured in. Once all the
 * layers are in, a second pass shifts blocks until the finished picture settles too. Turn
 * `settled` off to see the layers as they were first laid.
 * `?seed=` picks a composition. Seed 0 is the painting itself, from its measured blocks.
 */
const COLOURS: Record<Paint, string> = {
  yellow: '#c88c0c',
  red: '#c42f17',
  blue: '#0f27a8',
  slate: '#4a6284',
  black: '#141211',
  white: '#e4dfd1',
  grey: '#9f9c89',
  bare: '#dcd8ce',
};

/** Plain ground around the picture, the same on all four sides. */
const GROUND = '#f4f2ee';
const PICTURE = [1599, 1326];
const MARGIN = 110;

const asked = Number(new URLSearchParams(location.search).get('seed') ?? 3);
const config = {
  seed: Number.isFinite(asked) ? Math.max(0, Math.round(asked)) : 3,
  view: 'finished' as 'finished' | 'layers' | Layer,
  settled: true,
  grain: 14,
  offBalance: RULES.maxOff,
  thinnest: RULES.minPiece,
  module: RULES.module,
};

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Colour by colour' }) as any;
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
    context.fillStyle = COLOURS.bare;
    context.fillRect(x, y, w, at(HEIGHT));
    // Alone, a colour shows its whole blocks, so black crossing black stays black.
    const shapes = layer ? own.map((b) => ({ ...b, paint: layer as Paint })) : pieces(own);
    for (const p of shapes) {
      context.fillStyle = COLOURS[p.paint];
      const [x0, x1, y0, y1] = [at(p.x0), at(p.x1), at(p.y0), at(p.y1)];
      context.fillRect(x + x0, y + y0, x1 - x0, y1 - y0);
    }
  };

  wrap.render = ({ width, height }: SketchProps) => {
    context.fillStyle = GROUND;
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
};

ssam(sketch as Sketch<'2d'>, settings);
