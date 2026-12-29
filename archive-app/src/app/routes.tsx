/**
 * The route table. Each place is imported only when its address is first opened. The masthead and
 * the `g` keys come from here too: a place with a `jump` letter is in both, in this order.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { hrefOf, type Route, type RouteKey } from './router.ts';

export type PlaceProps = { route: Route };

type PlaceEntry = {
  title: string;
  Place: LazyExoticComponent<ComponentType<PlaceProps>>;
  /** The letter after `g`. Pick one that no place uses as a key of its own. */
  jump?: string;
  /** The masthead entry to mark as current, for a place without one of its own. */
  within?: RouteKey;
};

export const PLACES: Record<RouteKey, PlaceEntry> = {
  desk: { title: 'Desk', jump: 'd', Place: lazy(() => import('./places/desk.tsx')) },
  renders: { title: 'Renders', jump: 'r', Place: lazy(() => import('./places/renders.tsx')) },
  pilot: { title: 'Pilot', within: 'renders', Place: lazy(() => import('./places/pilot.tsx')) },
  works: { title: 'Works', jump: 'w', Place: lazy(() => import('./places/works.tsx')) },
  series: { title: 'Series', within: 'works', Place: lazy(() => import('./places/series.tsx')) },
  posts: { title: 'Posts', jump: 'p', Place: lazy(() => import('./places/posts.tsx')) },
  galleries: { title: 'Galleries', jump: 'l', Place: lazy(() => import('./places/galleries.tsx')) },
  styleguide: { title: 'Style guide', Place: lazy(() => import('./places/styleguide.tsx')) },
};

export type NavPlace = { id: RouteKey; label: string; href: string; jump: string };

export const NAV: NavPlace[] = (Object.keys(PLACES) as RouteKey[]).flatMap((id) => {
  const { title, jump } = PLACES[id];
  const href = hrefOf(id);
  return jump && href ? [{ id, label: title, href, jump }] : [];
});

export const JUMPS: ReadonlyMap<string, string> = new Map(NAV.map((p) => [p.jump, p.href]));
