/**
 * Control panel for the fields: the seed, a button for a new one, and whether
 * the picture grows in. It is a page element over the canvas, so no export shows it.
 */
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';

export interface PanelParams {
  seed: string;
  animate: boolean;
}

interface PanelConfig {
  /** Where the panel starts. Its controls write to this object. */
  params: PanelParams;
  onSeed: () => void;
  onAnimate: () => void;
}

/** Builds the panel and returns a function that removes it. */
export function createPanel({ params, onSeed, onAnimate }: PanelConfig): () => void {
  const container = document.createElement('div');
  Object.assign(container.style, {
    position: 'fixed',
    top: '8px',
    right: '8px',
    width: '256px',
    zIndex: '1',
  });
  // ssam pauses on a space typed anywhere in the window, and swallows it.
  container.addEventListener('keydown', (event) => {
    if (event.key === ' ') event.stopPropagation();
  });
  document.body.appendChild(container);

  const pane = new Pane({ container, title: 'Fields of Punjab' }) as any;
  const seedField = pane.addBinding(params, 'seed', { label: 'seed' });
  seedField.on('change', onSeed);
  pane.addButton({ title: 'random seed' }).on('click', () => {
    params.seed = Random.getRandomSeed();
    // Shows the new seed, which also fires the field's change event.
    seedField.refresh();
  });
  pane.addBinding(params, 'animate', { label: 'animate' }).on('change', onAnimate);

  return () => {
    pane.dispose();
    container.remove();
  };
}
