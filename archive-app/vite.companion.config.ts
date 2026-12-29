import { defineConfig, type Plugin } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { postsServer } from './src/posts/server.ts';
import { deskServer } from './src/desk/server/plugin.ts';
import { galleriesServer } from './src/galleries/server/plugin.ts';
import { reviewServer } from './src/review/server/plugin.ts';
import { runnerServer } from './src/runner/plugin.ts';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * The runner plugin mounts itself on `vite preview`, for the static archive.
 * The companion is a dev server, so the same middleware is mounted there.
 */
function runnerOnDevServer(): Plugin {
  const { name, configurePreviewServer } = runnerServer();
  return {
    name: `${name}-dev`,
    configureServer(server) {
      if (typeof configurePreviewServer !== 'function') {
        throw new Error('runnerServer() no longer has a configurePreviewServer function to mount');
      }
      // The hook only uses `middlewares`, which both kinds of server have.
      type PreviewServer = Parameters<typeof configurePreviewServer>[0];
      return configurePreviewServer.call(this as never, server as unknown as PreviewServer);
    },
  };
}

// Sketchbook Companion — the one local app over the work (`npm run companion`;
// `npm run review` and `npm run atlas` open it at their route). Dev server
// only: this config is never built and nothing under src/app/ ships in dist/.
export default defineConfig({
  root: resolve(here, 'src/app'),
  // Not the default, which the static archive build shares.
  cacheDir: resolve(here, 'node_modules/.vite-companion'),
  plugins: [
    reviewServer(),
    postsServer(resolve(here, '..')),
    runnerOnDevServer(),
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
