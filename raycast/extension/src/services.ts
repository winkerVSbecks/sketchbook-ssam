/**
 * State and control of the sketchbook server, through the script commands in
 * `raycast/`. No Raycast imports, so `scripts/raycast-widget-smoke.ts` can run it.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** A server `_service.sh` may have recorded. */
export type Recorded = {
  /** Name of the pid file `_service.sh` writes. */
  name: string;
  title: string;
  port: number;
};

/** One that can be started too. */
export type Service = Recorded & {
  /** The toggle script beside `_service.sh`. */
  script: string;
};

/** `external` is a server someone started elsewhere: it can be opened, not stopped. */
export type ServiceState = 'off' | 'starting' | 'running' | 'external';

export const COMPANION: Service = {
  name: 'companion',
  title: 'Companion',
  port: 5180,
  script: 'toggle-companion.sh',
};

/** The apps the Companion replaced. Nothing starts them now, but one may still be running. */
export const RETIRED: Recorded[] = [
  { name: 'archive', title: 'Archive Site', port: 4173 },
  { name: 'review', title: 'Light Table', port: 5180 },
  { name: 'atlas', title: 'Atlas', port: 5182 },
];

export type PlaceId = 'desk' | 'renders' | 'works' | 'posts' | 'galleries';

export type Place = { id: PlaceId; title: string; path: string };

/** The Companion's masthead, in its order (`archive-app/src/app/routes.tsx`). */
export const PLACES: Place[] = [
  { id: 'desk', title: 'Desk', path: '/' },
  { id: 'renders', title: 'Renders', path: '/renders' },
  { id: 'works', title: 'Works', path: '/works' },
  { id: 'posts', title: 'Posts', path: '/posts' },
  { id: 'galleries', title: 'Galleries', path: '/galleries' },
];

export const urlOf = ({ port }: Recorded, path = '/') => `http://localhost:${port}${path}`;

export const expandHome = (path: string) => path.trim().replace(/^~(?=\/|$)/, homedir());

export const isSketchbook = (repo: string) => existsSync(join(repo, 'raycast', '_service.sh'));

function isListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host: 'localhost' });
    const finish = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1000, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

/** Whether the process group `_service.sh` recorded is still alive. */
function isOurs(repo: string, name: string): boolean {
  try {
    const pgid = Number(readFileSync(join(repo, '.raycast', `${name}.pid`), 'utf8'));
    // 0 and 1 would address our own group and every process.
    if (!Number.isInteger(pgid) || pgid <= 1) return false;
    return process.kill(-pgid, 0);
  } catch {
    return false;
  }
}

export async function readState(repo: string, service: Recorded): Promise<ServiceState> {
  const listening = await isListening(service.port);
  if (isOurs(repo, service.name)) return listening ? 'running' : 'starting';
  return listening ? 'external' : 'off';
}

const inFlight = new Set<string>();

/** Runs `change` unless one is already under way for this server. Returns whether it ran anything. */
async function exclusively(name: string, change: () => Promise<boolean>): Promise<boolean> {
  if (inFlight.has(name)) return false;
  inFlight.add(name);
  try {
    return await change();
  } finally {
    inFlight.delete(name);
  }
}

/**
 * Starts a server that is off. The script is a toggle, so on an outdated row it would do the
 * opposite of its label: the state is read again first. The server opens `path` itself once ready.
 * Returns whether it was started.
 */
export const start = (repo: string, service: Service, path = '/'): Promise<boolean> =>
  exclusively(service.name, async () => {
    if ((await readState(repo, service)) !== 'off') return false;
    // BROWSER=none would keep the page from opening.
    const env = { ...process.env };
    delete env.BROWSER;
    await run(join(repo, 'raycast', service.script), [path], { env });
    return true;
  });

/** Stops a server `_service.sh` recorded, and no other. Returns whether there was one. */
export const stop = (repo: string, { name, port }: Recorded): Promise<boolean> =>
  exclusively(name, async () => {
    if (!isOurs(repo, name)) return false;
    await run(join(repo, 'raycast', '_service.sh'), [name, String(port), '--stop']);
    return true;
  });

/** What the Companion's masthead counts. Null when that number is not known. */
export type Counts = {
  /** Renders since Varun last looked at the Desk. */
  newRenders: number | null;
  /** Days that still have a post queued. */
  queueDays: number | null;
};

export const NO_COUNTS: Counts = { newRenders: null, queueDays: null };

/** The value at `keys` inside parsed JSON of any shape. */
const dig = (value: unknown, ...keys: string[]): unknown =>
  keys.reduce<unknown>(
    (at, key) =>
      typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined,
    value,
  );

const asCount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;

/**
 * Reads the counts as the masthead does (`archive-app/src/desk/api.ts`), without marking a visit.
 * They are a nicety: a server that is slow, old, broken or not the Companion just has none.
 */
export async function readCounts(service: Recorded, timeoutMs = 3000): Promise<Counts> {
  const signal = AbortSignal.timeout(timeoutMs);
  const get = async (path: string): Promise<unknown> => {
    const res = await fetch(urlOf(service, path), { signal });
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return res.json();
  };
  try {
    // Without a last visit there is nothing to count from, but the queue still has its days.
    const since = dig(await get('/api/visit').catch(() => null), 'since');
    const query = typeof since === 'string' ? `?since=${encodeURIComponent(since)}` : '';
    const status = await get(`/api/status${query}`);
    return {
      newRenders: asCount(dig(status, 'renders', 'since', 'count')),
      queueDays: asCount(dig(status, 'queue', 'daysLeft')),
    };
  } catch {
    return NO_COUNTS;
  }
}
