/**
 * The app-wide keys, and the list each place gives the one `?` sheet.
 *
 * A place calls `usePlaceKeys(SHORTCUTS)` with a constant list. It does not handle `?` or draw a
 * sheet of its own: the app does both. A place that lists `/` keeps it for its own search.
 */
import { useEffect, useSyncExternalStore } from 'react';

/** The keys of a row are alternatives, unless the row says they are pressed in order. */
export type Shortcut = [keys: string[], action: string];

let placeKeys: readonly Shortcut[] = [];
const listeners = new Set<() => void>();

function setPlaceKeys(rows: readonly Shortcut[]) {
  placeKeys = rows;
  for (const changed of listeners) changed();
}

/** Lists a place's shortcuts in the `?` sheet while it is on screen. `rows` must be a constant. */
export function usePlaceKeys(rows: readonly Shortcut[]): void {
  useEffect(() => {
    setPlaceKeys(rows);
    return () => {
      if (placeKeys === rows) setPlaceKeys([]);
    };
  }, [rows]);
}

export const currentPlaceKeys = (): readonly Shortcut[] => placeKeys;

export const useCurrentPlaceKeys = (): readonly Shortcut[] =>
  useSyncExternalStore((changed) => {
    listeners.add(changed);
    return () => listeners.delete(changed);
  }, currentPlaceKeys);

// ---------- which key does what ----------

export type KeyPress = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'repeat'>;

export type KeyContext = {
  /** the key was pressed in a field */
  typing: boolean;
  /** a dialog is open, the app's or a place's own */
  overlay: boolean;
  /** `g` was the key before, a moment ago */
  afterG: boolean;
  /** the place uses `/` itself */
  placeSearch: boolean;
  /** letter → address */
  jumps: ReadonlyMap<string, string>;
};

export type KeyAction =
  { kind: 'search' } | { kind: 'keys' } | { kind: 'prefix' } | { kind: 'jump'; href: string };

/**
 * What a key press means to the app, or null when it is the place's own. `prefix` still reaches
 * the place: on Renders, `g` alone is the contact sheet.
 */
export function keyAction(press: KeyPress, context: KeyContext): KeyAction | null {
  const { key, metaKey, ctrlKey, altKey, repeat } = press;
  if (context.typing || context.overlay || repeat) return null;
  if ((metaKey || ctrlKey) && !altKey && key.toLowerCase() === 'k') return { kind: 'search' };
  if (metaKey || ctrlKey || altKey) return null;
  const href = context.afterG ? context.jumps.get(key) : undefined;
  if (href !== undefined) return { kind: 'jump', href };
  if (key === 'g') return { kind: 'prefix' };
  if (key === '?') return { kind: 'keys' };
  if (key === '/' && !context.placeSearch) return { kind: 'search' };
  return null;
}
