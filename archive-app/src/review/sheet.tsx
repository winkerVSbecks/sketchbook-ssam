/**
 * The contact sheet: one day, or one series, as a grid of thumbnails. A drag draws a rectangle that
 * selects every render it touches; the Light Table holds the selection and stars it.
 */
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { Mark } from '../system/index.ts';
import { PlayIcon, StarIcon, TickIcon } from './icons.tsx';
import { thumbUrl, type Day, type Item } from './model.ts';
import {
  boxBetween,
  edgeScroll,
  touchedCells,
  withNames,
  type Box,
  type Names,
  type Point,
} from './selection.ts';

/** How far the pointer moves before a press is a drag and no longer a click. */
const DRAG_PX = 4;
/** Within this many px of the top or bottom the sheet scrolls, by up to `SCROLL_PX` a frame. */
const EDGE_PX = 48;
const SCROLL_PX = 20;

/** `toggle` when a modifier asks to add or remove just this render. */
export type CellClick = { name: string; toggle: boolean };

const hasModifier = (e: MouseEvent) => e.metaKey || e.ctrlKey || e.shiftKey;

/** A callback that never changes identity, so a memoised cell skips renders that are not its own. */
function useStable<A extends unknown[]>(callback: (...args: A) => void): (...args: A) => void {
  const latest = useRef(callback);
  latest.current = callback;
  return useCallback((...args: A) => latest.current(...args), []);
}

type SheetCellProps = {
  item: Item;
  current: boolean;
  selected: boolean;
  kept: boolean;
  onClick: (click: CellClick) => void;
  onOpen: (name: string) => void;
};

const SheetCell = memo(function SheetCell(props: SheetCellProps) {
  const { item, current, selected, kept, onClick, onOpen } = props;
  const ref = useRef<HTMLButtonElement>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <button
      ref={ref}
      type="button"
      role="option"
      className="lt-cell"
      aria-label={item.name}
      aria-current={current || undefined}
      aria-selected={selected}
      tabIndex={-1}
      onClick={(e) => onClick({ name: item.name, toggle: hasModifier(e) })}
      onDoubleClick={(e) => {
        if (!hasModifier(e)) onOpen(item.name);
      }}
    >
      <img
        src={`${thumbUrl(item.name)}${attempt > 0 ? `?retry=${attempt}` : ''}`}
        alt=""
        loading="lazy"
        decoding="async"
        // The browser's own image drag would take the pointer from the rectangle.
        draggable={false}
        onError={() => {
          // The cache may still be building; try again shortly, twice.
          if (attempt < 2) setTimeout(() => setAttempt(attempt + 1), 5000);
        }}
      />
      {current && (
        <span className="lt-sign lt-sign-current">
          <Mark on />
        </span>
      )}
      {kept && (
        <span className="lt-sign lt-sign-kept">
          <StarIcon filled />
        </span>
      )}
      {selected && (
        <span className="lt-sign lt-sign-selected">
          <TickIcon />
        </span>
      )}
      {item.kind === 'video' && (
        <span className="lt-sign lt-sign-video">
          <PlayIcon />
        </span>
      )}
    </button>
  );
});

/** A press on the sheet, and once it has moved far enough, the rectangle it draws. */
type Drag = {
  /** where it began, in the sheet's scrolled content */
  start: Point;
  /** where the pointer is now, in the window */
  pointer: Point;
  /** the selection before it, and what it adds to */
  before: Names;
  base: Names;
  /** measured once, when the press becomes a drag */
  cells: Box[] | null;
  names: string[];
  touched: number[];
  frame: number;
};

type SheetProps = {
  day: Day;
  currentName: string;
  keepers: Names;
  selected: Names;
  gridRef: RefObject<HTMLDivElement | null>;
  onClick: (click: CellClick) => void;
  onOpen: (name: string) => void;
  onSelect: (names: Names) => void;
  onClear: () => void;
  /** the render the rectangle ended on, when it touched any */
  onDragEnd: (name: string) => void;
};

export function Sheet(props: SheetProps) {
  const { day, currentName, keepers, selected, gridRef } = props;
  const { onSelect, onClear, onDragEnd } = props;
  const onClick = useStable(props.onClick);
  const onOpen = useStable(props.onOpen);

  const sheetRef = useRef<HTMLDivElement>(null);
  const marqueeRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The last press was a drag, so the click and double click it ends in are not meant. */
  const dragged = useRef(false);

  /** A point in the window as a point in the scrolled content, kept inside it. */
  const inContent = ({ x, y }: Point): Point => {
    const sheet = sheetRef.current!;
    const { left, top } = sheet.getBoundingClientRect();
    return {
      x: Math.min(Math.max(x - left, 0), sheet.clientWidth) + sheet.scrollLeft,
      y: Math.min(Math.max(y - top, 0), sheet.clientHeight) + sheet.scrollTop,
    };
  };

  const measure = (): Box[] => {
    const sheet = sheetRef.current!;
    const { left, top } = sheet.getBoundingClientRect();
    return Array.from(gridRef.current!.children, (cell) => {
      const r = cell.getBoundingClientRect();
      const x = r.left - left + sheet.scrollLeft;
      const y = r.top - top + sheet.scrollTop;
      return { left: x, top: y, right: x + r.width, bottom: y + r.height };
    });
  };

  /** Draws the rectangle, and passes the selection on only when it touches other cells. */
  const paint = (d: Drag) => {
    const marquee = marqueeRef.current;
    if (!d.cells || !marquee) return;
    const box = boxBetween(d.start, inContent(d.pointer));
    marquee.hidden = false;
    marquee.style.transform = `translate(${box.left}px, ${box.top}px)`;
    marquee.style.width = `${box.right - box.left}px`;
    marquee.style.height = `${box.bottom - box.top}px`;
    const touched = touchedCells(d.cells, box);
    if (touched.length === d.touched.length && touched.every((c, i) => c === d.touched[i])) return;
    d.touched = touched;
    onSelect(
      withNames(
        d.base,
        touched.map((i) => d.names[i]!),
      ),
    );
  };

  /** Every frame of a drag, so it follows a held pointer and a turned wheel as well. */
  const tick = () => {
    const d = drag.current;
    const sheet = sheetRef.current;
    if (!d || !sheet) return;
    const { top } = sheet.getBoundingClientRect();
    const by = edgeScroll(d.pointer.y - top, sheet.clientHeight, EDGE_PX, SCROLL_PX);
    if (by !== 0) sheet.scrollTop += by;
    paint(d);
    d.frame = requestAnimationFrame(tick);
  };

  const stop = () => {
    const d = drag.current;
    drag.current = null;
    if (d) cancelAnimationFrame(d.frame);
    if (marqueeRef.current) marqueeRef.current.hidden = true;
    return d;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragged.current = false;
    // A finger scrolls; control-click is the context menu on a Mac.
    if (e.button !== 0 || e.ctrlKey || e.pointerType === 'touch') return;
    const sheet = e.currentTarget;
    // The scrollbar is part of the sheet too.
    if (e.clientX - sheet.getBoundingClientRect().left >= sheet.clientWidth) return;
    const pointer = { x: e.clientX, y: e.clientY };
    drag.current = {
      start: inContent(pointer),
      pointer,
      before: selected,
      base: e.shiftKey || e.metaKey ? selected : new Set(),
      cells: null,
      names: day.items.map((i) => i.name),
      touched: [],
      frame: 0,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // Let go outside the window before it became a drag.
    if (e.buttons === 0) return void stop();
    const from = d.pointer;
    if (!d.cells) {
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_PX) return;
      dragged.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      d.cells = measure();
      onSelect(d.base);
      d.frame = requestAnimationFrame(tick);
    }
    d.pointer = { x: e.clientX, y: e.clientY };
  };

  const onPointerEnd = () => {
    const d = drag.current;
    if (d) paint(d);
    stop();
    if (!d?.cells) return;
    const down = inContent(d.pointer).y >= d.start.y;
    const last = d.touched.at(down ? -1 : 0);
    if (last !== undefined) onDragEnd(d.names[last]!);
  };

  // Esc gives up the rectangle and what it selected, before any other meaning it has.
  const giveUp = useStable((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !drag.current?.cells) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const d = stop();
    if (d) onSelect(d.before);
  });
  useEffect(() => {
    window.addEventListener('keydown', giveUp, true);
    return () => {
      window.removeEventListener('keydown', giveUp, true);
      if (drag.current) cancelAnimationFrame(drag.current.frame);
      drag.current = null;
    };
  }, [giveUp]);

  /** Only a pointer's click: one from assistive technology has no press before it. */
  const swallow = (e: MouseEvent) => {
    if (dragged.current && e.detail > 0) e.stopPropagation();
  };

  return (
    <div
      className="lt-sheet"
      ref={sheetRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onClickCapture={swallow}
      onDoubleClickCapture={swallow}
      onClick={(e) => {
        const onCell = e.target instanceof Element && e.target.closest('.lt-cell');
        if (!onCell && !hasModifier(e)) onClear();
      }}
    >
      <div
        className="lt-sheet-grid"
        ref={gridRef}
        role="listbox"
        aria-multiselectable="true"
        aria-label={`Contact sheet · ${day.label}`}
      >
        {day.items.map((item) => (
          <SheetCell
            key={item.name}
            item={item}
            current={item.name === currentName}
            selected={selected.has(item.name)}
            kept={keepers.has(item.name)}
            onClick={onClick}
            onOpen={onOpen}
          />
        ))}
      </div>
      <div className="lt-marquee" ref={marqueeRef} hidden />
    </div>
  );
}
