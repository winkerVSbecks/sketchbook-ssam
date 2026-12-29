import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Masthead } from './masthead.tsx';
import { matchRoute, redirectFor } from './router.ts';
import { PLACES } from './routes.tsx';
import './app.css';

// Before anything renders: the places read the address as they load.
const moved = redirectFor(window.location);
if (moved) window.history.replaceState(null, '', moved);

const route = matchRoute(window.location.pathname);
const entry = route && PLACES[route.key];
const Place = entry && lazy(entry.load);
document.title = `${entry?.title ?? 'Not found'} · Sketchbook`;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="companion">
      <Masthead current={route?.key ?? null} />
      <div className="place">
        {route && Place ? (
          <Suspense>
            <Place route={route} />
          </Suspense>
        ) : (
          <main className="placeholder">
            <h1>Nothing here</h1>
            <p>{window.location.pathname} is not a place in the companion.</p>
          </main>
        )}
      </div>
    </div>
  </StrictMode>,
);
