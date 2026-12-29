import { defineConfig } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { badAddressServer } from './src/app/server.ts';
import { postsServer } from './src/posts/server.ts';
import { deskServer } from './src/desk/server/plugin.ts';
import { galleriesServer } from './src/galleries/server/plugin.ts';
import { reviewServer } from './src/review/server/plugin.ts';
import { runnerServer } from './src/runner/plugin.ts';

const here = dirname(fileURLToPath(import.meta.url));

// Sketchbook Companion — the one local app over the work (`npm run companion`;
// `npm run review` and `npm run atlas` open it at their route). Dev server
// only: this config is never built.
export default defineConfig({
  root: resolve(here, 'src/app'),
  cacheDir: resolve(here, 'node_modules/.vite-companion'),
  plugins: [
    // First: the others read the address too.
    badAddressServer(),
    reviewServer(),
    postsServer(resolve(here, '..')),
    runnerServer(),
    deskServer(),
    galleriesServer(resolve(here, '..')),
  ],
  server: {
    // 5173 = sketch runner, 5181 = Intent daemon. Strict, so a second start
    // fails loudly instead of leaving two companions on two ports.
    port: 5180,
    strictPort: true,
    fs: {
      // atlas.json and the places live outside the vite root.
      allow: [resolve(here, '..')],
    },
  },
});
