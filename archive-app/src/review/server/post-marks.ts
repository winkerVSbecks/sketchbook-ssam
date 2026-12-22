/**
 * Varun's answers on `/posts` (`post-marks.json`). Like `pilot-truth.ts`: every write is a whole
 * read-modify-write turn in one queue, so fast clicks never drop an answer. Marks keep the order
 * they were made in, which is the order the renders are posted in.
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { groupId, type Group, type Mark, type PostMarks } from '../posts.ts';

/** A missing file is empty; an unusable one is `null`, so callers refuse to overwrite it. */
export async function readPostMarks(path: string): Promise<PostMarks | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { marks: {}, rejected: [] };
    throw err;
  }
  try {
    const parsed = JSON.parse(text) as Partial<PostMarks> | null;
    const { marks, rejected } = parsed ?? {};
    const usable = typeof marks === 'object' && marks !== null && Array.isArray(rejected);
    return usable ? { marks, rejected } : null;
  } catch {
    return null;
  }
}

/** The tail of every write queued so far; each write starts only when the last has settled. */
let writes: Promise<unknown> = Promise.resolve();

/** Applies one change, written atomically. `false` when the file is unusable. */
function change(path: string, apply: (data: PostMarks) => void): Promise<boolean> {
  const turn = writes.then(async () => {
    const data = await readPostMarks(path);
    if (!data) return false;
    apply(data);
    await writeFile(`${path}.tmp`, JSON.stringify(data, null, 2));
    await rename(`${path}.tmp`, path);
    return true;
  });
  // A failed write must not wedge the queue; its caller still sees the rejection.
  writes = turn.catch(() => {});
  return turn;
}

/** Set one answer, or clear it with `null`. */
export const setMark = (path: string, name: string, mark: Mark | null): Promise<boolean> =>
  change(path, ({ marks }) => {
    if (mark) marks[name] = mark;
    else delete marks[name];
  });

/** Reject every render in a group, or take that back. */
export const setRejected = (path: string, group: Group, rejected: boolean): Promise<boolean> =>
  change(path, (data) => {
    data.rejected = data.rejected.filter((g) => groupId(g) !== groupId(group));
    if (rejected) data.rejected.push(group);
  });
