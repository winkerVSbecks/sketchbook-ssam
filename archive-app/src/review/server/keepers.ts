/**
 * The starred renders (`keepers.json`, a sorted list of filenames). Like `post-marks.ts`: every
 * write is a whole read-modify-write turn in one queue, so a fast second star never drops the
 * first, and a batch lands in one atomic write.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';

/** A missing file is empty; an unusable one is `null`, so callers refuse to overwrite it. */
export async function readKeepers(path: string): Promise<string[] | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'string') : null;
  } catch {
    return null;
  }
}

/** The tail of every write queued so far; each write starts only when the last has settled. */
let writes: Promise<unknown> = Promise.resolve();

/** Star or unstar every name at once. `false` when the file is unusable. */
export function setKeepers(path: string, names: string[], kept: boolean): Promise<boolean> {
  const turn = writes.then(async () => {
    const stored = await readKeepers(path);
    if (!stored) return false;
    const keepers = new Set(stored);
    for (const name of names) {
      if (kept) keepers.add(name);
      else keepers.delete(name);
    }
    await writeFile(`${path}.tmp`, JSON.stringify([...keepers].sort(), null, 2));
    await rename(`${path}.tmp`, path);
    return true;
  });
  // A failed write must not wedge the queue; its caller still sees the rejection.
  writes = turn.catch(() => {});
  return turn;
}
