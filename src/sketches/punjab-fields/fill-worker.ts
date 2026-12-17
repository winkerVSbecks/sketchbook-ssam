/** Builds fills off the page, so a slow one never holds up a frame. */
import { buildFill } from './fills';
import type { FillSpec } from './fills';

self.onmessage = ({ data }: MessageEvent<FillSpec[]>) => {
  self.postMessage(data.map(buildFill));
};
