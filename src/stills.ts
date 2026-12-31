type Still = {
  /** Seconds into its run. */
  at: number;
  /** For a sketch that deals a new composition on every load: its `?seed=`. */
  seed?: number;
};

/**
 * Where to hold a sketch for its still, for the few whose opening shows too little
 * of the piece. The gallery and the archive both read it. Everything else keeps its
 * first frame in the gallery, and two seconds of play in the archive.
 */
export const STILLS: Record<string, Still> = {
  'sketches/boids/flock-nalee': { at: 10 },
  'sketches/boids/gradient-hunt': { at: 8 },
  'sketches/domain-polygon/infinite/infinite-list': { at: 13, seed: 3 },
  'sketches/domain-polygon/window/sketch-distort-bevel': { at: 5, seed: 7 },
  'sketches/road-network/every-route': { at: 10 },
  'sketches/sol-lewitt/change-your-mind': { at: 18 },
};

/** The part of ssam's `Wrap` this drives. `run` makes `loop` and asks for its first frame. */
type Loop = { loop: FrameRequestCallback; run: () => void };

type FrameHost = { requestAnimationFrame: (callback: FrameRequestCallback) => number };

/** Coarse, to draw few frames; no longer than the 100 ms sketches cap `deltaTime` at. */
const STEP_MS = 100;
/**
 * Steps between waits for a real frame. Drawing is only queued by a step: without the waits a
 * slow renderer says it is ready, then blocks for seconds working through the queue.
 */
const STEPS_PER_FRAME = 4;

/**
 * Play a sketch to `seconds` on a clock of our own, as fast as it can draw, and leave it there.
 * Every frame on the way is drawn, so sketches that build up state arrive as they would live.
 * `performance.now` keeps the same clock, and stays ahead by as much afterwards.
 */
export async function playTo(
  wrap: Loop,
  run: () => void,
  seconds: number,
  host: FrameHost = window,
): Promise<void> {
  const real = host.requestAnimationFrame;
  const realNow = performance.now.bind(performance);
  const began = realNow();
  let asked = () => {};
  let next = new Promise<void>((resolve) => (asked = resolve));

  // Hold back only ssam's own loop; anyone else's frames go through.
  host.requestAnimationFrame = (callback) => {
    if (callback !== wrap.loop) return real.call(host, callback);
    asked();
    return 0;
  };

  try {
    run.call(wrap);
    const steps = Math.ceil((seconds * 1000) / STEP_MS);
    for (let i = 0; i <= steps; i++) {
      await next;
      next = new Promise<void>((resolve) => (asked = resolve));
      performance.now = () => began + i * STEP_MS;
      wrap.loop(i * STEP_MS);
      if (i % STEPS_PER_FRAME === 0) {
        await new Promise<void>((resolve) => real.call(host, () => resolve()));
      }
    }
    await next;
  } finally {
    host.requestAnimationFrame = real;
    const ahead = performance.now() - realNow();
    performance.now = () => realNow() + ahead;
  }
}
