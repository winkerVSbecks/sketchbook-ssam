/**
 * Works: a card catalogue over every archived sketch.
 *
 * Three fixed columns, nothing to pan or zoom. The ledger (left) is the
 * overview: clusters, colour systems, threads and insights as counted lists,
 * plus a sketches-per-month histogram. Picking one row sets the centre to
 * that set, grouped by cluster, series, month, colour system or year at a
 * fixed size. Selecting a sketch opens the drawer (right). Picks replace each
 * other; the whole view lives in the URL hash. Keyboard-first: `?` shows
 * shortcuts.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Button,
  Code,
  EmptyState,
  KeyHint,
  Numeral,
  Placard,
  Rail,
  TextLink,
  ToggleGroup,
  type ToggleOption,
} from '../system/index.ts';
import { data, INSIGHT_KIND, nodesById } from './corpus.ts';
import { Drawer, seriesHref, useCopy } from './drawer.tsx';
import { Ledger } from './ledger.tsx';
import {
  groupNodes,
  isSequence,
  matchesQuery,
  nodesFor,
  runCommand,
  samePick,
  sameView,
  viewFromHash,
  viewToHash,
  type Group,
  type GroupBy,
  type LedgerPick,
  type TagField,
  type ViewState,
} from './model.ts';
import { useRunner } from './runner.ts';
import { Tile } from './tile.tsx';

/** In the order of their number keys. */
const GROUPINGS: ToggleOption<GroupBy>[] = [
  { value: 'cluster', label: 'Cluster' },
  { value: 'series', label: 'Series' },
  { value: 'month', label: 'Month' },
  { value: 'system', label: 'Colour system' },
  { value: 'year', label: 'Year' },
];

const SIZES: ToggleOption<'sheet' | 'plates'>[] = [
  { value: 'sheet', label: 'Sheet' },
  { value: 'plates', label: 'Plates' },
];

const FIELD_LABEL: Record<TagField, string> = {
  concepts: 'concept',
  techniques: 'technique',
  forms: 'form',
};

const SHORTCUTS: [string[], string][] = [
  [['←', '→'], 'previous / next sketch'],
  [['↑', '↓'], 'sketch above / below'],
  [['1', '…', '5'], 'group by cluster, series, month, colour system or year'],
  [['p'], 'sheet / plates'],
  [['/'], 'search'],
  [['c'], 'copy the run command'],
  [['esc'], 'close the drawer, clear search, then show everything'],
  [['?'], 'shortcuts'],
];

const plural = (n: number) => (n === 1 ? 'sketch' : 'sketches');

/** Heading, count line and prose for whatever the ledger has picked. */
function describe(pick: LedgerPick): { title: string; kind: string | null; body: string | null } {
  switch (pick.kind) {
    case 'all':
      return { title: 'All sketches', kind: null, body: null };
    case 'cluster': {
      const c = data.clusters.find((c) => c.key === pick.key);
      return { title: c?.name ?? pick.key, kind: 'cluster', body: c?.blurb ?? null };
    }
    case 'system': {
      const s = data.colorSystems.find((s) => s.key === pick.key);
      return {
        title: s?.name ?? pick.key,
        kind: `colour system · ${s?.source ?? ''}`,
        body: s?.blurb ?? null,
      };
    }
    case 'thread': {
      const t = data.threads.find((t) => t.key === pick.key);
      return { title: t?.name ?? pick.key, kind: 'thread, in order', body: t?.note ?? null };
    }
    case 'insight': {
      const i = data.insights[pick.index];
      return {
        title: i?.title ?? 'Insight',
        kind: `insight · ${INSIGHT_KIND[i?.kind ?? ''] ?? i?.kind ?? ''}`,
        body: i?.body ?? null,
      };
    }
    case 'month':
      return { title: pick.month.replace('-', '.'), kind: 'month', body: null };
    case 'tag':
      return { title: pick.tag, kind: FIELD_LABEL[pick.field], body: null };
  }
}

// ---------- help ----------

function Help({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="atlas-help"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label="Keyboard shortcuts"
    >
      <Placard>Shortcuts</Placard>
      <dl>
        {SHORTCUTS.map(([keys, action]) => (
          <div key={action}>
            <dt>
              <KeyHint keys={keys} />
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}

// ---------- groups ----------

type GroupSectionProps = {
  group: Group;
  /** few enough sketches to sit beside its neighbours */
  small: boolean;
  plates: boolean;
  /** numbers the sketches by their place in a thread or insight */
  sequence: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
};

function GroupSection(props: GroupSectionProps) {
  const { group, small, plates, sequence, selected, onSelect } = props;
  return (
    <section className="atlas-group" data-small={small}>
      {group.label && (
        <header className="atlas-group-head">
          <Rail>
            {group.home && `${group.home.label} `}
            {group.label}
          </Rail>
          <span className="sys-label">{group.nodes.length}</span>
          {group.home && (
            <TextLink href={seriesHref(group.home.id)} aria-label={`Series page: ${group.home.id}`}>
              Series page
            </TextLink>
          )}
        </header>
      )}
      <div
        className="atlas-thumbs"
        data-plates={plates}
        style={{ '--n': group.nodes.length } as CSSProperties}
      >
        {group.nodes.map((n, i) => (
          <Tile
            key={n.id}
            node={n}
            width={plates ? 480 : 160}
            selected={selected === n.id}
            title={`${n.seriesLabel ? `${n.seriesLabel} / ` : ''}${n.name}`}
            onClick={() => onSelect(selected === n.id ? null : n.id)}
          >
            {plates && (
              <span className="atlas-tile-line">
                {sequence && `${i + 1}. `}
                {n.name}
              </span>
            )}
          </Tile>
        ))}
      </div>
    </section>
  );
}

// ---------- app ----------

function useHashView(): [ViewState, (next: Partial<ViewState>) => void] {
  const [view, setView] = useState<ViewState>(() => viewFromHash(location.hash));
  useEffect(() => {
    const onHash = () =>
      setView((v) => {
        const next = viewFromHash(location.hash);
        return sameView(v, next) ? v : next;
      });
    // Back/forward through pushState entries fires popstate, not hashchange.
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, []);
  // The history write lives outside the state updater: updaters must stay
  // pure (StrictMode runs them twice, which would push every pick twice).
  const viewRef = useRef(view);
  viewRef.current = view;
  const update = useCallback((patch: Partial<ViewState>) => {
    const v = viewRef.current;
    const next = { ...v, ...patch };
    // A new pick is a place you can go back to; selection and search are not.
    const push = patch.pick !== undefined && !samePick(v.pick, next.pick);
    const url = `${location.pathname}${location.search}${viewToHash(next)}`;
    if (push) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    viewRef.current = next;
    setView(next);
  }, []);
  return [view, update];
}

export function App() {
  const [view, update] = useHashView();
  const [helpOpen, setHelpOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const setRef = useRef<HTMLElement>(null);
  const { copied, copy } = useCopy(view.sel ?? '');
  const runner = useRunner();

  const pickNodes = useMemo(() => nodesFor(data, view.pick), [view.pick]);
  const shown = useMemo(
    () => (view.query ? pickNodes.filter((n) => matchesQuery(n, view.query)) : pickNodes),
    [pickNodes, view.query],
  );
  const sequence = isSequence(view.pick);
  const groups = useMemo(
    () =>
      sequence
        ? [{ key: 'sequence', label: '', nodes: shown }]
        : groupNodes(data, shown, view.group),
    [sequence, shown, view.group],
  );
  const order = useMemo(() => groups.flatMap((g) => g.nodes.map((n) => n.id)), [groups]);
  const selNode = view.sel ? nodesById.get(view.sel) : undefined;
  const { title, kind, body } = describe(view.pick);
  const seriesCount = new Set(shown.flatMap((n) => (n.seriesLabel ? [n.seriesLabel] : []))).size;

  const pick = useCallback(
    (p: LedgerPick) => {
      update({ pick: p, query: '' });
      setRef.current?.scrollTo({ top: 0 });
    },
    [update],
  );
  const select = useCallback((id: string | null) => update({ sel: id }), [update]);

  // Keep the selection in view when it moves by keyboard or from the drawer.
  useEffect(() => {
    if (!view.sel) return;
    const el = setRef.current?.querySelector(`[data-id="${CSS.escape(view.sel)}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [view.sel]);

  /** The sketch one row up or down: the nearest thumb in the row above/below. */
  const vertical = (dir: 1 | -1): string | null => {
    const root = setRef.current;
    if (!root || !view.sel) return null;
    const cur = root.querySelector<HTMLElement>(`[data-id="${CSS.escape(view.sel)}"]`);
    if (!cur) return null;
    const r = cur.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    let best: { id: string; d: number } | null = null;
    for (const el of root.querySelectorAll<HTMLElement>('[data-id]')) {
      const b = el.getBoundingClientRect();
      const dy = dir > 0 ? b.top - r.bottom : r.top - b.bottom;
      if (dy < 0) continue;
      const d = dy * 4 + Math.abs(b.left + b.width / 2 - cx);
      if (!best || d < best.d) best = { id: el.dataset.id!, d };
    }
    return best?.id ?? null;
  };

  const onKey = (e: KeyboardEvent) => {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (typing) {
      if (e.key === 'Escape') {
        if (view.query) update({ query: '' });
        (e.target as HTMLElement).blur();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || helpOpen) return;
    const i = view.sel ? order.indexOf(view.sel) : -1;
    const step = (d: number) => {
      if (order.length === 0) return;
      e.preventDefault();
      select(order[i === -1 ? 0 : Math.min(order.length - 1, Math.max(0, i + d))]!);
    };
    switch (e.key) {
      case 'ArrowRight':
      case 'j':
        step(1);
        break;
      case 'ArrowLeft':
      case 'k':
        step(-1);
        break;
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        if (i === -1) return step(0);
        const id = vertical(e.key === 'ArrowDown' ? 1 : -1);
        if (id) select(id);
        break;
      }
      case '1':
      case '2':
      case '3':
      case '4':
      case '5':
        if (!sequence) update({ group: GROUPINGS[Number(e.key) - 1]!.value });
        break;
      case 'p':
        update({ plates: !view.plates });
        break;
      case 'c':
        if (view.sel) copy(runCommand(view.sel));
        break;
      case '/':
        e.preventDefault();
        searchRef.current?.focus();
        break;
      case 'Escape':
        if (view.sel) select(null);
        else if (view.query) update({ query: '' });
        else if (view.pick.kind !== 'all') pick({ kind: 'all' });
        break;
      case '?':
        setHelpOpen(true);
        break;
    }
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  if (data.nodes.length === 0) {
    return (
      <div className="sys atlas-none">
        <EmptyState title="Nothing is archived yet." action={<Code>npm run archive</Code>}>
          Works shows every archived sketch. This command renders and uploads them.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="sys atlas" data-drawer={!!selNode}>
      <div className="atlas-bar">
        <input
          ref={searchRef}
          type="search"
          placeholder="Search sketches, tags or plate numbers"
          aria-label="Search sketches"
          value={view.query}
          onChange={(e) => update({ query: e.target.value })}
        />
        {runner.error && runner.error.id === null && (
          <span role="alert">Could not stop it. {runner.error.message}</span>
        )}
        {runner.server && (
          <Button
            title={runner.server.sketch ? `Started for ${runner.server.sketch}` : undefined}
            disabled={runner.busy !== null}
            onClick={() => void runner.stop()}
          >
            Stop sketch server
          </Button>
        )}
        <Button aria-label="Keyboard shortcuts (?)" onClick={() => setHelpOpen(true)}>
          ?
        </Button>
      </div>

      <Ledger pick={view.pick} nodes={pickNodes} onPick={pick} />

      <main ref={setRef} className="atlas-set" aria-label={title}>
        <header className="atlas-head">
          <Numeral
            value={shown.length}
            label={[
              view.query
                ? `of ${pickNodes.length} ${plural(pickNodes.length)}`
                : plural(shown.length),
              !sequence && seriesCount > 1 && `${seriesCount} series`,
            ]
              .filter(Boolean)
              .join(', ')}
          />
          <div className="atlas-head-text">
            {kind && <Placard as="div">{kind}</Placard>}
            <h1>{title}</h1>
            {body && <p>{body}</p>}
          </div>
          <div className="atlas-tools">
            {sequence ? (
              <span className="sys-label">
                In {view.pick.kind === 'thread' ? 'lineage' : 'note'} order
              </span>
            ) : (
              <ToggleGroup
                label="Group by"
                options={GROUPINGS}
                value={view.group}
                onChange={(group) => update({ group })}
              />
            )}
            <ToggleGroup
              label="Thumbnail size"
              options={SIZES}
              value={view.plates ? 'plates' : 'sheet'}
              onChange={(size) => update({ plates: size === 'plates' })}
            />
          </div>
        </header>

        {shown.length === 0 ? (
          <EmptyState title={view.query ? `Nothing matches “${view.query}”.` : 'Nothing here.'}>
            <KeyHint keys={['esc']}>
              {view.query ? 'clears the search' : 'shows everything'}
            </KeyHint>
          </EmptyState>
        ) : (
          <div className="atlas-groups">
            {groups.map((g) => (
              <GroupSection
                key={g.key}
                group={g}
                small={groups.length > 1 && g.nodes.length <= (view.plates ? 2 : 5)}
                plates={view.plates}
                sequence={sequence}
                selected={view.sel}
                onSelect={select}
              />
            ))}
          </div>
        )}
      </main>

      {selNode && (
        <Drawer
          node={selNode}
          runner={runner}
          copied={copied}
          onCopy={copy}
          onSelect={select}
          onPick={pick}
          onClose={() => select(null)}
        />
      )}

      <Help open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
