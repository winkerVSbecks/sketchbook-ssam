/**
 * Addresses of the companion: which place a path shows, and where the old
 * Light Table and Atlas addresses now live. Pure, so it can be tested in Node.
 */
export type RouteKey = 'desk' | 'renders' | 'pilot' | 'works' | 'series' | 'posts';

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
};

const trimSlash = (pathname: string) => pathname.replace(/\/+$/, '') || '/';

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The place at a path, or null when there is none. */
export function matchRoute(pathname: string): Route | null {
  const path = trimSlash(pathname);
  if (Object.hasOwn(PATHS, path)) return { key: PATHS[path]! };
  const series = path.match(/^\/series\/(.+)$/);
  return series ? { key: 'series', id: safeDecode(series[1]!) } : null;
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
