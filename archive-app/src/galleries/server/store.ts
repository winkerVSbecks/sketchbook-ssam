/**
 * Node side of `galleries.json`. The file belongs to whoever edited it last, so nothing is cached:
 * every read and every write starts from what is on disk, and a write that finds the file changed
 * under it starts again.
 */
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { format, resolveConfig } from 'prettier';
import {
  applyChange,
  ChangeError,
  expandPath,
  isPage,
  isSketchSource,
  normalizePath,
  pageFile,
  parseGalleries,
  serializeGalleries,
  type Change,
  type GalleriesFile,
  type Known,
} from '../model.ts';

const EMPTY = '{ "galleries": [] }\n';
const ATTEMPTS = 5;

export type GalleriesView = {
  file: GalleriesFile;
  /** the sketches or page behind each path; an empty list means it is missing */
  resolved: Record<string, string[]>;
};

/** `file` is null when it cannot be used; `error` says why, or why a change was refused. */
export type GalleriesReply = (GalleriesView & { error?: string }) | { file: null; error: string };

export type GalleriesStore = {
  read: () => Promise<GalleriesReply>;
  change: (change: Change) => Promise<GalleriesReply>;
};

export function createGalleriesStore(repoRoot: string): GalleriesStore {
  const path = join(repoRoot, 'galleries.json');

  const readText = () =>
    readFile(path, 'utf8').catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return null;
      throw err;
    });

  async function sketchIds(): Promise<string[]> {
    const root = join(repoRoot, 'src/sketches');
    const files = await readdir(root, { recursive: true, withFileTypes: true });
    const ids = await Promise.all(
      files
        .filter((f) => f.isFile() && f.name.endsWith('.ts'))
        .map(async (f) => {
          const full = join(f.parentPath, f.name);
          // A file can go between the listing and the read.
          const source = await readFile(full, 'utf8').catch(() => '');
          const id = relative(join(repoRoot, 'src'), full).split(sep).join('/');
          return isSketchSource(source) ? [id.replace(/\.ts$/, '')] : [];
        }),
    );
    return ids.flat().sort();
  }

  /** Every sketch, and those of the named pages that exist. */
  async function knownFor(paths: string[]): Promise<Known> {
    const files = paths
      .map(normalizePath)
      .filter(isPage)
      .flatMap((p) => pageFile(p) ?? []);
    const found = await Promise.all(
      files.map((f) =>
        readFile(join(repoRoot, f)).then(
          () => [f],
          () => [],
        ),
      ),
    );
    return { sketches: await sketchIds(), pages: new Set(found.flat()) };
  }

  const pathsIn = (file: GalleriesFile) =>
    file.galleries.flatMap((g) => g.entries.map((e) => e.path));

  async function view(file: GalleriesFile): Promise<GalleriesView> {
    const paths = pathsIn(file);
    const known = await knownFor(paths);
    return { file, resolved: Object.fromEntries(paths.map((p) => [p, expandPath(p, known)])) };
  }

  async function read(): Promise<GalleriesReply> {
    const parsed = parseGalleries((await readText()) ?? EMPTY);
    return parsed.ok ? view(parsed.file) : { file: null, error: parsed.error };
  }

  async function write(change: Change): Promise<GalleriesReply> {
    const temp = `${path}.${process.pid}.tmp`;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const before = await readText();
      const parsed = parseGalleries(before ?? EMPTY);
      if (!parsed.ok) return { file: null, error: parsed.error };
      const named = 'path' in change && change.path !== undefined ? [change.path] : [];
      let next: GalleriesFile;
      try {
        next = applyChange(
          parsed.file,
          change,
          await knownFor([...pathsIn(parsed.file), ...named]),
        );
      } catch (err) {
        if (!(err instanceof ChangeError)) throw err;
        return { ...(await view(parsed.file)), error: err.message };
      }
      const options = { ...(await resolveConfig(path)), filepath: path };
      try {
        await writeFile(temp, await format(serializeGalleries(next), options));
        if ((await readText()) !== before) continue;
        await rename(temp, path);
        return view(next);
      } finally {
        await rm(temp, { force: true });
      }
    }
    throw new Error('galleries.json keeps changing. Nothing was written; try again.');
  }

  /** The tail of every write queued so far, so two quick edits never start from the same file. */
  let writes: Promise<unknown> = Promise.resolve();
  return {
    read,
    change(change) {
      const turn = writes.then(() => write(change));
      writes = turn.catch(() => {});
      return turn;
    },
  };
}
