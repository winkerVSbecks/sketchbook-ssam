import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { config } from '../window/config';
import { drawPop } from './draw-pop';
import { CARDS, createFeed, FEED_DURATION } from './feed';
import { createNeons } from './neon';
import { createPages } from './pages';

// Fork of infinite-slide the other way round: the polygon stays put and the windows move. Each card
// swipes in with nothing but its polygon, as vertices and lines, and then the windows pop open over
// it one after another and turn what they cover solid. `?seed=` pins the cards.

const query = new URLSearchParams(window.location.search);
const options = {
  seed: Number(query.get('seed')) || Random.rangeFloor(1, 100000),
  /** How long a window takes to open. */
  seconds: 0.4,
  /** Between one window and the next, in seconds. A page with many windows goes faster. */
  stagger: 0.14,
};
/** The first opens this long before the swipe has quite settled, in milliseconds. */
const EARLY = 100;
/** All of a page's windows set off within this many seconds. */
const WITHIN = 0.9;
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
  const start = () => ({
    pages: createPages({
      seed: options.seed,
      width,
      height: width,
      margin: [0.125, 0.125],
      gap: config.gap,
      inset: config.inset,
      toolbar: config.window.toolbar,
      loop: CARDS,
    }),
    // Nine hues, evenly round the wheel, and neighbours nearly opposite: the last and first too.
    neonOf: createNeons(options.seed, 4 / CARDS),
  });
  let cards = start();
  const deal = () => {
    cards = start();
  };

  const pane = new Pane({ title: 'infinite-pop' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane.addBinding(options, 'seconds', { min: 0.1, max: 1.2, step: 0.05 });
  pane.addBinding(options, 'stagger', { min: 0, max: 0.5, step: 0.01 });
  pane.addBinding(options, 'seed', { step: 1 }).on('change', deal);

  wrap.render = ({ playhead }: SketchProps) => {
    // A lap in, so that the first card has a past: it was swiped in at the end of the last one.
    const now = (1 + playhead) * FEED_DURATION;
    drawPop(context, cards.pages, cards.neonOf, width, {
      height,
      scroll: feed.scroll(now),
      progress: (card, order, count) => {
        const since = (now - feed.stop(card).load + EARLY) / 1000;
        return (since - order * Math.min(options.stagger, WITHIN / count)) / options.seconds;
      },
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1350],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  attributes: { colorSpace: 'display-p3' },
  duration: FEED_DURATION,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
