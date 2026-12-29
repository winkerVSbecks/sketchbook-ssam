/**
 * Serves the app for an address that cannot be decoded, such as `/series/%E0%A4%A`. Vite answers
 * those with a bare 404; the app has a page of its own for an address that leads nowhere.
 */
import type { Plugin } from 'vite';

const decodes = (path: string): boolean => {
  try {
    // The result is used on purpose: Vite bundles its config, and drops a bare `decodeURI(path)`.
    return decodeURI(path) !== '';
  } catch {
    return false;
  }
};

export function badAddressServer(): Plugin {
  return {
    name: 'bad-address-server',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const isPage = req.method === 'GET' && req.headers.accept?.includes('text/html');
        if (isPage && req.url && !decodes(req.url)) {
          req.url = '/';
          req.originalUrl = '/';
        }
        next();
      });
    },
  };
}
