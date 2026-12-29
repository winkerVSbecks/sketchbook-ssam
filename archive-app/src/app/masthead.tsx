import type { RouteKey } from './router.ts';

type NavItem = { href: string; label: string; keys: RouteKey[] };

/** Series has no index of its own, so it is reached from Works and Renders. */
const NAV: NavItem[] = [
  { href: '/', label: 'Desk', keys: ['desk'] },
  { href: '/renders', label: 'Renders', keys: ['renders', 'pilot'] },
  { href: '/works', label: 'Works', keys: ['works', 'series'] },
  { href: '/posts', label: 'Posts', keys: ['posts'] },
];

/**
 * Plain links, so moving between places loads a fresh page: each place keeps
 * its own global stylesheet and reads its address once, on load.
 */
export function Masthead({ current }: { current: RouteKey | null }) {
  return (
    <header
      className="masthead"
      // The places listen for keys on `window`; Enter on a link here is not theirs.
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.stopPropagation();
      }}
    >
      <a className="masthead-mark" href="/">
        Sketchbook Companion
      </a>
      <nav className="masthead-nav" aria-label="Places">
        {NAV.map(({ href, label, keys }) => (
          <a
            key={href}
            href={href}
            aria-current={current && keys.includes(current) ? 'page' : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}
