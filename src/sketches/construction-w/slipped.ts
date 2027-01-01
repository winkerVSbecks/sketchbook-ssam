import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import { Pane } from 'tweakpane';
import { CELL, COLS, ROWS, STEP, barOf, compose } from './slip-system';
import type { Block, Paint } from './slip-system';

/**
 * After Joost Baljeu's Construction W 12 (1961). Rectangles start locked to a strict grid, flush
 * with each other. Then each steps off it, and the gap it leaves is the white bar. The whole
 * looks the same turned upside down, so they always step in pairs, in opposite directions.
 * `?seed=` picks a composition.
 */
const COLOURS: Record<Paint, string> = {
  light: '#b7b0aa',
  slate: '#857c81',
  black: '#4a3e42',
  red: '#fa1f01',
};
const PAPER = '#f0efe7';

const asked = Number(new URLSearchParams(location.search).get('seed') ?? 18);
const config = {
  seed: Number.isFinite(asked) ? Math.max(1, Math.round(asked)) : 18,
  step: STEP,
  move: true,
  grid: false,
};

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - 8 * (1 - t) ** 4);

/**
 * How far off the grid a pair is, 0 to 1. The loop opens off the grid, closes up from the back,
 * holds, and comes apart from the front.
 */
function slip(playhead: number, pair: number, pairs: number) {
  const late = (pair - 1) / (pairs - 1);
  const close = ease(clamp((playhead - 0.3 - late * 0.16) / 0.11));
  const open = ease(clamp((playhead - 0.66 - (1 - late) * 0.2) / 0.11));
  return 1 - close + open;
}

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

  let blocks: Block[] = compose(config.seed).blocks;
  pane
    .addBinding(config, 'seed', { min: 1, max: 999, step: 1 })
    .on('change', (event: { last?: boolean }) => {
      if (event.last !== false) blocks = compose(config.seed).blocks;
    });
  pane.addButton({ title: 'Next seed' }).on('click', () => {
    config.seed = (config.seed % 999) + 1;
    pane.refresh();
  });
  pane.addBinding(config, 'step', { min: 0, max: 24, step: 1 });
  pane.addBinding(config, 'move');
  pane.addBinding(config, 'grid');

  wrap.render = ({ width, height, playhead }: SketchProps) => {
    context.fillStyle = PAPER;
    context.fillRect(0, 0, width, height);
    context.save();
    context.translate(width / 2, height / 2);

    const [cw, ch] = CELL;
    const pairs = blocks[blocks.length - 1].pair;
    for (const b of blocks) {
      const d = b.sx ? config.step * (config.move ? slip(playhead, b.pair, pairs) : 1) : 0;
      // The bar is bare paper, cut into whatever lies below, before the block goes down.
      context.fillStyle = PAPER;
      context.fillRect(...barOf(b, d, d));
      context.fillStyle = COLOURS[b.paint];
      context.fillRect(b.x * cw + b.sx * d, b.y * ch + b.sy * d, b.w * cw, b.h * ch);
    }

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
  duration: 8_000,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
