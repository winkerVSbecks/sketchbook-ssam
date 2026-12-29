/**
 * The route table. Each place is imported only when its address is opened: the
 * Light Table and Atlas stylesheets both style `:root`, `.app` and `.bar`, so
 * they must never be on the same page.
 */
import type { ComponentType } from 'react';
import type { Route, RouteKey } from './router.ts';

export type PlaceProps = { route: Route };
type PlaceEntry = { title: string; load: () => Promise<{ default: ComponentType<PlaceProps> }> };

export const PLACES: Record<RouteKey, PlaceEntry> = {
  desk: { title: 'Desk', load: () => import('./places/desk.tsx') },
  renders: { title: 'Renders', load: () => import('./places/renders.tsx') },
  pilot: { title: 'Pilot', load: () => import('./places/renders.tsx') },
  works: { title: 'Works', load: () => import('./places/works.tsx') },
  series: { title: 'Series', load: () => import('./places/series.tsx') },
  posts: { title: 'Posts', load: () => import('./places/posts.tsx') },
};
