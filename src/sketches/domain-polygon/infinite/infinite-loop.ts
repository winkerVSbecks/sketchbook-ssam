import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { config } from '../window/config';
import { createList } from './draw-list';
import { createPages } from './pages';

// infinite-list as a loop: nine pages, and the ninth runs back into the first. The playhead is the
// scroll position, so the last frame meets the first, ghosts included. `?seed=` pins the nine pages.

const query = new URLSearchParams(window.location.search);
const seed = Number(query.get('seed')) || Random.rangeFloor(1, 100000);
console.log(seed);

const PAGES = 9;
const SECONDS_A_PAGE = 4;
const duration = PAGES * SECONDS_A_PAGE * 1000;

export const sketch = ({ wrap, context, width, height, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  const pages = createPages({
    seed,
    width,
    height: width,
    margin: [0.125, 0.125],
    gap: config.gap,
    inset: config.inset,
    toolbar: config.window.toolbar,
    loop: PAGES,
  });
  const list = createList(pages, width, 0.6);
  const speed = pages.height / SECONDS_A_PAGE;

  wrap.render = ({ playhead }: SketchProps) => {
    const now = playhead * duration;
    const scroll = (now / 1000) * speed;
    list.draw(context, { height, scroll, now, speed, density: window.devicePixelRatio });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1350],
  pixelRatio: window.devicePixelRatio,
  animate: true,
  duration,
  playFps: 60,
  exportFps: 60,
  framesFormat: ['mp4'],
};

ssam(sketch as Sketch<'2d'>, settings);
