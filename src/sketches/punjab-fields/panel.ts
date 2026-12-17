/**
 * Control panel for the fields: the seed, a button for a new one, and whether
 * the picture grows in. A sketch that pans also gets a pad to move
 * the view with and a button to reset it. It is a page element over the canvas, so no export shows it.
 */
import Random from 'canvas-sketch-util/random';
import { Pane } from 'tweakpane';
import type { Coord } from '../nalee';

export interface PanelParams {
  seed: string;
  animate: boolean;
}

interface PanelConfig {
  /** Where the panel starts. Its controls write to this object. */
  params: PanelParams;
  onSeed: () => void;
  onAnimate: () => void;
  /** Left out, the panel has no pan controls. */
  pan?: PanControl;
}

interface PanControl {
  /** Where the view is. The pad writes to this object. */
  value: Coord;
  /** How far it goes from 0 each way: the pad covers exactly this. */
  reach: Coord;
  onPan: () => void;
  onReset: () => void;
}

/** Call it to remove the panel. */
export interface Panel {
  (): void;
  /** Shows a pan that changed elsewhere. Also fires `onPan`. */
  refreshPan(): void;
}

export function createPanel({ params, onSeed, onAnimate, pan }: PanelConfig): Panel {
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
  // The pad counts y downwards, as the canvas does: its dot moves as the view does.
  const axis = (reach: number) => ({ min: -reach, max: reach, step: 1 });
  const panField =
    pan &&
    pane.addBinding(pan, 'value', {
      label: 'pan',
      picker: 'inline',
      x: axis(pan.reach.x),
      y: axis(pan.reach.y),
    });
  if (pan) {
    panField.on('change', pan.onPan);
    pane.addButton({ title: 'reset view' }).on('click', pan.onReset);
  }

  const remove = () => {
    pane.dispose();
    container.remove();
  };
  return Object.assign(remove, { refreshPan: () => panField?.refresh() });
}
