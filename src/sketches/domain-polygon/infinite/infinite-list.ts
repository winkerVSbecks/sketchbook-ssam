import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { createFeed } from './feed';
import { palettes } from './palettes';

// Domain polygon as an infinite list. The domains are dealt like a masonry feed, and each polygon
// starts at the exact point where the one above it ended, so nothing in the list stands alone.
// Scrolling is the playhead: it slides the columns about and the polygons bend with them. All of
// the list that is still to come is squeezed into the bottom of the screen.
//
// Wheel or drag to scroll. R deals a new list.

const query = new URLSearchParams(window.location.search);
const options = {
  seed: Number(query.get('seed')) || Random.rangeFloor(1, 100000),
  columns: 4,
  row: 120,
  pile: 1,
  sway: 0.7,
  invert: 0.3,
  gap: 14,
  line: 2,
  /** Pixels a second it scrolls by itself, for recording. */
  drift: 60,
};
console.log(options.seed);

export const sketch = ({ wrap, context, canvas, height, ...props }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      listening.abort();
      pane.dispose();
      wrap.dispose();
    });
    import.meta.hot.accept(() => wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  let feed = createFeed({ ...options, palettes });
  let scroll = Number(query.get('scroll')) || 0;
  let speed = 0;
  let held: number | null = null;

  const deal = () => {
    feed = createFeed({ ...options, palettes });
  };
  const fresh = () => {
    options.seed = Random.rangeFloor(1, 100000);
    scroll = speed = 0;
    deal();
    pane.refresh();
  };

  const listening = new AbortController();
  const { signal } = listening;
  const toCanvas = () => height / canvas.getBoundingClientRect().height;
  canvas.style.touchAction = 'none';
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      speed = 0;
      scroll += e.deltaY * (e.deltaMode === 1 ? 16 : 1) * toCanvas();
    },
    { signal, passive: false },
  );
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      held = e.clientY;
      speed = 0;
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (held === null || !e.isPrimary) return;
      const moved = (held - e.clientY) * toCanvas();
      held = e.clientY;
      scroll += moved;
      speed = speed * 0.6 + moved * 60 * 0.4;
    },
    { signal },
  );
  for (const type of ['pointerup', 'pointercancel'] as const)
    canvas.addEventListener(type, () => (held = null), { signal });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'r') fresh();
    },
    { signal },
  );

  const pane = new Pane({ title: 'infinite-list' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane.addButton({ title: 'new list (r)' }).on('click', fresh);
  pane.addBinding(options, 'seed', { step: 1 }).on('change', deal);
  pane.addBinding(options, 'columns', { min: 2, max: 8, step: 1 }).on('change', deal);
  pane.addBinding(options, 'invert', { min: 0, max: 1, step: 0.05 }).on('change', deal);
  pane.addBinding(options, 'row', { min: 40, max: 240, step: 1 });
  pane.addBinding(options, 'pile', { min: 0, max: 1, step: 0.01 });
  pane.addBinding(options, 'sway', { min: 0, max: 1, step: 0.01 });
  pane.addBinding(options, 'gap', { min: 0, max: 40, step: 1 });
  pane.addBinding(options, 'line', { min: 0, max: 8, step: 0.5 });
  pane.addBinding(options, 'drift', { min: 0, max: 400, step: 1 });

  wrap.render = ({ deltaTime, width, height }: SketchProps) => {
    const dt = Math.min(deltaTime, 100) / 1000;
    if (held === null) {
      scroll += (speed + options.drift) * dt;
      speed *= Math.exp(-dt * 2.2);
    }
    if (scroll < 0) scroll = speed = 0;
    feed.draw(context, { ...options, width, height, scroll, ink: '#333', paper: '#fff' });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1350],
  pixelRatio: window.devicePixelRatio,
  animate: true,
};

ssam(sketch as Sketch<'2d'>, settings);
