import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { createFeed } from './feed';
import { createList } from './draw-list';

// window/sketch as an infinite, multi-column list. Domains are dealt into the shortest column, some
// as windows and many as nothing but space, and polygons lie across them. Every window shows its own
// piece, and in the open space the polygon is only an outline. Everything arrives as a ghost first, a
// grey block in a grey window, and the block turns out to be a piece of polygon.
//
// It scrolls by itself. Wheel or drag to take over, and it carries on once you let go. R deals a
// new list.

const query = new URLSearchParams(window.location.search);
const options = {
  seed: Number(query.get('seed')) || Random.rangeFloor(1, 100000),
  columns: 4,
  open: 0.5,
  row: 84,
  gap: 24,
  margin: 90,
  wait: 1,
  /** Pixels a second it scrolls by itself, for recording. */
  drift: 60,
};
console.log(options.seed);

export const sketch = ({ wrap, context, canvas, width, height, ...props }: SketchProps) => {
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

  const start = () => createList(createFeed(options), { ...options, width });
  let list = start();
  let scroll = Number(query.get('scroll')) || 0;
  let speed = 0;
  let held: number | null = null;
  /** Seconds since a hand was last on it. */
  let idle = 10;

  const deal = () => {
    list = start();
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
      speed = idle = 0;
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
  pane.addBinding(options, 'open', { min: 0, max: 0.9, step: 0.05 }).on('change', deal);
  pane.addBinding(options, 'row', { min: 40, max: 160, step: 1 }).on('change', deal);
  pane.addBinding(options, 'gap', { min: 0, max: 60, step: 1 }).on('change', deal);
  pane.addBinding(options, 'margin', { min: 0, max: 200, step: 1 }).on('change', deal);
  pane.addBinding(options, 'wait', { min: 0, max: 4, step: 0.1 }).on('change', deal);
  pane.addBinding(options, 'drift', { min: 0, max: 400, step: 1 });

  wrap.render = ({ deltaTime, height }: SketchProps) => {
    const dt = Math.min(deltaTime, 100) / 1000;
    if (held === null) {
      idle += dt;
      // Waits a second and a half, then eases back in.
      const pull = Math.min(1, Math.max(0, idle - 1.5));
      scroll += (speed + options.drift * pull) * dt;
      speed *= Math.exp(-dt * 2.2);
    } else idle = 0;
    if (scroll < 0) scroll = speed = 0;
    list.draw(context, {
      height,
      scroll,
      now: performance.now(),
      density: window.devicePixelRatio,
    });
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [1080, 1350],
  pixelRatio: window.devicePixelRatio,
  animate: true,
};

ssam(sketch as Sketch<'2d'>, settings);
