export const CARDS = 9;

/** Seconds for one card: a rest, a swipe, and then it loads. */
const SECONDS = 3.5;
/** The rest comes first, so a lap starts and ends on a finished card. */
const REST = 0.6;
/** Seconds after the swipe begins. The ghosts trail in behind it, and load once it has settled. */
const APPEAR = 0.12;
const LOAD = 0.75;

/** Milliseconds for one time round. */
export const FEED_DURATION = CARDS * SECONDS * 1000;

/** The finger's part of a swipe: how long, and how much of the way. */
const DRAG = 0.18;
const DRAGGED = 0.15;

/** 0 to 1. A finger drags the card, lets go, and it springs into place, a little too far at first. */
export function swipe(t: number): number {
  if (t <= 0) return 0;
  if (t < DRAG) return DRAGGED * (t / DRAG) ** 2;
  const [stiff, damp] = [9.5, 0.8];
  const s = t - DRAG;
  const wave = stiff * Math.sqrt(1 - damp * damp);
  const from = DRAGGED - 1;
  const speed = (2 * DRAGGED) / DRAG;
  const swing = (speed + damp * stiff * from) / wave;
  return 1 + Math.exp(-damp * stiff * s) * (from * Math.cos(wave * s) + swing * Math.sin(wave * s));
}

/**
 * A feed of cards, as a function of time alone: swipe up, load, swipe up, load. Each page is a card,
 * and at rest one of them stands in the middle of the picture. Milliseconds and pixels, for as many
 * laps as you like.
 */
export function createFeed(cardHeight: number, viewHeight: number) {
  const rest = (cardHeight - viewHeight) / 2;

  function scroll(now: number): number {
    const card = Math.floor(now / 1000 / SECONDS);
    return rest + (card + swipe(now / 1000 - card * SECONDS - REST)) * cardHeight;
  }

  /** When a card is there at all, and when its contents start to come in. */
  function stop(card: number): { appear: number; load: number } {
    const swiped = (card - 1) * SECONDS + REST;
    return { appear: (swiped + APPEAR) * 1000, load: (swiped + LOAD) * 1000 };
  }

  return { scroll, stop };
}
