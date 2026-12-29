/**
 * `galleries.json` (repo root): named, ordered sets of sketches. It is edited in the companion at
 * `/galleries` and by hand, so its shape is checked on every read:
 *
 *   { "galleries": [ { "id": "january", "title": "January", "note": "optional, private",
 *       "entries": [ { "path": "sketches/jali/hankin", "date": "2027-01-03",
 *                      "note": "optional, private", "caption": "optional, text to post" } ] } ] }
 *
 * - `id` is what `gallery.html?set=<id>` opens: lower-case letters, digits and hyphens.
 * - `path` is a sketch (`sketches/jali/hankin`), a folder (`sketches/jali`: the sketches directly in
 *   it), or a standalone page (`/found-compositions/`). A path appears once in a gallery.
 * - Any other key is left alone.
 *
 * Pure TypeScript without imports: `src/gallery.ts` shares it under the root tsconfig.
 */
export type Entry = {
  path: string;
  /** YYYY-MM-DD */
  date?: string;
  /** private */
  note?: string;
  /** text to reuse when posting */
  caption?: string;
};

export type Gallery = { id: string; title: string; note?: string; entries: Entry[] };

export type GalleriesFile = { galleries: Gallery[] };

export type Parsed = { ok: true; file: GalleriesFile } | { ok: false; error: string };

const GALLERY_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isOptionalText = (v: unknown) => v === undefined || typeof v === 'string';
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const at = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
}

// ---------- paths ----------

/** A standalone page rather than a sketch, by its path from the root: `/found-compositions/`. */
export const isPage = (path: string) => path.startsWith('/') && !path.startsWith('/sketches/');

/** One spelling per target: no `.ts`, and no slash round a sketch or folder. */
export function normalizePath(path: string): string {
  const text = path.trim();
  return isPage(text) ? text : text.replace(/^\/+|\/+$/g, '').replace(/\.ts$/, '');
}

/** The HTML file behind a page, relative to the repo, or null when the path cannot be one. */
export function pageFile(path: string): string | null {
  const file = path.replace(/[?#].*$/, '').slice(1);
  if (file.split('/').some((part) => part.startsWith('.')) || file.includes('\\')) return null;
  if (file === '' || file.endsWith('/')) return `${file}index.html`;
  return file.endsWith('.html') ? file : null;
}

/** Whether a source file is a sketch the gallery can open. */
export const isSketchSource = (source: string) => /^export\s+const\s+sketch\b/m.test(source);

/** What exists to be shown: sketch ids, and HTML files relative to the repo. */
export type Known = { sketches: readonly string[]; pages: ReadonlySet<string> };

/** The sketches or page a path stands for, in order; empty when nothing is there any more. */
export function expandPath(path: string, { sketches, pages }: Known): string[] {
  const target = normalizePath(path);
  if (isPage(target)) {
    const file = pageFile(target);
    return file !== null && pages.has(file) ? [target] : [];
  }
  if (sketches.includes(target)) return [target];
  const prefix = `${target}/`;
  return sketches.filter((s) => s.startsWith(prefix) && !s.slice(prefix.length).includes('/'));
}

// ---------- the file ----------

function problemIn(data: unknown): string | null {
  if (!isObj(data) || !Array.isArray(data.galleries)) return 'it needs a "galleries" list.';
  const ids = new Set<string>();
  for (const [i, gallery] of data.galleries.entries()) {
    const nth = `gallery ${i + 1}`;
    if (!isObj(gallery)) return `${nth} is not an object.`;
    const { id, title, note, entries } = gallery;
    if (typeof id !== 'string' || !GALLERY_ID.test(id)) {
      return `${nth} needs an "id" of lower-case letters, digits and hyphens.`;
    }
    if (ids.has(id)) return `two galleries have the id "${id}".`;
    ids.add(id);
    if (typeof title !== 'string' || !title.trim()) return `"${id}" needs a "title".`;
    if (!isOptionalText(note)) return `the note of "${id}" is not text.`;
    if (!Array.isArray(entries)) return `"${id}" needs an "entries" list.`;
    const paths = new Set<string>();
    for (const [j, entry] of entries.entries()) {
      const where = `entry ${j + 1} of "${id}"`;
      if (!isObj(entry) || typeof entry.path !== 'string' || !normalizePath(entry.path)) {
        return `${where} needs a "path".`;
      }
      const path = normalizePath(entry.path);
      if (paths.has(path)) return `"${id}" lists ${path} twice.`;
      paths.add(path);
      if (entry.date !== undefined && !(typeof entry.date === 'string' && isDay(entry.date))) {
        return `the date of ${where} is not a day like 2027-01-31.`;
      }
      if (!isOptionalText(entry.note)) return `the note of ${where} is not text.`;
      if (!isOptionalText(entry.caption)) return `the caption of ${where} is not text.`;
    }
  }
  return null;
}

export function parseGalleries(text: string): Parsed {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `galleries.json is not valid JSON: ${messageOf(err)}` };
  }
  const problem = problemIn(data);
  return problem
    ? { ok: false, error: `galleries.json cannot be used: ${problem}` }
    : { ok: true, file: data as GalleriesFile };
}

// ---------- changes ----------

export type TextField = 'title' | 'note';
export type EntryField = 'date' | 'note' | 'caption';

/**
 * One edit. Entries are named by path, never position, and a text edit carries the text it started
 * from (`was`), so an edit made to the file meanwhile is noticed instead of overwritten.
 */
export type Change =
  | { op: 'create'; title: string; path?: string }
  /** only an empty gallery can be deleted */
  | { op: 'delete'; id: string }
  | { op: 'set-gallery'; id: string; field: TextField; value: string; was: string }
  | { op: 'add'; id: string; path: string }
  | { op: 'remove'; id: string; path: string }
  /** `before` null moves the entry to the end */
  | { op: 'move'; id: string; path: string; before: string | null }
  | { op: 'set-entry'; id: string; path: string; field: EntryField; value: string; was: string };

/** A change that cannot be made, with a message for the person who asked for it. */
export class ChangeError extends Error {}

export function parseChange(value: unknown): Change {
  const bad = () => new ChangeError('That is not a change the galleries understand.');
  if (!isObj(value)) throw bad();
  const text = (...keys: string[]) => keys.every((key) => typeof value[key] === 'string');
  const usable = () => {
    switch (value.op) {
      case 'create':
        return text('title') && isOptionalText(value.path);
      case 'delete':
        return text('id');
      case 'set-gallery':
        return text('id', 'field', 'value', 'was') && /^(title|note)$/.test(String(value.field));
      case 'add':
      case 'remove':
        return text('id', 'path');
      case 'move':
        return text('id', 'path') && (value.before === null || text('before'));
      case 'set-entry':
        return (
          text('id', 'path', 'field', 'value', 'was') &&
          /^(date|note|caption)$/.test(String(value.field))
        );
      default:
        return false;
    }
  };
  if (!usable()) throw bad();
  return value as Change;
}

/** "Jan: jali & co" → "jan-jali-co", numbered when taken. */
export function newId(title: string, taken: readonly string[]): string {
  const base =
    title
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'gallery';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

const samePath = (a: string, b: string) => normalizePath(a) === normalizePath(b);

/** Sets or, when empty, drops a text. Refuses when it is no longer what the edit started from. */
function setText(target: Obj, field: string, value: string, was: string): void {
  const now = target[field] ?? '';
  if (now !== was && now !== value) {
    throw new ChangeError(
      `The ${field} changed in galleries.json while you were editing. It now reads: ${now || '(empty)'}`,
    );
  }
  if (value === '') delete target[field];
  else target[field] = value;
}

/** The file with one change made. Throws a `ChangeError` when it cannot be; never edits `file`. */
export function applyChange(file: GalleriesFile, change: Change, known: Known): GalleriesFile {
  const next = structuredClone(file);
  const { galleries } = next;
  const existing = (path: string): string => {
    const target = normalizePath(path);
    if (expandPath(target, known).length > 0) return target;
    throw new ChangeError(`${target || 'An empty path'} is not a sketch, folder or page here.`);
  };

  if (change.op === 'create') {
    const title = change.title.trim();
    if (!title) throw new ChangeError('A gallery needs a title.');
    const entries = change.path === undefined ? [] : [{ path: existing(change.path) }];
    const taken = galleries.map((g) => g.id);
    galleries.push({ id: newId(title, taken), title, entries });
    return next;
  }

  const gallery = galleries.find((g) => g.id === change.id);
  if (!gallery) throw new ChangeError(`There is no gallery "${change.id}" in galleries.json now.`);
  const { entries } = gallery;
  const find = (path: string): Entry => {
    const entry = entries.find((e) => samePath(e.path, path));
    if (!entry) throw new ChangeError(`${path} is no longer in "${gallery.title}".`);
    return entry;
  };

  switch (change.op) {
    case 'delete':
      if (entries.length > 0) throw new ChangeError(`"${gallery.title}" still has entries.`);
      next.galleries = galleries.filter((g) => g !== gallery);
      break;
    case 'set-gallery':
      if (change.field === 'title' && !change.value.trim()) {
        throw new ChangeError('A gallery needs a title.');
      }
      setText(gallery, change.field, change.value, change.was);
      break;
    case 'add': {
      const path = existing(change.path);
      if (entries.some((e) => samePath(e.path, path))) {
        throw new ChangeError(`${path} is already in "${gallery.title}".`);
      }
      entries.push({ path });
      break;
    }
    case 'remove':
      entries.splice(entries.indexOf(find(change.path)), 1);
      break;
    case 'move': {
      const entry = find(change.path);
      existing(entry.path);
      const before = change.before === null ? null : find(change.before);
      if (before === entry) break;
      entries.splice(entries.indexOf(entry), 1);
      entries.splice(before ? entries.indexOf(before) : entries.length, 0, entry);
      break;
    }
    case 'set-entry': {
      const entry = find(change.path);
      existing(entry.path);
      if (change.field === 'date' && change.value !== '' && !isDay(change.value)) {
        throw new ChangeError(`${change.value} is not a day like 2027-01-31.`);
      }
      setText(entry, change.field, change.value, change.was);
      break;
    }
  }
  return next;
}

/** Known keys first, in one order; anything added by hand follows as it was. */
function ordered(value: object, keys: string[]): Obj {
  const source = value as Obj;
  const rest = Object.keys(source).filter((key) => !keys.includes(key));
  return Object.fromEntries(
    [...keys, ...rest].flatMap((key) => (source[key] === undefined ? [] : [[key, source[key]]])),
  );
}

/** JSON with one entry per line. Prettier then breaks the entries that are too long for one. */
export function serializeGalleries(file: GalleriesFile): string {
  const lines = file.galleries.map((gallery) => {
    const { entries, ...head } = ordered(gallery, ['id', 'title', 'note', 'entries']);
    const rows = (entries as Entry[]).map((e) =>
      JSON.stringify(ordered(e, ['path', 'date', 'note', 'caption'])),
    );
    const fields = Object.entries(head).map(
      ([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`,
    );
    return `{\n${[...fields, `"entries":[${rows.join(',\n')}]`].join(',\n')}}`;
  });
  const { galleries: _, ...rest } = file as GalleriesFile & Obj;
  const extra = Object.entries(rest).map(
    ([k, v]) => `,\n${JSON.stringify(k)}:${JSON.stringify(v)}`,
  );
  return `{\n"galleries":[${lines.join(',\n')}]${extra.join('')}}\n`;
}
