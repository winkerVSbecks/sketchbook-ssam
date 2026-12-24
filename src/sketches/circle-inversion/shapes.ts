import { ssam } from 'ssam';
import type { Sketch } from 'ssam';
import Random from 'canvas-sketch-util/random';
import { mountInversion, settings } from './inversion';

// A new layout, drawing and palette on every reload. Change `scene` and `mirrorSides` to explore;
// to keep one, copy this file and set `seed` to the number in the console.
export const sketch: Sketch<'webgl2'> = (props) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => props.wrap.dispose());
    import.meta.hot.accept(() => props.wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  mountInversion({ seed: String(Random.getRandomSeed()), scene: 'mixed', mirrorSides: [0] }, props);
};

ssam(sketch as Sketch<'webgl2'>, settings);
