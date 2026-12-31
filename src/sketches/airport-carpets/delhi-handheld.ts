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
  /** Canvas pixels per screen pixel. 8 is the handheld's screen, 4 shows the whole map. */
  pixel: SCALE,
  dither: 'wave' as Dither,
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
  map.width = map.height = MAP;
  const mapContext = map.getContext('2d')!;
  const image = mapContext.createImageData(MAP, MAP);
  image.data.fill(255);
  let made = weave(config.seed, config);
  let shown = '';
  const build = () => {
    made = weave(config.seed, config);
    shown = '';
  };
  /** Redraw the map, only when the wave has moved on a step. */
  const show = (step: number) => {
    const key = config.dither === 'wave' ? `wave ${step}` : 'flat';
    if (key === shown) return;
    shown = key;
    const pixels = config.dither === 'wave' ? frame(made.cloth, step / STEPS) : made.flat;
    pixels.forEach((black, i) => image.data.fill(black ? 0 : 255, i * 4, i * 4 + 3));
    mapContext.putImageData(image, 0, 0);
  };

  pane.addBinding(config, 'seed', { min: 0, max: 9999, step: 1 }).on('change', build);
  pane.addButton({ title: 'Next seed' }).on('click', () => {
    config.seed += 1;
    pane.refresh();
  });
  pane.addBinding(config, 'pixel', { options: { screen: SCALE, 'whole map': SCALE / 2 } });
  pane.addBinding(config, 'dither', { options: { wave: 'wave', flat: 'flat' } });
  pane.addBinding(config, 'walk');
  const rules = pane.addFolder({ title: 'Rules', expanded: false });
  rules.addBinding(config, 'dark', { min: 0, max: 20, step: 1 }).on('change', build);
  rules.addBinding(config, 'accents', { min: 0, max: 12, step: 1 }).on('change', build);
  rules.addBinding(config, 'sliced', { min: 0, max: 1, step: 0.05 }).on('change', build);

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    show(Math.floor(playhead * STEPS) % STEPS);
    // The view moves by whole screen pixels, as the hardware does.
    const scroll = config.walk ? Math.floor((1 - playhead) * MAP) % MAP : 0;
    const side = MAP * config.pixel;
    context.imageSmoothingEnabled = false;
    for (let y = -scroll * config.pixel; y < height; y += side) {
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
