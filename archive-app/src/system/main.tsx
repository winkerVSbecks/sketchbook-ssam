import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Styleguide } from './index.ts';

// Stand-alone specimen page: `npx vite archive-app/src/system --port 5195 --strictPort`
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Styleguide />
  </StrictMode>,
);
