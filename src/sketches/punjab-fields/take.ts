/**
 * The clock of a video export (a "take"), and of the live view alike.
 *
 * ssam counts `time` in milliseconds from the start of its `duration`, and
 * derives `playhead` as `time / duration`. When a recording starts it sets both
 * back to 0, then steps `time` by exactly one export frame per recorded frame,
 * however long each frame takes to draw, and stops after
 * `exportFps * duration` frames.
 *
 * The sketch keeps one run of `RUN_SECONDS` as its clock: the camera, the
 * title, the tractors and the grow-in all read the run's playhead. A glide
 * take records one loop only, so ssam's `duration` is shortened to the loop for
 * the take and its playhead no longer is the run's; the run's is read off
 * `time` instead (`runPlayheadAt`), which means the same thing either way.
 *
 * The panel's export folder sets the take's frame rate and size. ssam calls
 * `preExport` before it counts the take's frames (`exportFps * duration`) and
 * opens the ffmpeg stream at the canvas's size in device pixels, so both can
 * be changed there with `props.update`: `exportFps`, and the `pixelRatio` that
 * makes the canvas `size` device pixels across (`takePixelRatio`). The canvas
 * keeps its size in canvas units, so the picture is the same composition,
 * only finer or coarser. `postExport` puts both back.
 */
import { RUN_SECONDS } from './drift';
import type { DriftParams } from './drift';

/** What decides how long a take is. */
export type TakeCamera = Pick<DriftParams, 'drift' | 'move' | 'loopSeconds'>;

/**
 * The camera a video export records with: with the drift off, the glide (at
 * the panel's zoom path and loop length), turned on for the take only; with it
 * on, the camera as it is.
 */
export function takeCamera<Camera extends TakeCamera>(camera: Camera): Camera {
  return camera.drift ? camera : { ...camera, drift: true, move: 'glide' };
}

/**
 * How long a video export with `camera` records, in seconds: one loop of the
 * glide, from its start, when the drift glides; the whole run for the wander.
 */
export function takeSeconds({ drift, move, loopSeconds }: TakeCamera): number {
  return drift && move === 'glide' ? loopSeconds : RUN_SECONDS;
}

/**
 * The run's playhead, 0 to 1, at `ms` milliseconds on ssam's clock (`time`).
 * Live, where ssam's `duration` is the run, it is ssam's own playhead; in a
 * glide take, where `duration` is one loop, it stays on the run's scale.
 */
export function runPlayheadAt(ms: number, runSeconds = RUN_SECONDS): number {
  const turn = ms / 1000 / runSeconds;
  return turn - Math.floor(turn);
}

/** How many frames a take of `seconds` records at `fps`, as ssam counts them. */
export function takeFrameCount(seconds: number, fps: number): number {
  // ssam: `floor(exportFps * duration / 1000)`, `duration` in milliseconds.
  return Math.floor((fps * (seconds * 1000)) / 1000);
}

/**
 * The `time` in milliseconds of each frame a take of `seconds` records at `fps`,
 * as ssam steps it: `takeFrameCount` frames from 0, each `frame * (1000 / fps)`.
 */
export function takeFrameTimes(seconds: number, fps: number): number[] {
  const step = 1000 / fps;
  return Array.from({ length: takeFrameCount(seconds, fps) }, (_, i) => i * step);
}

/** The export folder's choices: frames a second, and the video's side in pixels. */
export const EXPORT_FPS = [30, 60];
export const EXPORT_SIZES = [1080, 2160];

/** What the export folder sets, for video takes only. */
export interface ExportOptions {
  fps: number;
  size: number;
}

/** What a take was before the folder: 60 fps, 2160 pixels across on a 2× screen. */
export const EXPORT_DEFAULTS: ExportOptions = { fps: 60, size: 2160 };

/**
 * The pixel ratio that makes a canvas `width` units across `size` device
 * pixels across, whatever the screen's own ratio.
 */
export function takePixelRatio(size: number, width: number): number {
  return size / width;
}
