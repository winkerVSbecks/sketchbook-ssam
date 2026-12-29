/**
 * `GET /api/post-log`: the queue and what has gone out, for `/posts`. Reads local state files and
 * never asks Typefully, so an edit made there does not show here.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { parseSource, parseSources, type Source, type SourceData } from '../data/sources.ts';
import { joinWork } from '../data/work.ts';
import { postLog, type PostLog } from './log.ts';

const absentAs =
  <T>(value: T) =>
  (err: NodeJS.ErrnoException): T | '' =>
    // An unreadable file counts as damaged, which an empty text parses as.
    err.code === 'ENOENT' ? value : '';

export function createPostLog(outputDir: string) {
  const reviewDir = join(outputDir, '.review');
  const read = (file: string) => readFile(join(reviewDir, file), 'utf8').catch(absentAs(null));

  /** 10 MB of labels, parsed again only when the file changes. */
  let labels: { sig: string; source: Source<SourceData['labels']> } | null = null;
  async function readLabels(): Promise<Source<SourceData['labels']>> {
    const st = await stat(join(reviewDir, 'sketches.json')).catch(() => null);
    const sig = st ? `${st.mtimeMs}:${st.size}:${st.ino}` : 'missing';
    if (labels?.sig !== sig) {
      labels = { sig, source: parseSource('labels', await read('sketches.json')) };
    }
    return labels.source;
  }

  async function readAlts(): Promise<Record<string, string>> {
    try {
      const alts: unknown = JSON.parse((await read('post-alts.json')) ?? '{}');
      return typeof alts === 'object' && alts !== null ? (alts as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  return async (now = new Date()): Promise<PostLog> => {
    const [entries, labelled, alts, marks, history, queue] = await Promise.all([
      readdir(outputDir, { withFileTypes: true }),
      readLabels(),
      readAlts(),
      read('post-marks.json'),
      read('social-history.json'),
      read('social-queue.json'),
    ]);
    const names = entries.filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name);
    const sources = { ...parseSources({ marks, history, queue }), labels: labelled };
    return postLog(joinWork(sources, names, now), alts);
  };
}

export function postsServer(repoRoot: string): Plugin {
  const log = createPostLog(resolve(repoRoot, 'output'));
  return {
    name: 'posts-server',
    configureServer(server) {
      server.middlewares.use('/api/post-log', (req, res, next) => {
        if (req.method !== 'GET') return next();
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };
        log().then(
          (body) => send(200, body),
          (err) => {
            console.error(`[posts] /api/post-log: ${err}`);
            send(500, { error: String(err) });
          },
        );
      });
    },
  };
}
