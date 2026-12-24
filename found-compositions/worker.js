import { detect } from './detect.js';

self.onmessage = ({ data: { id, pixels, options } }) => {
  try {
    const onSearched = (frames) => self.postMessage({ id, type: 'searched', frames });
    const result = detect(pixels, { ...options, onSearched });
    self.postMessage({ id, type: 'result', result });
  } catch (error) {
    self.postMessage({ id, type: 'error', message: String(error?.message ?? error) });
  }
};
