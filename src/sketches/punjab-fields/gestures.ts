/**
 * Moves the view from the canvas: one pointer drags it, two fingers pinch it, a
 * trackpad pinch zooms about the pointer, and a two-finger scroll pans it, as in
 * Figma. So a mouse wheel over the canvas pans too (Shift turns it sideways where
 * the browser does); off the canvas the page scrolls as usual.
 */
import { clientToLogical } from '../../ui/pointer';
import { clamp } from '../../ui/types';
import type { Pt } from '../../ui/types';

export interface View {
  /** From where it starts to its middle, in canvas units at zoom 1. */
  pan: Pt;
  zoom: number;
}

interface GestureOptions {
  getSize: () => [number, number];
  /** Read whenever a gesture begins or goes on, so it follows changes made elsewhere. */
  getView: () => View;
  zoomRange: { min: number; max: number };
  /** Gets a zoom within the range. The pan is not limited. */
  onView: (view: View) => void;
  /**
   * Runs a callback before the next frame is drawn. Scrolling is gathered up and
   * moves the view once a frame. Defaults to `requestAnimationFrame`.
   */
  nextFrame?: (callback: () => void) => void;
}

/** What Safari sends for a trackpad pinch, in place of a wheel event. */
type SafariGestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

/** The primary button's bit in `buttons`. */
const PRIMARY = 1;
/** Zoom per unit of wheel: Chrome sends 100 times the log of the pinch's scale. */
const WHEEL_ZOOM = 0.01;
/** The most one event counts for, so a notch of a mouse wheel with Ctrl held is a small step. */
const WHEEL_MOST = 25;
/** Pixels in a line, for browsers that measure the wheel in lines. */
const WHEEL_LINE = 16;
/** Share of the canvas's shown size in a page, for browsers that measure the wheel in pages. */
const WHEEL_PAGE = 0.9;

/** The land under a point of the canvas, measured as the pan is. `middle` is the canvas's. */
export const landAt = ({ pan, zoom }: View, at: Pt, middle: Pt): Pt => ({
  x: pan.x + (at.x - middle.x) / zoom,
  y: pan.y + (at.y - middle.y) / zoom,
});

/** The view at this zoom that has that land under that point. */
export const viewWith = (land: Pt, at: Pt, zoom: number, middle: Pt): View => ({
  pan: { x: land.x - (at.x - middle.x) / zoom, y: land.y - (at.y - middle.y) / zoom },
  zoom,
});

/** Returns a function that detaches it. */
export function attachGestures(
  canvas: HTMLCanvasElement,
  {
    getSize,
    getView,
    zoomRange,
    onView,
    nextFrame = (callback) => requestAnimationFrame(callback),
  }: GestureOptions,
): () => void {
  const toCanvas = (e: { clientX: number; clientY: number }) => clientToLogical(canvas, e, getSize);
  const middle = (): Pt => {
    const [width, height] = getSize();
    return { x: width / 2, y: height / 2 };
  };
  const inRange = (zoom: number) => clamp(zoom, zoomRange.min, zoomRange.max);

  const listening = new AbortController();
  const { signal } = listening;

  /** Where each pointer that is down is now. The first two move the view. */
  const pointers = new Map<number, Pt & { touch: boolean }>();
  const isTouch = (e: PointerEvent) => e.pointerType === 'touch';
  const track = (e: PointerEvent) =>
    pointers.set(e.pointerId, { ...toCanvas(e), touch: isTouch(e) });
  /** The point between the two, and how far apart they are. One pointer is its own middle. */
  const hold = () => {
    const [a, b = a] = pointers.values();
    return {
      at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      apart: Math.hypot(b.x - a.x, b.y - a.y),
    };
  };
  /** The land taken hold of, and the zoom and finger spacing at that moment. */
  let grip: { land: Pt; zoom: number; apart: number } | undefined;
  /** Takes hold afresh, so the view does not jump when a pointer comes or goes. */
  const takeHold = () => {
    canvas.style.cursor = pointers.size > 0 ? 'grabbing' : 'grab';
    grip = undefined;
    if (pointers.size === 0) return;
    const { at, apart } = hold();
    const view = getView();
    grip = { land: landAt(view, at, middle()), zoom: view.zoom, apart };
  };

  const onDown = (e: PointerEvent) => {
    // Ctrl and a click opens the context menu on a Mac, which may swallow the release.
    if (e.button !== 0 || (e.ctrlKey && !isTouch(e))) return;
    scrollNow();
    canvas.setPointerCapture(e.pointerId);
    track(e);
    takeHold();
  };
  // A cancelled touch counts as a lifted one: the view stays as it was last shown.
  const onUp = (e: PointerEvent) => {
    if (pointers.delete(e.pointerId)) takeHold();
  };
  const onMove = (e: PointerEvent) => {
    if (!grip || !pointers.has(e.pointerId)) return;
    // The release can go missing. A finger that moves is down, whatever it reports.
    if (!isTouch(e) && !(e.buttons & PRIMARY)) return onUp(e);
    track(e);
    const { at, apart } = hold();
    const pinched = grip.apart > 0 && apart > 0;
    const zoom = pinched ? inRange((grip.zoom * apart) / grip.apart) : getView().zoom;
    onView(viewWith(grip.land, at, zoom, middle()));
  };
  /** The window may never hear of a button let go while it is not in focus. */
  const onBlur = () => {
    for (const [id, { touch }] of pointers) if (!touch) pointers.delete(id);
    takeHold();
  };

  /** Scrolling not yet applied, in canvas units: it waits for the next frame. */
  const scrolled: Pt = { x: 0, y: 0 };
  let frameAsked = false;
  /** Moves the view by what has been scrolled, so a pinch or drag after it starts from there. */
  const scrollNow = () => {
    if (scrolled.x === 0 && scrolled.y === 0) return;
    const { pan, zoom } = getView();
    onView({ pan: { x: pan.x + scrolled.x / zoom, y: pan.y + scrolled.y / zoom }, zoom });
    scrolled.x = scrolled.y = 0;
    takeHold();
  };
  const onFrame = () => {
    frameAsked = false;
    if (!signal.aborted) scrollNow();
  };
  /**
   * The view moves the way the page would have scrolled, so the land follows the
   * fingers under natural scrolling. The browser has already chosen that sign.
   */
  const scrollBy = (e: WheelEvent) => {
    const shown = canvas.getBoundingClientRect();
    const [width, height] = getSize();
    const page = e.deltaMode === e.DOM_DELTA_PAGE;
    const unit = e.deltaMode === e.DOM_DELTA_LINE ? WHEEL_LINE : 1;
    // Screen pixels to canvas units: the canvas may be shown larger or smaller than it is.
    scrolled.x += e.deltaX * (page ? WHEEL_PAGE * width : (unit * width) / (shown.width || width));
    scrolled.y +=
      e.deltaY * (page ? WHEEL_PAGE * height : (unit * height) / (shown.height || height));
    if (frameAsked) return;
    frameAsked = true;
    nextFrame(onFrame);
  };

  const zoomBy = (factor: number, at: Pt) => {
    scrollNow();
    const view = getView();
    onView(viewWith(landAt(view, at, middle()), at, inRange(view.zoom * factor), middle()));
    takeHold();
  };
  // Chrome and Firefox send a trackpad pinch as a wheel event with Ctrl held.
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!e.ctrlKey) return scrollBy(e);
    const turned = e.deltaY * (e.deltaMode === e.DOM_DELTA_LINE ? WHEEL_LINE : 1);
    zoomBy(Math.exp(-clamp(turned, -WHEEL_MOST, WHEEL_MOST) * WHEEL_ZOOM), toCanvas(e));
  };

  let scale = 1;
  const onSafariGesture = (event: Event) => {
    const e = event as SafariGestureEvent;
    e.preventDefault();
    const factor = e.type === 'gesturestart' ? 1 : e.scale / scale;
    scale = e.scale;
    // On a touch screen Safari sends these as well as the fingers' own events.
    if (pointers.size === 0 && factor !== 1) zoomBy(factor, toCanvas(e));
  };

  canvas.addEventListener('pointerdown', onDown, { signal });
  canvas.addEventListener('pointermove', onMove, { signal });
  canvas.addEventListener('pointerup', onUp, { signal });
  canvas.addEventListener('pointercancel', onUp, { signal });
  canvas.addEventListener('lostpointercapture', onUp, { signal });
  window.addEventListener('blur', onBlur, { signal });
  canvas.addEventListener('wheel', onWheel, { signal, passive: false });
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    canvas.addEventListener(type, onSafariGesture, { signal, passive: false });
  }
  // Touches on the canvas are ours: the page neither scrolls nor zooms.
  canvas.style.touchAction = 'none';
  takeHold();

  return () => {
    listening.abort();
    canvas.style.cursor = 'default';
    canvas.style.touchAction = '';
  };
}
