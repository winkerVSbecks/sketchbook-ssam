import { ssam } from 'ssam';
import type { Sketch, SketchProps, SketchSettings } from 'ssam';

// Stands in for a sketch that awaits a web font (bauhaus/nalee-composition)
// before drawing. ssam creates the canvas before this setup resolves but only
// attaches its export hotkey after it, so a renderer that treats "a canvas
// exists" as ready exports into that gap and times out. Deliberately no
// per-sketch `mcp:export` handler: the export must go through the global one in
// src/index.ts, as it does for the real sketches.
const SETUP_DELAY_MS = 1_500;

export const sketch: Sketch<'2d'> = async ({ wrap, context }: SketchProps) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => wrap.dispose());
    import.meta.hot.accept(() => wrap.hotReload());
  }

  await new Promise((resolve) => setTimeout(resolve, SETUP_DELAY_MS));

  wrap.render = ({ width, height }: SketchProps) => {
    const bands = 8;
    for (let i = 0; i < bands; i++) {
      context.fillStyle = i % 2 === 0 ? '#111' : '#eee';
      context.fillRect((i * width) / bands, 0, width / bands, height);
    }
  };
};

export const settings: SketchSettings = {
  mode: '2d',
  dimensions: [512, 512],
  pixelRatio: 1,
  animate: false,
};

ssam(sketch as Sketch<'2d'>, settings);
