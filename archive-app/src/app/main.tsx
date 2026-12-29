import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { redirectFor } from './router.ts';
import { Shell } from './shell.tsx';
import './app.css';

// Before anything renders: the places read the address as they load.
const moved = redirectFor(window.location);
if (moved) window.history.replaceState(null, '', moved);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Shell />
  </StrictMode>,
);
