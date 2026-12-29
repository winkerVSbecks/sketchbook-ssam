/**
 * Addresses of the companion: which place a path shows, and where the old
 * Light Table and Atlas addresses now live. Pure, so it can be tested in Node.
 */
export type RouteKey =
  'desk' | 'renders' | 'pilot' | 'works' | 'series' | 'posts' | 'galleries' | 'styleguide';

export type Route = {
  key: RouteKey;
  /** Series id, only on `/series/<id>`. Ids may contain slashes. */
  id?: string;
};

export type Address = { pathname: string; search: string; hash: string };

const PATHS: Record<string, RouteKey> = {
  '/': 'desk',
  '/renders': 'renders',
  '/renders/pilot': 'pilot',
  '/works': 'works',
  '/posts': 'posts',
  '/galleries': 'galleries',
  '/styleguide': 'styleguide',
};

/** Where a place lives; null for `series`, which needs an id. */
export const hrefOf = (key: RouteKey): string | null =>
  Object.keys(PATHS).find((path) => PATHS[path] === key) ?? null;

export const seriesHref = (id: string): string =>
  `/series/${id.split('/').map(encodeURIComponent).join('/')}`;

const trimSlash = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

/** Null for an address that is not valid encoding, so it leads nowhere. */
function safeDecode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The place at a path, or null when there is none. */
export function matchRoute(pathname: string): Route | null {
  const path = trimSlash(pathname);
  if (Object.hasOwn(PATHS, path)) return { key: PATHS[path]! };
  const series = path.match(/^\/series\/(.+)$/);
  const id = series && safeDecode(series[1]!);
  return id ? { key: 'series', id } : null;
}

/** An Atlas view hash (`viewToHash` in ../atlas/model.ts) opens with one of its keys. */
const ATLAS_HASH = /^#(pick|group|size|sel|q)=/;
/** A Light Table hash is the focused file's name. */
const RENDER_HASH = /^#.+\.(png|jpe?g|webp|gif|svg|mp4|mov|webm)$/i;

/** Where an address from the separate apps lives now, or null when it is current. */
export function redirectFor({ pathname, search, hash }: Address): string | null {
  const path = trimSlash(pathname);
  if (path === '/pilot') return `/renders/pilot${search}${hash}`;
  if (path !== '/') return null;
  if (new URLSearchParams(search).has('pilot')) return `/renders${search}${hash}`;
  if (ATLAS_HASH.test(hash)) return `/works${search}${hash}`;
  if (RENDER_HASH.test(hash)) return `/renders${search}${hash}`;
  return null;
}

/** The in-app address a link leads to, or null when the browser should follow it itself. */
export function inAppHref(link: URL, current: URL): string | null {
  if (link.origin !== current.origin) return null;
  const { pathname, search, hash } = link;
  const moved = redirectFor(link);
  if (!moved && !matchRoute(pathname)) return null;
  // A jump within the page is the browser's: it also tells the place its hash changed.
  if (hash && pathname === current.pathname && search === current.search) return null;
  return moved ?? `${pathname}${search}${hash}`;
}
