import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { Pane } from 'tweakpane';
import { H, RULES, W, YARNS, hash, weave } from './delhi-system';

/**
 * New carpets in the language of the old Delhi Terminal 3 corridor carpet: loose brickwork in
 * cream and stripes, dark blocks with a corner sliced off, crimson and yellow along the edges.
 * The canvas is one repeat, 384 by 480 tufts, and it tiles. `?seed=` picks a carpet.
 */
const COLOURS: Record<(typeof YARNS)[number], string> = {
  cream: '#dccbab',
  sand: '#d0b687',
  camel: '#bb9862',
  tan: '#a9774a',
  rust: '#96593a',
  brown: '#673626',
  umber: '#4a2a22',
  crimson: '#8c1230',
  yellow: '#dba52c',
};

const asked = Number(new URLSearchParams(location.search).get('seed') ?? 5);
const config = {
  seed: Number.isFinite(asked) ? Math.max(0, Math.round(asked)) : 5,
  repeats: 1,
  pile: 0.3,
  ...RULES,
};

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Delhi carpet' }) as any;
  pane.containerElem_.style.zIndex = '1';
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

  let { tufts } = weave(config.seed, config);
  const redraw = () => props.render();
  const rebuild = () => {
    ({ tufts } = weave(config.seed, config));
    redraw();
  };
  pane.addBinding(config, 'seed', { min: 0, max: 9999, step: 1 }).on('change', rebuild);
  pane.addButton({ title: 'Next seed' }).on('click', () => {
    config.seed += 1;
    pane.refresh();
  });
  pane.addBinding(config, 'repeats', { min: 1, max: 3, step: 1 }).on('change', redraw);
  pane.addBinding(config, 'pile', { min: 0, max: 1, step: 0.05 }).on('change', redraw);
  const rules = pane.addFolder({ title: 'Rules', expanded: false });
  rules.addBinding(config, 'dark', { min: 0, max: 30, step: 1 }).on('change', rebuild);
  rules.addBinding(config, 'accents', { min: 0, max: 16, step: 1 }).on('change', rebuild);
  rules.addBinding(config, 'sliced', { min: 0, max: 1, step: 0.05 }).on('change', rebuild);

  const rgb = YARNS.map((name) => {
    const hex = parseInt(COLOURS[name].slice(1), 16);
    return [hex >> 16, (hex >> 8) & 255, hex & 255];
  });

  wrap.render = () => {
    const { canvas } = context;
    const image = context.createImageData(canvas.width, canvas.height);
    const perTuft = canvas.width / (W * config.repeats);
    for (let py = 0, p = 0; py < canvas.height; py++) {
      const ty = Math.floor(py / perTuft);
      const v = (py + 0.5) / perTuft - ty - 0.5;
      for (let px = 0; px < canvas.width; px++, p += 4) {
        const tx = Math.floor(px / perTuft);
        const u = (px + 0.5) / perTuft - tx - 0.5;
        // Each tuft is a small mound: dark where it meets the next, and no two quite alike.
        const mound = 1 - config.pile * 1.6 * (u * u + v * v);
        const shade = mound * (1 + config.pile * 0.3 * (hash(tx, ty, 7) - 0.4));
        const c = rgb[tufts[(ty % H) * W + (tx % W)]];
        image.data[p] = c[0] * shade;
        image.data[p + 1] = c[1] * shade;
        image.data[p + 2] = c[2] * shade;
        image.data[p + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [W * 3, H * 3],
  pixelRatio: window.devicePixelRatio,
  animate: false,
};

ssam(sketch as Sketch<'2d'>, settings);
