import { ssam } from 'ssam';
import type { Sketch } from 'ssam';
import { mountInversion, settings } from './inversion';

// GENUARY through squares. Saved variant: the seed fixes the layout and colours.
export const sketch: Sketch<'webgl2'> = (props) => {
  if (import.meta.hot) {
    import.meta.hot.dispose(() => props.wrap.dispose());
    import.meta.hot.accept(() => props.wrap.hotReload());
  }
  import.meta.hot?.on('mcp:export', () => {
    props.exportFrame();
  });

  mountInversion({ seed: '8', scene: 'letters', mirrorSides: [4] }, props);
};

ssam(sketch as Sketch<'webgl2'>, settings);
