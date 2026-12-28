import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { config } from '../window/config';
import { createList } from './draw-list';
import { CARDS, createFeed, FEED_DURATION } from './feed';
import { createPages } from './pages';
import { vectorStates } from './vector-loading';
import type { VectorState } from './vector-loading';
import { windowStates } from './window-loading';
import type { WindowState } from './window-loading';

// infinite-list as a feed of cards, on a loop: swipe up, load, swipe up, load. Each page is a card,
// there are nine, and the ninth runs back into the first. All of it follows from the playhead, so
// the last frame meets the first. `?seed=` pins the cards, `?window=` and `?vector=` how each
// thing loads.

const query = new URLSearchParams(window.location.search);
const options = {
  seed: Number(query.get('seed')) || Random.rangeFloor(1, 100000),
  /** What stands in for an outline while it loads. */
  vector: (query.get('vector') ?? 'spinner') as VectorState,
  /** How a window comes in. */
  window: (query.get('window') ?? 'open') as WindowState,
  /** Stretches the uneven pause before each thing loads. */
  wait: 1,
};
console.log(options.seed);

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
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

  const feed = createFeed(width, height);
  const start = () =>
    createList(
      createPages({
        seed: options.seed,
        width,
        height: width,
        margin: [0.125, 0.125],
        gap: config.gap,
        inset: config.inset,
        toolbar: config.window.toolbar,
        loop: CARDS,
      }),
      width,
      options.wait,
    );
  let list = start();
  const deal = () => {
    list = start();
  };

  const pane = new Pane({ title: 'infinite-loop' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane.addBinding(options, 'window', {
    options: Object.fromEntries(windowStates.map((state) => [state, state])),
  });
  pane.addBinding(options, 'vector', {
    options: Object.fromEntries(vectorStates.map((state) => [state, state])),
  });
  pane.addBinding(options, 'wait', { min: 0, max: 2, step: 0.1 }).on('change', deal);
  pane.addBinding(options, 'seed', { step: 1 }).on('change', deal);

  wrap.render = ({ playhead }: SketchProps) => {
    // A lap in, so that the first card has a past: it was swiped in at the end of the last one.
    const now = (1 + playhead) * FEED_DURATION;
    list.draw(context, {
      height,
      scroll: feed.scroll(now),
      now,
      stop: feed.stop,
      vector: options.vector,
      frame: options.window,
      density: window.devicePixelRatio,
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1350],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration: FEED_DURATION,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
