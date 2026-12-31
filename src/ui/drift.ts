import type { Shell } from './shell';
import type { ToggleGroup } from './toggle';
import type { Pt } from './types';

/**
 * Carry the loupe round a closed figure of eight while `toggle`'s `id` is on, so a recording of one
 * playhead loops. Moving the loupe by hand switches it off. Call the result once per frame.
 */
export function createDrift(shell: Shell, toggle: ToggleGroup, id = 'drift') {
  let last: Pt | null = null;
  return (playhead: number) => {
    const { loupe, inner } = shell;
    if (!loupe?.visible || !toggle.isActive(id)) {
      last = null;
      return;
    }
    const now = loupe.screenCenter();
    const taken = last && now && Math.hypot(now.x - last.x, now.y - last.y) > 1;
    if (shell.ui.dragging) {
      if (taken) toggle.setActive(id, false);
      return;
    }
    const t = playhead * Math.PI * 2;
    loupe.placeAt({
      x: inner.x + inner.w * (0.5 + 0.24 * Math.sin(t)),
      y: inner.y + inner.h * (0.5 + 0.24 * Math.sin(2 * t + 0.6)),
    });
    last = loupe.screenCenter();
  };
}
