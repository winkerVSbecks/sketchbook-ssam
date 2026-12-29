/** Moving between places without loading a new page. */
import { useCallback, useEffect, useState } from 'react';
import { matchRoute, redirectFor, type Route } from './router.ts';

type Location = {
  route: Route | null;
  /** Counts the moves, so an address opened again from the app opens afresh. */
  move: number;
};

const sameRoute = (a: Route | null, b: Route | null) => a?.key === b?.key && a?.id === b?.id;

export function useNavigation(): Location & { navigate: (href: string) => void } {
  const [at, setAt] = useState<Location>(() => ({
    route: matchRoute(window.location.pathname),
    move: 0,
  }));

  // Back and forward. Within one place the address is the place's own business.
  useEffect(() => {
    const onPop = () => {
      const route = matchRoute(window.location.pathname);
      setAt((from) => (sameRoute(from.route, route) ? from : { ...from, route }));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((href: string) => {
    const url = new URL(href, window.location.href);
    const to = redirectFor(url) ?? `${url.pathname}${url.search}${url.hash}`;
    const { pathname, search, hash } = window.location;
    if (to !== `${pathname}${search}${hash}`) window.history.pushState(null, '', to);
    const route = matchRoute(window.location.pathname);
    setAt(({ move }) => ({ route, move: move + 1 }));
  }, []);

  return { ...at, navigate };
}
