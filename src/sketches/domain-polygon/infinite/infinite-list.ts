import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { config } from '../window/config';
import { createPages } from './pages';
import { createList } from './draw-list';
import { vectorStates } from './vector-loading';
import type { VectorState } from './vector-loading';
import { windowStates } from './window-loading';
import type { WindowState } from './window-loading';

// window/sketch as an infinite scroll. Every page is its own composition, filled by the original
// algorithm, and scrolling brings the next one. Windows arrive as ghosts first, a grey block in a
// grey window, and the block turns out to be a piece of polygon.
//
// It scrolls by itself. Wheel or drag to take over, and it carries on once you let go. R deals a
// new run of pages.

const query = new URLSearchParams(window.location.search);
const options = {
  seed: Number(query.get('seed')) || Random.rangeFloor(1, 100000),
  /** Empty space above and below each composition, as a share of the page. */
  space: 0.125,
  wait: 1,
  /** Pixels a second it scrolls by itself, for recording. */
  drift: 60,
  /** What stands in for an outline while it loads. */
  vector: (query.get('vector') ?? 'spinner') as VectorState,
  /** How a window comes in. */
  window: (query.get('window') ?? 'open') as WindowState,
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

  // Pages are square, like the canvas of window/sketch.
  const start = () =>
    createList(
      createPages({
        seed: options.seed,
        width,
        height: width,
        margin: [0.125, options.space],
        gap: config.gap,
        inset: config.inset,
        toolbar: config.window.toolbar,
      }),
      width,
      options.wait,
    );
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
    // The pages seed `Random` themselves, so it can't be asked for a new seed.
    options.seed = Math.ceil(Math.random() * 100000);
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
  pane.addBinding(options, 'space', { min: 0, max: 0.3, step: 0.005 }).on('change', deal);
  pane.addBinding(options, 'wait', { min: 0, max: 4, step: 0.1 }).on('change', deal);
  pane.addBinding(options, 'window', {
    options: Object.fromEntries(windowStates.map((state) => [state, state])),
  });
  pane.addBinding(options, 'vector', {
    options: Object.fromEntries(vectorStates.map((state) => [state, state])),
  });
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
      vector: options.vector,
      frame: options.window,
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
