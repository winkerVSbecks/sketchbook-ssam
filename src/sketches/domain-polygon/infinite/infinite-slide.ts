import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { config } from '../window/config';
import { drawSlide } from './draw-slide';
import { CARDS, createFeed, FEED_DURATION } from './feed';
import { createNeons } from './neon';
import { createPages } from './pages';
import { directions } from './slide';
import type { Direction } from './slide';

// Fork of infinite-loop with nothing to load. Each card swipes in with its windows empty, and then
// its polygon slides through them in one piece: across on one card, down on the next. `?seed=` pins
// the cards, `?direction=` the way they go.

const query = new URLSearchParams(window.location.search);
const options = {
  seed: Number(query.get('seed')) || Random.rangeFloor(1, 100000),
  direction: (query.get('direction') ?? 'both') as Direction,
  /** How long a polygon takes to slide in. */
  seconds: 1.4,
};
/** Sets off this long before the swipe has quite settled, in milliseconds. */
const EARLY = 200;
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

  const pane = new Pane({ title: 'infinite-slide' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane.addBinding(options, 'direction', {
    options: Object.fromEntries(directions.map((way) => [way, way])),
  });
  pane.addBinding(options, 'seconds', { min: 0.3, max: 2.4, step: 0.1 });
  pane.addBinding(options, 'seed', { step: 1 }).on('change', deal);

  wrap.render = ({ playhead }: SketchProps) => {
    // A lap in, so that the first card has a past: it was swiped in at the end of the last one.
    const now = (1 + playhead) * FEED_DURATION;
    drawSlide(context, cards.pages, cards.neonOf, width, {
      height,
      scroll: feed.scroll(now),
      progress: (card) => (now - feed.stop(card).load + EARLY) / (options.seconds * 1000),
      direction: options.direction,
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
