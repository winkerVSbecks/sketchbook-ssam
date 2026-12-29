/**
 * Node side of the joined model: reads the files, asks git, and keeps both until they change.
 * Read-only. A request stats a handful of files and re-reads only what is different, so the
 * 10 MB label file is parsed once per tagging run.
 */
import { execFile } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import {
  parseSource,
  SOURCE_KEYS,
  type Source,
  type SourceData,
  type SourceKey,
  type Sources,
} from '../sources.ts';
import { workStatus, type SketchFile, type Status } from '../status.ts';
import { joinWork, seriesSummary, type SeriesSummary, type Work } from '../work.ts';

const execFileAsync = promisify(execFile);

const SOURCE_PATHS: Record<SourceKey, string> = {
  archive: 'archive-app/archive.json',
  atlas: 'archive-app/atlas.json',
  insights: 'scripts/atlas/data/synthesis/insights.json',
  labels: 'output/.review/sketches.json',
  keepers: 'output/.review/keepers.json',
  batch: 'output/.review/posts.json',
  marks: 'output/.review/post-marks.json',
  history: 'output/.review/social-history.json',
  queue: 'output/.review/social-queue.json',
};

export type WorkSourceOptions = {
  repoRoot: string;
  /** media filenames in `output/` */
  listRenders: () => Promise<string[]>;
  /** runs git in the repo and gives its stdout; replaced in tests */
  git?: (args: string[]) => Promise<string>;
};

export type WorkSource = {
  status: (since: Date | null, now?: Date) => Promise<Status>;
  series: (id: string, now?: Date) => Promise<SeriesSummary | null>;
};

/** Changes whenever the file does; null when it is not there. */
async function signature(path: string): Promise<string | null> {
  const st = await stat(path).catch(() => null);
  return st && `${st.mtimeMs}:${st.size}:${st.ino}`;
}

/** Where this checkout keeps its HEAD log: `.git` is a file in a linked worktree. */
async function headLog(repoRoot: string): Promise<string> {
  const dotGit = join(repoRoot, '.git');
  const pointer = await readFile(dotGit, 'utf8').catch(() => null);
  const gitDir = pointer && /^gitdir: (.+)$/m.exec(pointer)?.[1];
  return join(gitDir ? resolve(repoRoot, gitDir) : dotGit, 'logs/HEAD');
}

/** Reads `git log --format=%x00%H --name-only`: the newest commit that touched each path. */
export function lastCommits(log: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const block of log.split('\0').slice(1)) {
    const [sha = '', ...paths] = block.split('\n').filter(Boolean);
    for (const path of paths) if (!out.has(path)) out.set(path, sha);
  }
  return out;
}

export function createWorkSource({
  repoRoot,
  listRenders,
  ...rest
}: WorkSourceOptions): WorkSource {
  const git =
    rest.git ??
    (async (args: string[]) =>
      (await execFileAsync('git', args, { cwd: repoRoot, maxBuffer: 256 * 1024 * 1024 })).stdout);

  // ---------- the joined files ----------

  type Cached = { sig: string | null; source: Source<SourceData[SourceKey]> };
  const cached = new Map<SourceKey, Cached>();
  let renders: { sig: string | null; names: string[] } | null = null;
  let joined: { sources: Sources; names: string[]; dueAt: number; work: Work } | null = null;

  async function readSource(key: SourceKey): Promise<Cached['source']> {
    const path = join(repoRoot, SOURCE_PATHS[key]);
    const sig = await signature(path);
    const known = cached.get(key);
    if (known && known.sig === sig) return known.source;
    const text = await readFile(path, 'utf8').catch((err: NodeJS.ErrnoException) =>
      // Anything but an absent file is damage, which an empty text reads as.
      err.code === 'ENOENT' ? null : '',
    );
    const source = parseSource(key, text);
    cached.set(key, { sig, source });
    return source;
  }

  /** Adding or removing a render touches the folder, so its own signature is enough. */
  async function readRenders(): Promise<string[]> {
    const sig = await signature(join(repoRoot, 'output'));
    if (!renders || renders.sig !== sig || sig === null) {
      renders = { sig, names: await listRenders().catch(() => []) };
    }
    return renders.names;
  }

  async function read(now: Date): Promise<Work> {
    const [names, ...list] = await Promise.all([readRenders(), ...SOURCE_KEYS.map(readSource)]);
    const sources = Object.fromEntries(SOURCE_KEYS.map((key, i) => [key, list[i]])) as Sources;
    const same =
      joined &&
      joined.names === names &&
      now.getTime() < joined.dueAt &&
      SOURCE_KEYS.every((key) => joined?.sources[key] === sources[key]);
    if (!joined || !same) {
      // The join also goes stale by itself, when the next post in the queue goes out.
      const due = (sources.queue.data ?? [])
        .map((q) => Date.parse(q.publishAt))
        .filter((at) => at > now.getTime());
      const work = joinWork(sources, names, now);
      joined = { sources, names, dueAt: Math.min(Infinity, ...due), work };
    }
    return joined.work;
  }

  // ---------- sketches on disk ----------

  let commits: { sig: string | null; map: Promise<Map<string, string> | null> } | null = null;
  const entryPoints = new Map<string, { sig: string | null; isSketch: boolean }>();

  /** One git call, repeated only after HEAD moves. Null when git fails. */
  async function readCommits(): Promise<Map<string, string> | null> {
    const sig = await signature(await headLog(repoRoot));
    if (!commits || sig === null || commits.sig !== sig) {
      const args = ['-c', 'core.quotepath=off', 'log', '--format=%x00%H', '--name-only'];
      const map = git([...args, '--', 'src/sketches']).then(lastCommits, () => null);
      commits = { sig, map };
      // Try again next time rather than remember a failure.
      if ((await map) === null && commits.map === map) commits = null;
      return map;
    }
    return commits.map;
  }

  /** Entry points, by the rule in `scripts/archive.ts`: outside `_test`, and calls `ssam(sketch`. */
  async function readSketchFiles(): Promise<SketchFile[] | null> {
    const [shas, entries] = await Promise.all([
      readCommits(),
      readdir(join(repoRoot, 'src/sketches'), { recursive: true, withFileTypes: true }).catch(
        () => [],
      ),
    ]);
    if (!shas) return null;
    const paths = entries
      .filter((e) => e.isFile() && e.name.endsWith('.ts'))
      .map((e) => relative(repoRoot, join(e.parentPath, e.name)).split(sep).join('/'))
      .filter((path) => !path.split('/').includes('_test'));
    const files = await Promise.all(
      paths.map(async (path): Promise<SketchFile[]> => {
        const full = join(repoRoot, path);
        const sig = await signature(full);
        let known = entryPoints.get(path);
        if (!known || known.sig !== sig) {
          const text = await readFile(full, 'utf8').catch(() => '');
          known = { sig, isSketch: /\bssam\s*\(\s*sketch\b/.test(text) };
          entryPoints.set(path, known);
        }
        const id = path.replace(/^src\//, '').replace(/\.ts$/, '');
        return known.isSketch ? [{ id, path, sha: shas.get(path) ?? null }] : [];
      }),
    );
    return files.flat().sort((a, b) => a.id.localeCompare(b.id));
  }

  return {
    async status(since, now = new Date()) {
      const [work, files] = await Promise.all([read(now), readSketchFiles()]);
      return workStatus(work, { now, since, files });
    },
    async series(id, now = new Date()) {
      return seriesSummary(await read(now), id);
    },
  };
}
