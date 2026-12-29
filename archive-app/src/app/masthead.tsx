import { useLiveCounts } from '../desk/live-counts.ts';
import { Button, Masthead as Band } from '../system/index.ts';
import type { RouteKey } from './router.ts';
import { NAV, PLACES } from './routes.tsx';

export type MastheadProps = {
  current: RouteKey | null;
  onSearch: () => void;
  onKeys: () => void;
};

/** The band every place shares. Its links are routed by the app, like any other link. */
export function Masthead({ current, onSearch, onKeys }: MastheadProps) {
  const counts = useLiveCounts();
  return (
    <div
      className="masthead sys-on-tube"
      // The places listen for keys on `window`; these two press what is focused here.
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
      }}
    >
      <Band
        wordmark="Sketchbook"
        places={NAV}
        current={(current && PLACES[current].within) ?? current ?? undefined}
        counts={counts}
      />
      <div className="masthead-tools">
        <Button title="Search everything (/ or ⌘K)" onClick={onSearch}>
          Search
        </Button>
        <Button aria-label="Keys (?)" onClick={onKeys}>
          ?
        </Button>
      </div>
    </div>
  );
}
