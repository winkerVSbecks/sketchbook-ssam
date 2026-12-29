/** The app's search: type, move with the arrows, Enter opens. */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Dialog, Field, KeyHint } from '../system/index.ts';
import { hrefOf } from './router.ts';
import { NAV } from './routes.tsx';
import { findEntries, type Entry } from './search.ts';

/** Enough to scroll through; past this, another word is quicker. */
const SHOWN = 60;

const place = (title: string, href: string, meta = ''): Entry => ({
  code: 'place',
  title,
  meta,
  href,
  words: '',
});

const PLACE_ENTRIES: Entry[] = [
  ...NAV.map(({ label, href, jump }) => place(label, href, `g ${jump}`)),
  place('Queue', '/posts#queue'),
  place('Pilot', hrefOf('pilot')!),
  place('Style guide', hrefOf('styleguide')!),
];

export type PaletteProps = { onOpen: (href: string) => void; onClose: () => void };

export function Palette({ onOpen, onClose }: PaletteProps) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    let live = true;
    import('./search-data.ts')
      .then(({ loadEntries }) => loadEntries((next) => live && setEntries(next)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  const found = useMemo(
    () => (query.trim() ? findEntries([...PLACE_ENTRIES, ...entries], query) : PLACE_ENTRIES),
    [entries, query],
  );
  const shown = found.slice(0, SHOWN);
  const at = Math.min(active, shown.length - 1);
  const optionId = (i: number) => `${listId}-${i}`;

  useEffect(() => {
    listRef.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at, shown]);

  const onKeyDown = (e: KeyboardEvent) => {
    // Enter that ends an input-method composition is not an answer.
    if (e.nativeEvent.isComposing) return;
    const last = shown.length - 1;
    if (e.key === 'ArrowDown') setActive(at >= last ? 0 : at + 1);
    else if (e.key === 'ArrowUp') setActive(at <= 0 ? last : at - 1);
    else if (e.key === 'Enter') {
      const entry = shown[at];
      if (entry) onOpen(entry.href);
    } else return;
    e.preventDefault();
  };

  return (
    <Dialog title="Search" onClose={onClose}>
      <Field
        label="Find"
        placeholder="Sketch, series, place or date"
        autoFocus
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={shown.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown[at] && optionId(at)}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul ref={listRef} id={listId} className="search-list" role="listbox" aria-label="Results">
        {shown.map((entry, i) => (
          <li
            key={entry.href}
            id={optionId(i)}
            className="sys-row"
            role="option"
            aria-selected={i === at}
            // Not `mouseenter`: a list that scrolls under a still pointer must not move the pick.
            onMouseMove={() => i !== at && setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onOpen(entry.href)}
          >
            <span className="sys-row-code">{entry.code}</span>
            <span className="sys-row-body">
              <span className="sys-row-title">{entry.title}</span>
              <span className="sys-row-meta">{entry.meta}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="search-foot">
        <span role="status">
          {failed
            ? 'Could not read everything. Is the companion still running?'
            : shown.length === 0
              ? `Nothing matches “${query.trim()}”.`
              : found.length > SHOWN
                ? `First ${SHOWN} of ${found.length}`
                : `${found.length} ${query.trim() ? 'found' : 'places'}`}
        </span>
        <KeyHint keys={['↑', '↓']}>move</KeyHint>
        <KeyHint keys={['↵']}>open</KeyHint>
        <KeyHint keys={['esc']}>close</KeyHint>
      </p>
    </Dialog>
  );
}
