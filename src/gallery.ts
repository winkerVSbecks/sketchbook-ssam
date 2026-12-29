import {
  expandPath,
  isPage,
  isSketchSource,
  normalizePath,
  parseGalleries,
  type Known,
} from '../archive-app/src/galleries/model';

const sources = import.meta.glob('./sketches/**/*.ts', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

// Only the keys are read: which standalone pages exist.
const pageSources = import.meta.glob(['../**/*.html', '!../output/**', '!../**/dist/**'], {
  query: '?raw',
});

const allSketches = Object.entries(sources)
  .filter(([, src]) => isSketchSource(src))
  .map(([path]) => path.replace(/^\.\//, '').replace(/\.ts$/, ''))
  .sort();

const known: Known = {
  sketches: allSketches,
  pages: new Set(Object.keys(pageSources).map((path) => path.replace(/^\.\.\//, ''))),
};

type Listing = {
  title: string;
  /** Sketches and pages in order; an entry with nothing behind it any more is `missing`. */
  cells: { path: string; missing: boolean }[];
};

const listing = (title: string, cells: Listing['cells']): Listing => ({
  title,
  cells: [...new Map(cells.map((cell) => [cell.path, cell])).values()],
});

const found = (path: string) => ({ path, missing: false });

/** A gallery from `galleries.json`, read afresh on every load. */
async function readSet(id: string): Promise<Listing> {
  const res = await fetch('/galleries.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('There is no galleries.json at the root of the repo.');
  const parsed = parseGalleries(await res.text());
  if (!parsed.ok) throw new Error(parsed.error);
  const { galleries } = parsed.file;
  const gallery = galleries.find((g) => g.id === id);
  if (!gallery) {
    const ids = galleries.map((g) => g.id).join(', ') || 'none';
    throw new Error(`There is no gallery "${id}" in galleries.json. It has: ${ids}.`);
  }
  const cells = gallery.entries.flatMap(({ path }) => {
    const paths = expandPath(path, known);
    return paths.length > 0 ? paths.map(found) : [{ path, missing: true }];
  });
  return listing(gallery.title, cells);
}

/** `gallery.html?set=<id>`, else the `VITE_GALLERY` list, else every sketch. */
async function readListing(): Promise<Listing> {
  const set = new URLSearchParams(window.location.search).get('set');
  if (set !== null) return readSet(set);
  const explicitList = import.meta.env.VITE_GALLERY as string | undefined;
  if (!explicitList) return listing('Gallery', allSketches.map(found));
  const entries = explicitList.split(',').filter((entry) => entry.trim());
  // Pages here are taken as given, so an address the repo does not hold still opens.
  const paths = entries.flatMap((entry) => {
    const path = normalizePath(entry);
    return isPage(path) ? [path] : expandPath(path, known);
  });
  return listing('Gallery', paths.map(found));
}

const grid = document.getElementById('grid')!;

function cellFor({ path, missing }: Listing['cells'][number]): HTMLElement {
  const cell = document.createElement('div');
  cell.className = 'cell';

  const label = document.createElement('div');
  label.className = 'label';
  const name = path.replace(/^sketches\/|^\/|\/$/g, '');
  if (missing) {
    label.textContent = `Missing: ${name}`;
    cell.append(label);
    return cell;
  }

  const iframe = document.createElement('iframe');
  iframe.loading = 'lazy';
  const url = isPage(path) ? path : `/?sketch=${encodeURIComponent(path)}`;
  iframe.src = isPage(path) ? url : `${url}&gallery=1`;

  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.textContent = name;
  label.appendChild(link);

  cell.append(iframe, label);
  return cell;
}

readListing().then(
  ({ title, cells }) => {
    grid.append(...cells.map(cellFor));
    document.title = `${title} — ${cells.length} sketches`;
  },
  (err: unknown) => {
    grid.textContent = err instanceof Error ? err.message : String(err);
    document.title = 'Gallery — nothing to show';
  },
);
