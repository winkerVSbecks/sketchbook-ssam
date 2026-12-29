/**
 * Dev-server routes for the Galleries place:
 *
 *   GET  /api/galleries  — the file, and what each path stands for
 *   POST /api/galleries  — one `Change`; answers with the file as it is afterwards
 *
 * Both answer 409 with a plain `error` when the file cannot be used or the change was refused.
 */
import type { IncomingMessage } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { ChangeError, parseChange } from '../model.ts';
import { createGalleriesStore } from './store.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  // Whole chunks: an emoji can be split between two of them.
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export function galleriesServer(): Plugin {
  const store = createGalleriesStore(repoRoot);
  return {
    name: 'galleries-server',
    configureServer(server) {
      server.middlewares.use('/api/galleries', (req, res) => {
        const send = (data: unknown, status: number) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(data));
        };
        const handle = async () => {
          if (req.method !== 'GET' && req.method !== 'POST') {
            return send({ error: 'Use GET or POST.' }, 405);
          }
          const reply =
            req.method === 'GET'
              ? await store.read()
              : await store.change(parseChange(JSON.parse(await readBody(req))));
          send(reply, reply.error === undefined ? 200 : 409);
        };
        handle().catch((err: unknown) => {
          const refused = err instanceof ChangeError || err instanceof SyntaxError;
          if (!refused) console.error('[galleries]', err);
          send({ error: err instanceof Error ? err.message : String(err) }, refused ? 400 : 500);
        });
      });
    },
  };
}
