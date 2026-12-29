/**
 * The Light Table — keyboard-first review of everything in output/.
 *
 * One stream, strictly chronological. Two modes: the loupe (one export,
 * full size) and the contact sheet (`g` — the current day as a minimap).
 * `s` stars keepers; `S` filters the stream to them. The URL hash tracks
 * the focused file so a refresh resumes in place.
 *
 * `v` regroups the same stream by series (labels from `/api/sketches`): the
 * Ledger lists one row per series, and each series then stands in for a day,
 * so `[`/`]`, the sheet and the loupe work unchanged inside it. The address keeps the grouping
 * (`/renders?by=series`), so coming back from a series page returns to the ledger.
 *
 * `/renders?pilot=<t>` shows the stored pilot answers instead, labelled client-side at threshold `t`
 * (marked `pilot · ≥ t` in the header); sketches.json is never read.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { seriesId } from '../data/work.ts';
import {
  Button,
  Code,
  EmptyState,
  formatCount,
  KeyHint,
  List,
  Mark,
  Numeral,
  Placard,
  TextLink,
} from '../system/index.ts';
import { useJumpHere, usePlaceKeys, type Shortcut } from '../app/keys.ts';
import { seriesHref } from '../app/router.ts';
import type { AttributionFile, FileAttribution } from './attribution.ts';
import {
  buildLedger,
  buildSketchTimeline,
  buildTimeline,
  parseName,
  pilotAttributions,
  groupingParam,
  pilotParam,
  seriesKeyOf,
  seriesOfRender,
  thumbUrl,
  UNLABELLED,
  withGrouping,
  type Day,
  type Grouping,
  type Item,
  type LedgerRow,
  type LedgerSort,
  type Timeline,
} from './model.ts';
import { StarIcon } from './icons.tsx';
import {
  extendRun,
  shouldStar,
  starred,
  withToggled,
  type Names,
  type Run,
  type StarChange,
} from './selection.ts';
import { Sheet, type CellClick } from './sheet.tsx';

const fileUrl = (name: string) => `/output/${encodeURIComponent(name)}`;
const seriesUrl = (key: string) => seriesHref(seriesId(key));

const PRELOAD_OFFSETS = [1, -1, 2, -2, 3, -3];
const PRELOAD_CACHE_MAX = 16;
/** One shared empty selection, so clearing an empty one changes nothing. */
const NONE: Names = new Set();

type Progress = { done: number; total: number };

/** `null` while loading; `'missing'` when there is no usable sketches.json. */
type Attributions = AttributionFile | null | 'missing';

const onPopState = (changed: () => void) => {
  window.addEventListener('popstate', changed);
  return () => window.removeEventListener('popstate', changed);
};

/**
 * `?pilot=<t>`: the threshold the stored pilot is viewed at, or null for the real labels.
 * Read again on every render, so it follows a router that changes the address without a reload.
 */
const usePilotThreshold = () =>
  useSyncExternalStore(onPopState, () => pilotParam(window.location.search));

const isStringOrNull = (v: unknown) => v === null || typeof v === 'string';

/**
 * A readable entry: an object whose `sketch` is a string or null, and whose `path` and `series`
 * are each a string, null or absent (entries written before series labels have no `series`).
 */
function isUsableEntry(entry: unknown): entry is FileAttribution {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return false;
  const { sketch, path, series } = entry as { sketch?: unknown; path?: unknown; series?: unknown };
  const optional = (v: unknown) => v === undefined || isStringOrNull(v);
  return isStringOrNull(sketch) && optional(path) && optional(series);
}

/**
 * Defensive read of `/api/sketches`. The server only rejects unparseable JSON, so the shape is
 * checked here: no object `files` counts as missing, and unusable entries are dropped (those
 * files then read as unlabelled).
 */
function asAttributions(body: unknown): AttributionFile | 'missing' {
  if (typeof body !== 'object' || body === null) return 'missing';
  const raw = (body as { files?: unknown }).files;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'missing';
  // No prototype, so a filename like `constructor` never resolves to an inherited member.
  const files: AttributionFile['files'] = Object.create(null);
  for (const [name, entry] of Object.entries(raw)) {
    if (isUsableEntry(entry)) files[name] = entry;
  }
  return { ...(body as AttributionFile), files };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const stampDate = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
};

const SORT_LABEL: Record<LedgerSort, string> = { recent: 'most recent', count: 'count' };

const PILOT_COMMAND = 'npm run tag:output -- --pilot 300';

/** Rows for the app's `?` sheet. The keys of a row are alternatives. */
const SHORTCUTS: Shortcut[] = [
  [['→', 'j'], 'next export'],
  [['←', 'k'], 'previous export'],
  [[']', '⇧→'], 'next day · ⇧→ in the loupe'],
  [['[', '⇧←'], 'previous day · ⇧← in the loupe'],
  [['↓', '↑'], 'next / previous day · rows in the sheet'],
  [['Home', 'End'], 'first / last of the day'],
  [['g'], 'toggle contact sheet'],
  [['drag'], 'select in the sheet · with ⇧ or ⌘, add'],
  [['click'], 'clear selection, as does a new day · with ⇧ or ⌘, add or remove one'],
  [['⇧ arrows'], 'extend the selection'],
  [['↵'], 'open current in loupe'],
  [['esc'], 'clear selection · then back and forth between sheet and loupe'],
  [['space'], 'play / pause video'],
  [['s'], 'star as keeper · or star / un-star the selection'],
  [['S'], 'keepers only'],
  [['v'], 'group by day / by series'],
  [['e'], 'open the series page of the current export'],
  [['u'], 'back to the ledger, from a series'],
  [['n'], 'sort ledger: recent / count'],
  [['c'], 'copy file path'],
  [['o'], 'reveal in Finder'],
];

/** The filename, with a sketch prefix set apart from the stamp. */
function FileName({ item }: { item: Item }) {
  const rest = item.prefix ? item.name.slice(item.prefix.length).replace(/^[-\s]+/, '') : item.name;
  return (
    <span className="lt-name" title={item.name}>
      {item.prefix && `${item.prefix} · `}
      {rest}
    </span>
  );
}

function Loupe({
  item,
  broken,
  onBroken,
  videoRef,
  onStep,
}: {
  item: Item;
  broken: boolean;
  onBroken: (name: string) => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onStep: (delta: number) => void;
}) {
  return (
    <div className="lt-loupe">
      {broken ? (
        <EmptyState title={item.name}>This file could not be loaded.</EmptyState>
      ) : item.kind === 'video' ? (
        <video
          key={item.name}
          ref={videoRef}
          src={fileUrl(item.name)}
          muted
          autoPlay
          loop
          playsInline
          onError={() => onBroken(item.name)}
        />
      ) : (
        /* No key: reusing one <img> keeps the previous export painted while
           the next decodes, so fast stepping never flashes blank. */
        <img
          src={fileUrl(item.name)}
          alt={item.name}
          onError={(e) => {
            // A stale error from an already-replaced src must not mark the
            // export we've since moved on to.
            if (e.currentTarget.src.endsWith(encodeURIComponent(item.name))) onBroken(item.name);
          }}
        />
      )}
      <button
        type="button"
        className="lt-step lt-step-prev"
        aria-label="Previous export"
        tabIndex={-1}
        onClick={() => onStep(-1)}
      />
      <button
        type="button"
        className="lt-step lt-step-next"
        aria-label="Next export"
        tabIndex={-1}
        onClick={() => onStep(1)}
      />
    </div>
  );
}

/** A row opens its group in the contact sheet; the label on it opens the series page. */
function LedgerEntry({
  row,
  selected,
  onOpen,
}: {
  row: LedgerRow;
  selected: boolean;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!selected) return;
    ref.current?.scrollIntoView({ block: 'nearest' });
    // Only the current row's link is a tab stop. When the row moves while a link has focus, focus
    // goes along, so Enter never follows the link of a row left behind.
    const focused = document.activeElement;
    if (focused instanceof HTMLAnchorElement && focused.closest('.lt-ledger')) {
      const link = ref.current?.querySelector('a');
      if (link) link.focus({ preventScroll: true });
      else focused.blur();
    }
  }, [selected]);
  const sub = [row.path, row.deleted ? 'deleted' : null].filter(Boolean).join(' · ');
  return (
    <li ref={ref} className="lt-entry" aria-current={selected || undefined}>
      <Mark on={selected} />
      <button
        type="button"
        className="lt-entry-open"
        aria-label={`Open ${row.label} in the contact sheet`}
        tabIndex={-1}
        onClick={onOpen}
      >
        <img
          src={`${thumbUrl(row.image.name)}${attempt > 0 ? `?retry=${attempt}` : ''}`}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => {
            // The cache may still be building; try again shortly, twice.
            if (attempt < 2) setTimeout(() => setAttempt(attempt + 1), 5000);
          }}
        />
      </button>
      <span className="lt-entry-text">
        <span className="lt-entry-name">
          {row.key === UNLABELLED ? (
            row.label
          ) : (
            <TextLink href={seriesUrl(row.key)} tabIndex={selected ? 0 : -1}>
              {row.label}
            </TextLink>
          )}
        </span>
        {sub && <span>{sub}</span>}
      </span>
      <span className="sys-row-meta lt-entry-count">{formatCount(row.count)}</span>
      <span className="sys-row-meta lt-entry-dates">
        {row.first !== null && row.last !== null
          ? `${stampDate(row.first)} → ${stampDate(row.last)}`
          : ''}
      </span>
    </li>
  );
}

/** One row per series group; the selected row is the focused file's group. */
function Ledger({
  rows,
  sort,
  selectedKey,
  onOpen,
}: {
  rows: LedgerRow[];
  sort: LedgerSort;
  selectedKey: string | null;
  onOpen: (key: string) => void;
}) {
  return (
    <div className="lt-ledger">
      <Numeral value={rows.filter((r) => r.key !== UNLABELLED).length} label="Series" />
      <List label={`Series · sorted by ${SORT_LABEL[sort]}`}>
        {rows.map((row) => (
          <LedgerEntry
            key={row.key}
            row={row}
            selected={row.key === selectedKey}
            onOpen={() => onOpen(row.key)}
          />
        ))}
      </List>
    </div>
  );
}

/** A message in place of the work. */
function Note({ children }: { children: ReactNode }) {
  return <div className="sys lt-note">{children}</div>;
}

export function LightTable() {
  const pilotThreshold = usePilotThreshold();
  usePlaceKeys(SHORTCUTS);
  const [names, setNames] = useState<string[] | null>(null);
  const [root, setRoot] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedStars, setSavedStars] = useState<Names>(NONE);
  const [starsUnread, setStarsUnread] = useState(false);
  const [waitingStars, setWaitingStars] = useState<readonly StarChange[]>([]);
  const keepers = useMemo(() => starred(savedStars, waitingStars), [savedStars, waitingStars]);
  const [keepersOnly, setKeepersOnly] = useState(false);
  const [cursorName, setCursorName] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [picked, setPicked] = useState<Names>(NONE);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Grouping>(() => groupingParam(window.location.search));
  const [ledgerOpen, setLedgerOpen] = useState(mode === 'sketch');
  const [sort, setSort] = useState<LedgerSort>('recent');
  const [attributions, setAttributions] = useState<Attributions>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLElement | null>(null);
  const run = useRef<Run | null>(null);
  const starQueue = useRef<Promise<void>>(Promise.resolve());
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const preloads = useRef(new Map<string, HTMLImageElement>());

  // ---------- data ----------

  useEffect(() => {
    let cancelled = false;
    // Back to loading, so one source's labels never show under the other's name.
    setNames(null);
    setLoadError(null);
    Promise.all([
      fetch('/api/index').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`)))),
      fetch('/api/keepers').then(async (r) => ({
        kept: r.ok ? ((await r.json()) as string[]) : [],
        unread: !r.ok || r.headers.has('X-Keepers-Unreadable'),
      })),
      // 404 (no file yet) and 503 (malformed) both read as missing; never fatal.
      fetch(pilotThreshold === null ? '/api/sketches' : '/api/sketches?source=pilot')
        .then((r) => (r.ok ? r.json() : 'missing'))
        .then(asAttributions)
        .then((a) =>
          a === 'missing' || pilotThreshold === null ? a : pilotAttributions(a, pilotThreshold),
        )
        .catch(() => 'missing' as const),
    ])
      .then(
        ([index, stars, sketches]: [
          { root: string; files: string[] },
          { kept: string[]; unread: boolean },
          AttributionFile | 'missing',
        ]) => {
          if (cancelled) return;
          setRoot(index.root);
          setNames(index.files);
          setSavedStars(new Set(stars.kept));
          setStarsUnread(stars.unread);
          setAttributions(sketches);
        },
      )
      .catch((err) => !cancelled && setLoadError(String(err)));
    return () => {
      cancelled = true;
    };
  }, [pilotThreshold]);

  const full = useMemo(() => (names ? buildTimeline(names) : null), [names]);
  const keptNames = useMemo(
    () => (full ? full.items.filter((i) => keepers.has(i.name)).map((i) => i.name) : null),
    [full, keepers],
  );
  const kept = useMemo(() => (keptNames ? buildTimeline(keptNames) : null), [keptNames]);

  // By-series mode: the same names regrouped, one `Day` per series.
  const files = attributions && attributions !== 'missing' ? attributions.files : null;
  const sketchView = mode === 'sketch' && files !== null;
  const sketchMissing = mode === 'sketch' && files === null;
  const sketchOf = useMemo(
    () =>
      files
        ? (name: string) => {
            const entry = files[name];
            return entry ? seriesKeyOf(entry) : null;
          }
        : null,
    [files],
  );
  const sketchNames = keepersOnly ? keptNames : names;
  // Only regroup while in sketch mode: day mode shouldn't pay for it on every star.
  const sketchTimeline = useMemo(
    () =>
      mode === 'sketch' && sketchOf && sketchNames
        ? buildSketchTimeline(sketchNames, sketchOf, sort)
        : null,
    [mode, sketchOf, sketchNames, sort],
  );

  const dayTimeline: Timeline | null = keepersOnly ? kept : full;
  const active: Timeline | null = sketchView ? sketchTimeline : dayTimeline;
  const ledgerRows = useMemo(
    () =>
      sketchView && sketchTimeline && files ? buildLedger(sketchTimeline, keepers, files) : [],
    [sketchView, sketchTimeline, keepers, files],
  );
  const showLedger = sketchView && ledgerOpen;

  const byName = useMemo(
    () => new Map((active?.items ?? []).map((i) => [i.name, i.index])),
    [active],
  );

  /** The first export of the first series, or undefined when nothing is labelled. */
  const firstLabelled = (from: string[]): Item | undefined => {
    if (!sketchOf) return undefined;
    // Unlabelled always sorts last, so the first group is a series if any is.
    const first = buildSketchTimeline(from, sketchOf, sort).days[0];
    return first && first.key !== UNLABELLED ? first.items[0] : undefined;
  };

  // Initial position: the URL hash if it names a real file, else the first series when the
  // address opens on the ledger, else the first export of the most recent dated day.
  useEffect(() => {
    if (!full || cursorName !== null || full.items.length === 0) return;
    const fromHash = decodeURIComponent(window.location.hash.slice(1));
    if (fromHash && full.items.some((i) => i.name === fromHash)) {
      setCursorName(fromHash);
      return;
    }
    const labelled = mode === 'sketch' && names ? firstLabelled(names) : undefined;
    if (labelled) {
      setCursorName(labelled.name);
      return;
    }
    const latestDated = [...full.days].reverse().find((d) => d.key !== 'undated') ?? full.days[0];
    setCursorName(latestDated!.items[0]!.name);
  }, [full, cursorName]);

  const activeIndex = cursorName != null ? byName.get(cursorName) : undefined;
  const current = activeIndex !== undefined ? active!.items[activeIndex] : undefined;
  const day: Day | undefined =
    current && active ? active.days[active.dayOf[current.index]!] : undefined;

  // Selected renders are always ones on the sheet: `s` never reaches a render out of sight.
  const selected: Names = useMemo(() => {
    if (!sheetOpen || picked.size === 0 || !day) return NONE;
    const here = day.items.filter((i) => picked.has(i.name));
    return here.length === picked.size ? picked : new Set(here.map((i) => i.name));
  }, [sheetOpen, picked, day]);

  // ---------- effects ----------

  // Another day, series, grouping or filter is another sheet.
  useEffect(() => setPicked(NONE), [mode, keepersOnly, day?.key]);

  useEffect(() => {
    if (cursorName) history.replaceState(null, '', `#${encodeURIComponent(cursorName)}`);
  }, [cursorName]);

  useEffect(() => {
    const onHash = () => {
      const name = decodeURIComponent(window.location.hash.slice(1));
      if (name && full?.items.some((i) => i.name === name)) setCursorName(name);
    };
    window.addEventListener('hashchange', onHash);
    // Going back to another grouping changes the query too, which fires no hashchange.
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, [full]);

  // Back and forward between two groupings of this page.
  useEffect(
    () =>
      onPopState(() => {
        const next = groupingParam(window.location.search);
        setMode(next);
        setLedgerOpen(next === 'sketch');
      }),
    [],
  );

  // Pre-decode the neighbors so stepping is an instant swap, never a blank.
  useEffect(() => {
    if (!active || !current) return;
    for (const offset of PRELOAD_OFFSETS) {
      const item = active.items[current.index + offset];
      if (!item || item.kind !== 'image' || preloads.current.has(item.name)) continue;
      const img = new Image();
      img.src = fileUrl(item.name);
      img.decode().catch(() => {});
      preloads.current.set(item.name, img);
    }
    while (preloads.current.size > PRELOAD_CACHE_MAX) {
      const oldest = preloads.current.keys().next().value!;
      preloads.current.delete(oldest);
    }
  }, [active, current]);

  // Thumbnail-cache progress, polled while the prewarm runs.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const poll = async () => {
      try {
        const p: Progress = await (await fetch('/api/progress')).json();
        if (cancelled) return;
        setProgress(p);
        if (p.total > 0 && p.done >= p.total && timer) clearInterval(timer);
      } catch {
        /* server restarting; keep polling */
      }
    };
    void poll();
    timer = setInterval(poll, 2500);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

  // ---------- actions ----------

  const showFlash = (message: string, ms = 1500) => {
    setFlash(message);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), ms);
  };

  const step = (delta: number) => {
    if (!active || activeIndex === undefined) return;
    const next = Math.min(Math.max(activeIndex + delta, 0), active.items.length - 1);
    setCursorName(active.items[next]!.name);
  };

  const stepDay = (dir: 1 | -1) => {
    if (!active || !current) return;
    const d = active.dayOf[current.index]!;
    const target = active.days[Math.min(Math.max(d + dir, 0), active.days.length - 1)];
    setCursorName(target!.items[0]!.name);
  };

  const stepHomeEnd = (end: boolean) => {
    if (!day) return;
    setCursorName(day.items[end ? day.items.length - 1 : 0]!.name);
  };

  const sheetColumns = () => {
    const grid = gridRef.current;
    if (!grid) return 1;
    return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  };

  const toggleSheet = (open: boolean) => {
    if (!open) setPicked(NONE);
    setSheetOpen(open);
  };

  /** Moves the current render and takes everything it passes into the selection. */
  const extendBy = (delta: number) => {
    if (!day || !current) return;
    const order = day.items.map((i) => i.name);
    const at = order.indexOf(current.name);
    const to = order[Math.min(Math.max(at + delta, 0), order.length - 1)]!;
    run.current = extendRun(order, run.current, selected, current.name, to);
    setPicked(run.current.result);
    setCursorName(to);
  };

  const onCellClick = ({ name, toggle }: CellClick) => {
    setCursorName(name);
    setPicked(toggle ? withToggled(selected, name) : NONE);
  };

  const toggleMode = () => {
    const { pathname, search, hash } = window.location;
    const next = withGrouping(search, mode === 'day' ? 'sketch' : 'day');
    history.replaceState(null, '', `${pathname}${next}${hash}`);
    if (mode === 'day') {
      setMode('sketch');
      setLedgerOpen(true);
      toggleSheet(false);
      // R9: most exports are unlabelled, so entering from one would open the ledger on its last
      // row. Start on the first series instead, whenever there is one.
      if (current && sketchOf && sketchNames && sketchOf(current.name) === null) {
        const first = firstLabelled(sketchNames);
        if (first) setCursorName(first.name);
      }
    } else {
      setMode('day');
      setLedgerOpen(false);
    }
  };

  /** Open one series group in the contact sheet, cursor on its first export. */
  const openGroup = (key: string) => {
    const group = active?.days.find((d) => d.key === key);
    const first = group?.items[0];
    if (!first) return;
    setCursorName(first.name);
    setSheetOpen(true);
    setLedgerOpen(false);
  };

  /** Star or un-star renders in one action, shown at once and taken back whole if it fails. */
  const setStars = (names: readonly string[], nowKept: boolean) => {
    const change: StarChange = { names, kept: nowKept };
    setWaitingStars((waiting) => [...waiting, change]);

    // Un-starring the focused export while in keepers-only mode removes it
    // from the stream — move to the nearest keeper so the loupe never blanks.
    let movedTo: string | null | undefined;
    if (!nowKept && keepersOnly && cursorName !== null && names.includes(cursorName) && full) {
      const next = starred(keepers, [change]);
      const keptItems = full.items.filter((i) => next.has(i.name));
      const fullIndex = full.items.findIndex((i) => i.name === cursorName);
      const after = keptItems.find((i) => i.index > fullIndex);
      const before = [...keptItems].reverse().find((i) => i.index < fullIndex);
      movedTo = (after ?? before)?.name ?? null;
      setCursorName(movedTo);
    }

    // One request at a time, so they reach the server in the order they were made.
    starQueue.current = starQueue.current.then(async () => {
      try {
        const res = await fetch('/api/keepers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ names, kept: nowKept }),
        });
        if (!res.ok) throw new Error(`${res.status}`);
        setSavedStars((saved) => starred(saved, [change]));
      } catch {
        showFlash(names.length === 1 ? 'star not saved' : `${names.length} stars not saved`, 4000);
        if (movedTo !== undefined) setCursorName((now) => (now === movedTo ? cursorName : now));
      }
      setWaitingStars((waiting) => waiting.filter((c) => c !== change));
    });
  };

  const toggleKeeper = (name: string) => setStars([name], !keepers.has(name));
  const toggleSelected = () => setStars([...selected], shouldStar(selected, keepers));

  const toggleKeepersOnly = () => {
    if (!keepersOnly) {
      if (current && !keepers.has(current.name) && keepers.size > 0 && full) {
        // Snap to the nearest keeper, searching outward from here. By name, not
        // `current.index`: in sketch mode that indexes the regrouped stream.
        const idx = full.items.findIndex((i) => i.name === current.name);
        for (let d = 1; d < full.items.length; d++) {
          const fwd = full.items[idx + d];
          const back = full.items[idx - d];
          if (fwd && keepers.has(fwd.name)) return (setKeepersOnly(true), setCursorName(fwd.name));
          if (back && keepers.has(back.name))
            return (setKeepersOnly(true), setCursorName(back.name));
        }
      }
      setKeepersOnly(true);
    } else {
      setKeepersOnly(false);
    }
  };

  const copyPath = () => {
    if (!current) return;
    navigator.clipboard
      .writeText(`${root}/${current.name}`)
      .then(() => showFlash('path copied'))
      .catch(() => showFlash('copy failed'));
  };

  const reveal = () => {
    if (!current) return;
    fetch('/api/reveal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: current.name }),
    }).then((r) => {
      if (!r.ok) showFlash('reveal failed');
    });
  };

  // ---------- keyboard ----------

  /** The sheet as it was before the last key, when that key was `g`. */
  const beforeG = useRef<{ open: boolean; picked: Names } | null>(null);
  useJumpHere(() => {
    if (!beforeG.current) return;
    setSheetOpen(beforeG.current.open);
    setPicked(beforeG.current.picked);
  });

  const onKey = (e: KeyboardEvent) => {
    beforeG.current = null;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    // Enter on a focused link follows it.
    if (e.key === 'Enter' && e.target instanceof HTMLAnchorElement) return;
    // Enter and Space press a focused button. Only one the Tab key reaches: a click also leaves
    // focus on a sheet cell or a step area, where both keys keep their shortcut.
    if (
      (e.key === 'Enter' || e.key === ' ') &&
      e.target instanceof HTMLButtonElement &&
      e.target.tabIndex >= 0
    )
      return;
    const handled = () => e.preventDefault();
    if (e.key === 'v') {
      handled();
      toggleMode();
      return;
    }
    if (sketchMissing) {
      if (e.key === 'S') {
        // The keepers-empty note (shown over this one) promises `S` returns to everything.
        handled();
        toggleKeepersOnly();
      }
      return;
    }
    if (showLedger) {
      // The ledger's selection is the focused file's group, so moving a row
      // is moving to the first export of the neighbouring series.
      switch (e.key) {
        case 'ArrowDown':
        case 'j':
          handled();
          stepDay(1);
          break;
        case 'ArrowUp':
        case 'k':
          handled();
          stepDay(-1);
          break;
        case 'Home':
        case 'End': {
          handled();
          const target = e.key === 'Home' ? active?.days[0] : active?.days.at(-1);
          if (target?.items[0]) setCursorName(target.items[0].name);
          break;
        }
        case 'Enter':
          handled();
          if (day) openGroup(day.key);
          break;
        case 'n':
          handled();
          setSort(sort === 'recent' ? 'count' : 'recent');
          break;
        case 'S':
          handled();
          toggleKeepersOnly();
          break;
      }
      return;
    }
    if (sheetOpen && e.shiftKey && e.key.startsWith('Arrow')) {
      handled();
      const by = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? 1 : sheetColumns();
      extendBy(e.key === 'ArrowRight' || e.key === 'ArrowDown' ? by : -by);
      return;
    }
    switch (e.key) {
      case 'ArrowRight':
        handled();
        e.shiftKey ? stepDay(1) : step(1);
        break;
      case 'ArrowLeft':
        handled();
        e.shiftKey ? stepDay(-1) : step(-1);
        break;
      case 'j':
        handled();
        step(1);
        break;
      case 'k':
        handled();
        step(-1);
        break;
      case ']':
        handled();
        stepDay(1);
        break;
      case '[':
        handled();
        stepDay(-1);
        break;
      case 'ArrowDown':
        handled();
        sheetOpen ? step(sheetColumns()) : stepDay(1);
        break;
      case 'ArrowUp':
        handled();
        sheetOpen ? step(-sheetColumns()) : stepDay(-1);
        break;
      case 'Home':
        handled();
        stepHomeEnd(false);
        break;
      case 'End':
        handled();
        stepHomeEnd(true);
        break;
      case 'g':
        handled();
        beforeG.current = { open: sheetOpen, picked: selected };
        toggleSheet(!sheetOpen);
        break;
      case 'Enter':
        if (sheetOpen) {
          handled();
          toggleSheet(false);
        }
        break;
      case 'Escape':
        handled();
        // Held down, it must not run on from clearing the selection, or flicker between the views.
        if (e.repeat || !current) break;
        if (selected.size > 0) setPicked(NONE);
        else toggleSheet(!sheetOpen);
        break;
      case 'e':
        handled();
        // The bar's one link is the current render's series, there only when it has one.
        barRef.current?.querySelector('a')?.click();
        break;
      case 'u':
        if (sketchView) {
          // From the sheet or the loupe, up to the ledger on this group.
          handled();
          toggleSheet(false);
          setLedgerOpen(true);
        }
        break;
      case ' ':
        handled();
        if (videoRef.current) {
          videoRef.current.paused ? void videoRef.current.play() : videoRef.current.pause();
        }
        break;
      case 's':
        handled();
        if (selected.size > 0) {
          // A held key must not flip the whole selection over and over.
          if (!e.repeat) toggleSelected();
        } else if (current) toggleKeeper(current.name);
        break;
      case 'S':
        handled();
        toggleKeepersOnly();
        break;
      case 'c':
        handled();
        copyPath();
        break;
      case 'o':
        handled();
        reveal();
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

  // ---------- render ----------

  if (loadError) {
    return (
      <Note>
        <EmptyState title="Couldn’t read output/">
          Is the companion still running? ({loadError})
        </EmptyState>
      </Note>
    );
  }
  if (!full) return <Note>Reading output/ …</Note>;
  if (full.items.length === 0) {
    return (
      <Note>
        <EmptyState title="Nothing in output/ yet">
          Exports land here when you save from a sketch.
        </EmptyState>
      </Note>
    );
  }

  const keepersEmpty = keepersOnly && (!kept || kept.items.length === 0);
  const idxInDay = current && day ? day.items.findIndex((i) => i.name === current.name) : 0;
  const thumbsBuilding = progress && progress.total > 0 && progress.done < progress.total;
  // Ledger and the missing-labels note replace the per-file chrome.
  const listView = showLedger || sketchMissing;
  const starsNext = shouldStar(selected, keepers);
  const seriesLink = sketchView && day && day.key !== UNLABELLED;
  // By series the bar already opens with it.
  const currentSeries =
    mode === 'day' && current && !keepersEmpty ? seriesOfRender(files, current.name) : null;
  const unlabelledCount = ledgerRows.find((r) => r.key === UNLABELLED)?.count ?? 0;

  return (
    <div className="sys lt">
      <header className="lt-bar" ref={barRef}>
        <div className="lt-group" aria-label={sketchView ? 'Series' : 'Day'}>
          {listView ? (
            <span className="sys-label">by series</span>
          ) : day && !keepersEmpty ? (
            <>
              {seriesLink ? (
                <TextLink className="lt-name" href={seriesUrl(day.key)}>
                  {day.label}
                </TextLink>
              ) : (
                <span className="sys-label">{day.label}</span>
              )}
              <span className="sys-label">
                {idxInDay + 1}/{day.items.length}
              </span>
            </>
          ) : (
            <span className="sys-label">keepers</span>
          )}
        </div>
        <div className="lt-file">
          {showLedger && !keepersEmpty && (
            <span className="sys-label">sort: {SORT_LABEL[sort]}</span>
          )}
          {selected.size > 0 && !keepersEmpty && !listView ? (
            <>
              <Button className="lt-star" title="s" onClick={toggleSelected}>
                <StarIcon filled={!starsNext} />
                {starsNext ? 'Star' : 'Un-star'} {formatCount(selected.size)}
              </Button>
              {/* A message takes the summary's place: the bar has no room for both. */}
              {!flash && (
                <span className="sys-label lt-name">
                  {formatCount(selected.size)} selected ·{' '}
                  {formatCount([...selected].filter((n) => keepers.has(n)).length)} starred
                </span>
              )}
            </>
          ) : current && !keepersEmpty && !listView ? (
            <>
              <Button
                className="lt-star"
                aria-pressed={keepers.has(current.name)}
                aria-label={keepers.has(current.name) ? 'Un-star (s)' : 'Star as keeper (s)'}
                onClick={() => toggleKeeper(current.name)}
              >
                <StarIcon filled={keepers.has(current.name)} />
              </Button>
              <FileName item={current} />
            </>
          ) : null}
          {/* The batch button takes its place in the bar; hidden, it still answers `e`. */}
          {currentSeries && (
            <TextLink
              className="lt-name"
              href={seriesUrl(currentSeries.key)}
              hidden={selected.size > 0}
            >
              {currentSeries.label}
            </TextLink>
          )}
          <span className="sys-label lt-flash" role="status">
            {flash}
          </span>
        </div>
        <div className="lt-meta sys-label">
          {thumbsBuilding && (
            <span>
              building thumbnails · {progress.done}/{progress.total}
            </span>
          )}
          {showLedger && !keepersEmpty && <span>{formatCount(unlabelledCount)} unlabelled</span>}
          {active && day && !keepersEmpty && !listView && (
            <span>
              {sketchView ? 'series' : 'day'} {day.number}/{active.days.length}
            </span>
          )}
          {starsUnread ? (
            <span title="output/.review/keepers.json could not be read">stars not read</span>
          ) : (
            keepersOnly && <span>keepers · {kept?.items.length ?? 0}</span>
          )}
          {pilotThreshold !== null && (
            <span title="Pilot answers, not the real labels">pilot · ≥ {pilotThreshold}</span>
          )}
        </div>
      </header>

      <div
        className="lt-scrubber"
        aria-hidden="true"
        onClick={(e) => {
          if (!day || listView) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = (e.clientX - rect.left) / rect.width;
          const target = Math.min(
            day.items.length - 1,
            Math.max(0, Math.floor(frac * day.items.length)),
          );
          setCursorName(day.items[target]!.name);
        }}
      >
        {day && day.items.length > 0 && !listView && (
          <span
            className="lt-scrubber-mark"
            style={{ left: `${((idxInDay + 0.5) / day.items.length) * 100}%` }}
          />
        )}
      </div>

      <main className="lt-stage">
        {keepersEmpty && starsUnread ? (
          <Note>
            <EmptyState title="Couldn’t read the stars">
              Check <Code>output/.review/keepers.json</Code>, then reload. <KeyHint keys={['S']} />{' '}
              returns to everything.
            </EmptyState>
          </Note>
        ) : keepersEmpty ? (
          <Note>
            <EmptyState title="No keepers yet">
              Press <KeyHint keys={['s']} /> on anything worth keeping. <KeyHint keys={['S']} />{' '}
              returns to everything.
            </EmptyState>
          </Note>
        ) : sketchMissing ? (
          <Note>
            <EmptyState title={pilotThreshold === null ? 'No sketch labels yet' : 'No pilot yet'}>
              Run <Code>{pilotThreshold === null ? 'npm run tag:output' : PILOT_COMMAND}</Code>
              . <KeyHint keys={['v']} /> returns to days.
            </EmptyState>
          </Note>
        ) : showLedger ? (
          <Ledger rows={ledgerRows} sort={sort} selectedKey={day?.key ?? null} onOpen={openGroup} />
        ) : sheetOpen && day && current ? (
          <Sheet
            day={day}
            currentName={current.name}
            keepers={keepers}
            selected={selected}
            gridRef={gridRef}
            onClick={onCellClick}
            onSelect={setPicked}
            onClear={() => setPicked(NONE)}
            onDragEnd={setCursorName}
            onOpen={(name) => {
              setCursorName(name);
              toggleSheet(false);
            }}
          />
        ) : current ? (
          <Loupe
            item={current}
            broken={broken.has(current.name)}
            onBroken={(name) => setBroken(new Set(broken).add(name))}
            videoRef={videoRef}
            onStep={step}
          />
        ) : null}
      </main>
    </div>
  );
}

/* ---------- /renders/pilot: hand-label files so the attribution pilot has known answers ---------- */

type PilotCandidate = { id: string; path: string; ref: string | null };
type PilotFile = { name: string; candidates: PilotCandidate[] };
type PilotState = { files: PilotFile[]; truth: Record<string, string | null> };

/** An image with a placeholder when it will not load. */
function PilotImage({ src, alt, size }: { src: string; alt: string; size: number }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="lt-missing" style={{ width: size, height: size }}>
      no image
    </span>
  ) : (
    <img src={src} alt={alt} width={size} onError={() => setFailed(true)} />
  );
}

export function PilotSheet() {
  const [state, setState] = useState<PilotState | 'missing' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const [pilot, truth] = await Promise.all([fetch('/api/pilot'), fetch('/api/pilot-truth')]);
      if (pilot.status === 404) return live && setState('missing');
      if (!pilot.ok || !truth.ok) throw new Error('could not read the pilot files');
      const body = (await pilot.json()) as { files?: PilotFile[] };
      if (live) setState({ files: body.files ?? [], truth: await truth.json() });
    })().catch((err) => live && setError(String(err instanceof Error ? err.message : err)));
    return () => {
      live = false;
    };
  }, []);

  const choose = async (name: string, sketch: string | null) => {
    try {
      const res = await fetch('/api/pilot-truth', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, sketch }),
      });
      if (!res.ok) throw new Error('rejected');
    } catch {
      setError(`could not save the label for ${name}`);
      return;
    }
    setError(null);
    setState((cur) =>
      cur && cur !== 'missing' ? { ...cur, truth: { ...cur.truth, [name]: sketch } } : cur,
    );
  };

  if (state === null) {
    return (
      <Note>{error ? <EmptyState title="No pilot to show">{error}</EmptyState> : 'Loading…'}</Note>
    );
  }
  if (state === 'missing') {
    return (
      <Note>
        <EmptyState title="No pilot yet">
          Run <Code>{PILOT_COMMAND}</Code>.
        </EmptyState>
      </Note>
    );
  }

  const { files, truth } = state;
  const done = files.filter((f) => f.name in truth).length;
  return (
    <div className="sys lt-pilot">
      <header className="lt-pilot-bar">
        <Placard as="h1">Pilot</Placard>
        <span>Which sketch made this?</span>
        <span className="sys-label">
          {done}/{files.length} labelled
        </span>
        {error ? <span role="alert">{error}</span> : null}
      </header>
      {files.map((file) => {
        const picked = file.name in truth ? truth[file.name] : undefined;
        const item = parseName(file.name);
        return (
          <section key={file.name} className="lt-pilot-file">
            <div className="lt-pilot-output">
              <PilotImage
                src={item.kind === 'video' ? thumbUrl(file.name) : fileUrl(file.name)}
                alt={file.name}
                size={320}
              />
              <span className="lt-name">{file.name}</span>
            </div>
            <div className="lt-pilot-choices">
              {file.candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="lt-choice sys-invert"
                  aria-pressed={picked === c.id}
                  onClick={() => choose(file.name, c.id)}
                >
                  {c.ref ? (
                    <PilotImage src={c.ref} alt={c.id} size={160} />
                  ) : (
                    <span className="lt-missing" style={{ width: 160, height: 160 }}>
                      no reference
                    </span>
                  )}
                  <span className="lt-choice-label">
                    <Mark on={picked === c.id} />
                    <span>{c.path}</span>
                  </span>
                </button>
              ))}
              <button
                type="button"
                className="lt-choice sys-invert"
                aria-pressed={picked === null}
                onClick={() => choose(file.name, null)}
              >
                <span className="lt-choice-label">
                  <Mark on={picked === null} />
                  <span>none of these / can’t tell</span>
                </span>
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
