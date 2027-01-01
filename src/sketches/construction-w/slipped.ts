import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { Pane } from 'tweakpane';
import { SCHEMES, paintOf } from './slip-colours';
import { CELL, COLS, ROWS, STEP, barOf, journey, travel } from './slip-system';
import type { Block } from './slip-system';

/**
 * After Joost Baljeu's Construction W 12 (1961). Rectangles start locked to a strict grid, flush
 * with each other. Then each steps off it, and the gap it leaves is the bar. The whole looks the
 * same turned upside down, so they always move in pairs, in opposite directions.
 * From there they lock again, travel to another composition, across and then up or down, and
 * step off once more. After four it is back at the first.
 * `?seed=` picks the compositions, `?colours=` a scheme by name, `?hue=` where its hues start.
 */
const STOPS = 4;

const query = new URLSearchParams(location.search);
const given = (name: string, otherwise: number) => {
  const asked = Number(query.get(name) ?? otherwise);
  return Number.isFinite(asked) ? Math.max(0, Math.round(asked)) : otherwise;
};
const named = query.get('colours') ?? 'opposites';
const colours = Object.hasOwn(SCHEMES, named) ? named : 'opposites';
const config = {
  seed: Math.max(1, given('seed', 18)),
  colours,
  hue: given('hue', SCHEMES[colours].hue ?? 0) % 360,
  step: STEP,
  move: true,
  grid: false,
};

export const sketch = ({ wrap, context, ...props }: SketchProps) => {
  const pane = new Pane({ title: 'Slipped' }) as any;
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

  let stops = journey(config.seed, STOPS);
  pane
    .addBinding(config, 'seed', { min: 1, max: 999, step: 1 })
    .on('change', (event: { last?: boolean }) => {
      if (event.last !== false) stops = journey(config.seed, STOPS);
    });
  pane.addButton({ title: 'Next seed' }).on('click', () => {
    config.seed = (config.seed % 999) + 1;
    pane.refresh();
  });

  let scheme = SCHEMES[config.colours].mix(config.hue);
  const remix = () => {
    scheme = SCHEMES[config.colours].mix(config.hue);
  };
  pane
    .addBinding(config, 'colours', {
      options: Object.fromEntries(Object.keys(SCHEMES).map((name) => [name, name])),
    })
    .on('change', () => {
      config.hue = SCHEMES[config.colours].hue ?? config.hue;
      hue.disabled = SCHEMES[config.colours].hue === undefined;
      pane.refresh();
      remix();
    });
  const hue = pane.addBinding(config, 'hue', { min: 0, max: 359, step: 1 }).on('change', remix);
  hue.disabled = SCHEMES[config.colours].hue === undefined;
  pane.addBinding(config, 'step', { min: 0, max: 24, step: 1 });
  pane.addBinding(config, 'move');
  pane.addBinding(config, 'grid');

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = scheme.ground;
    context.fillRect(0, 0, width, height);
    context.save();
    context.translate(width / 2, height / 2);

    const [cw, ch] = CELL;
    const now = config.move ? playhead * STOPS : 0;
    const stop = Math.floor(now) % STOPS;
    const [from, to] = [stops[stop], stops[(stop + 1) % STOPS]];
    from.forEach((start, i) => {
      const [b, off] = travel(start, to[i], now % 1, from[from.length - 1].pair);
      const d = b.sx ? config.step * off : 0;
      // The bar is bare ground, cut into whatever lies below, before the block goes down.
      context.fillStyle = scheme.ground;
      if (d) context.fillRect(...barOf(b, d, d));
      context.fillStyle = paintOf(scheme, b, i);
      context.fillRect(b.x * cw + b.sx * d, b.y * ch + b.sy * d, b.w * cw, b.h * ch);
    });

    if (config.grid) {
      context.strokeStyle = '#1f6feb';
      context.lineWidth = 1;
      context.beginPath();
      for (let x = -COLS; x <= COLS; x++) {
        context.moveTo(x * cw, -ROWS * ch);
        context.lineTo(x * cw, ROWS * ch);
      }
      for (let y = -ROWS; y <= ROWS; y++) {
        context.moveTo(-COLS * cw, y * ch);
        context.lineTo(COLS * cw, y * ch);
      }
      context.stroke();
    }
    context.restore();
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1080],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: STOPS * 5_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
