import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { Pane } from 'tweakpane';
import { MAP, RULES, SCREEN, frame, weave } from './delhi-handheld-system';
import type { Dither } from './delhi-handheld-system';

/**
 * The Delhi carpet for an old black and white handheld: 160 by 144 pixels, every tone a dither.
 * A grey wave rolls through each block, and the cloth is the threshold matrix it is dithered with.
 * `walk` scrolls one whole map per loop, so it joins up. `?seed=` picks a carpet.
 */
const SCALE = 8;
/** Steps in the wave per loop. 16 a second. */
const STEPS = 128;

const asked = Number(new URLSearchParams(location.search).get('seed') ?? 88);
const config = {
  seed: Number.isFinite(asked) ? Math.max(0, Math.round(asked)) : 88,
  /** 1 is the handheld's own 160 by 144. 2 and 4 cut each of its pixels finer. */
  fine: 2,
  wholeMap: false,
  dither: 'wave' as Dither,
  /** Swap black and white: pale marks on a black ground. */
  invert: true,
  walk: false,
  ...RULES,
};

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Delhi handheld' }) as any;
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

  const map = document.createElement('canvas');
  const mapContext = map.getContext('2d')!;
  let made: ReturnType<typeof weave>;
  let image: ImageData;
  let shown = '';
  const build = () => {
    made = weave(config.seed, config, config.fine);
    map.width = map.height = made.side;
    image = mapContext.createImageData(made.side, made.side);
    shown = '';
  };
  build();
  /** Redraw the map, only when the wave has moved on a step. */
  const show = (step: number) => {
    const key = `${config.invert} ${config.dither === 'wave' ? step : 'flat'}`;
    if (key === shown) return;
    shown = key;
    const pixels = config.dither === 'wave' ? frame(made.cloth, step / STEPS) : made.flat;
    const out = new Uint32Array(image.data.buffer);
    const [ground, mark] = config.invert ? [0xff000000, 0xffffffff] : [0xffffffff, 0xff000000];
    for (let i = 0; i < out.length; i++) out[i] = pixels[i] ? mark : ground;
    mapContext.putImageData(image, 0, 0);
  };

  pane.addBinding(config, 'seed', { min: 0, max: 9999, step: 1 }).on('change', build);
  pane.addButton({ title: 'Next seed' }).on('click', () => {
    config.seed += 1;
    pane.refresh();
  });
  pane
    .addBinding(config, 'fine', { options: { 'handheld 160 x 144': 1, '320 x 288': 2, '640 x 576': 4 } })
    .on('change', build);
  pane.addBinding(config, 'wholeMap', { label: 'whole map' });
  pane.addBinding(config, 'dither', { options: { wave: 'wave', flat: 'flat' } });
  pane.addBinding(config, 'invert');
  pane.addBinding(config, 'walk');
  const rules = pane.addFolder({ title: 'Rules', expanded: false });
  rules.addBinding(config, 'dark', { min: 0, max: 20, step: 1 }).on('change', build);
  rules.addBinding(config, 'accents', { min: 0, max: 12, step: 1 }).on('change', build);
  rules.addBinding(config, 'sliced', { min: 0, max: 1, step: 0.05 }).on('change', build);

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    show(Math.floor(playhead * STEPS) % STEPS);
    // The view moves by whole pixels, as the hardware does.
    const pixel = SCALE / config.fine / (config.wholeMap ? 2 : 1);
    const scroll = config.walk ? Math.floor((1 - playhead) * made.side) % made.side : 0;
    const side = made.side * pixel;
    context.imageSmoothingEnabled = false;
    for (let y = -scroll * pixel; y < height; y += side) {
      for (let x = 0; x < width; x += side) context.drawImage(map, x, y, side, side);
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [SCREEN[0] * SCALE, SCREEN[1] * SCALE],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: 8000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
