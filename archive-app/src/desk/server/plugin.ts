/**
 * Node side of the Desk, a Vite dev-server plugin:
 *
 *   GET  /api/visit — { since } as the Desk would show it now; records nothing
 *   POST /api/visit — the same, and records that the Desk was seen
 *
 * The time lives in <repo>/output/.review/desk-visit.json. Nothing else is written.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { parseVisit, visitAt, type Visit } from '../visit.ts';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const visitPath = resolve(repoRoot, 'output/.review/desk-visit.json');

const readVisit = async (path: string): Promise<Visit> =>
  parseVisit(await readFile(path, 'utf8').catch(() => null));

/** The tail of the writes so far, so two tabs opening at once take turns. */
let writes: Promise<unknown> = Promise.resolve();

export const peekVisit = async (path: string, now: Date): Promise<Visit> =>
  visitAt(await readVisit(path), now);

export function recordVisit(path: string, now: Date): Promise<Visit> {
  const turn = writes.then(async () => {
    const visit = await peekVisit(path, now);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(`${path}.tmp`, JSON.stringify(visit, null, 2));
    await rename(`${path}.tmp`, path);
    return visit;
  });
  writes = turn.catch(() => {});
  return turn;
}

export function deskServer(): Plugin {
  return {
    name: 'desk-server',
    configureServer(server) {
      server.middlewares.use('/api/visit', (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'GET' && req.method !== 'POST') {
          send(405, { error: 'GET or POST' });
          return;
        }
        const answer = req.method === 'POST' ? recordVisit : peekVisit;
        answer(visitPath, new Date()).then(
          ({ since }) => send(200, { since }),
          (err) => {
            console.error(`[desk] /api/visit: ${err}`);
            send(500, { error: String(err) });
          },
        );
      });
    },
  };
}
