import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import { clientToLogical } from '../../ui/pointer';
import { createMind, options } from './mind';
import type { Vec2 } from './wall';

// Sol LeWitt would never. "If the artist changes his mind midway through the execution of the piece
// he compromises the result and repeats past results." (Sentences on Conceptual Art, 6)
//
// It starts as Wall Drawing 1113, the way also-solving-sol solved it in 2020. Left alone, that is
// all it is. Change your mind by drawing on it: press and the plan stops for good, let go and the
// bands follow your line instead. A quick hand gives thick bands, and the colour you press on is
// dropped. Nothing can be undone, and nothing is remembered, so no two can be the same.
//
// Space walks away from the wall as it is. R starts over.

/** The wall of also-solving-sol: as wide as its triangle's side, and as tall as that triangle. */
const SIZE: Vec2 = [2048, Math.round(2048 * (Math.sqrt(3) / 2))];

export const sketch = ({ wrap, context, canvas, ...props }: SketchProps) => {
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

  const layer = new OffscreenCanvas(...SIZE).getContext('2d')!;
  const mind = createMind(layer, SIZE, {
    range: (min, max) => Random.range(min, max),
    shuffle: (list) => Random.shuffle(list),
  });

  const listening = new AbortController();
  const { signal } = listening;
  const at = (e: PointerEvent): Vec2 => {
    const { x, y } = clientToLogical(canvas, e, () => SIZE);
    return [x, y];
  };
  canvas.style.touchAction = 'none';
  canvas.style.cursor = 'crosshair';
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      mind.press(at(e), e.timeStamp);
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (e.isPrimary) for (const move of e.getCoalescedEvents?.() ?? [e]) mind.draw(at(move));
    },
    { signal },
  );
  for (const type of ['pointerup', 'pointercancel'] as const)
    canvas.addEventListener(type, (e) => e.isPrimary && mind.release(e.timeStamp), { signal });
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.ctrlKey || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'r') mind.start();
      if (e.key !== ' ') return;
      e.preventDefault();
      mind.walkAway();
    },
    { signal },
  );

  const pane = new Pane({ title: 'change-your-mind' }) as any;
  pane.containerElem_.style.zIndex = 1;
  pane.addButton({ title: 'walk away (space)' }).on('click', () => mind.walkAway());
  pane.addButton({ title: 'start over (r)' }).on('click', () => mind.start());
  pane.addBinding(options, 'holes', { min: 0, max: 0.6, step: 0.01 });
  pane.addBinding(options, 'quick', { min: 0.01, max: 0.1, step: 0.001 });
  pane.addBinding(options, 'whimPace', { min: 1000, max: 30000, step: 500, label: 'pace' });

  wrap.render = ({ deltaTime, width, height }: SketchProps) => {
    // A tab that was in the background owes no more than a blink.
    mind.pass(Math.min(deltaTime, 100) / 1000);
    context.drawImage(layer.canvas, 0, 0, width, height);
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: SIZE,
  pixelRatio: 1,
  animate: true,
};

ssam(sketch as Sketch<'2d'>, settings);
