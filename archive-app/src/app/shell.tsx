/** The companion's frame: the masthead over one place, with the search and the key sheet. */
import { Suspense, useEffect, useRef, useState, type MouseEvent } from 'react';
import { EmptyState } from '../system/index.ts';
import { KeySheet } from './key-sheet.tsx';
import { currentPlaceKeys, jumpHere, keyAction } from './keys.ts';
import { Masthead } from './masthead.tsx';
import { useNavigation } from './navigation.ts';
import { Palette } from './palette.tsx';
import { inAppHref } from './router.ts';
import { JUMPS, PLACES } from './routes.tsx';

/** How long after `g` a letter still jumps. */
const JUMP_MS = 1200;

type Sheet = 'search' | 'keys';

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('input, textarea, select'));

const overlayOpen = () => document.querySelector('dialog[open], [aria-modal="true"]') !== null;

export function Shell() {
  const { route, move, navigate } = useNavigation();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const placeRef = useRef<HTMLDivElement>(null);
  const gAt = useRef(-Infinity);

  const entry = route && PLACES[route.key];
  const title = entry ? (route.id ?? entry.title) : 'Not found';
  // One mount per address opened from the app; moves inside a place keep it.
  const placeKey = `${route?.key} ${route?.id ?? ''} ${move}`;

  useEffect(() => {
    document.title = `${title} · Sketchbook`;
  }, [title]);

  // A new place starts from its top, not from the link or field that led to it.
  const shownKey = useRef(placeKey);
  useEffect(() => {
    if (shownKey.current === placeKey) return;
    shownKey.current = placeKey;
    placeRef.current?.focus({ preventScroll: true });
  }, [placeKey]);

  const onKey = (e: KeyboardEvent) => {
    if (sheet) {
      // The place must not answer keys pressed under the app's own dialog.
      const inDialog = e.target instanceof Element && e.target.closest('dialog') !== null;
      if (!inDialog || (sheet === 'keys' && e.key === '?')) e.stopImmediatePropagation();
      if (sheet === 'keys' && e.key === '?') setSheet(null);
      return;
    }
    if (e.isComposing) return;
    const action = keyAction(e, {
      typing: isTyping(e.target),
      overlay: overlayOpen(),
      afterG: e.timeStamp - gAt.current < JUMP_MS,
      placeSearch: currentPlaceKeys().some(([keys]) => keys.includes('/')),
      jumps: JUMPS,
    });
    gAt.current = action?.kind === 'prefix' ? e.timeStamp : -Infinity;
    if (!action || action.kind === 'prefix') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (action.kind !== 'jump') setSheet(action.kind);
    // Already there: keep the place as it is.
    else if (action.href === window.location.pathname) jumpHere();
    else navigate(action.href);
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    // Capture: the places listen on `window` too, and must not hear a key the app has taken.
    const listener = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

  /** Plain links anywhere in the app move without a reload; the places need not know. */
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link =
      e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const href = inAppHref(new URL(link.href), new URL(window.location.href));
    if (href === null) return;
    e.preventDefault();
    navigate(href);
  };

  const close = () => setSheet(null);

  return (
    <div className="companion sys" onClick={onClick}>
      <Masthead
        current={route?.key ?? null}
        onSearch={() => setSheet('search')}
        onKeys={() => setSheet('keys')}
      />
      <div className="place" ref={placeRef} tabIndex={-1}>
        {entry ? (
          <Suspense>
            <entry.Place key={placeKey} route={route} />
          </Suspense>
        ) : (
          <main className="page page-inset">
            <EmptyState title="Nothing here">
              {window.location.pathname} is not a place in the companion.
            </EmptyState>
          </main>
        )}
      </div>
      {/* Keys pressed in these dialogs stop here, short of the place's listener on `window`. */}
      <div onKeyDown={(e) => e.stopPropagation()}>
        {sheet === 'keys' && <KeySheet place={entry?.title ?? null} onClose={close} />}
        {sheet === 'search' && (
          <Palette
            onClose={close}
            onOpen={(href) => {
              close();
              navigate(href);
            }}
          />
        )}
      </div>
    </div>
  );
}
