/**
 * State and control of the sketchbook servers, through the script commands in
 * `raycast/`. No Raycast imports, so `scripts/raycast-widget-smoke.ts` can run it.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type Service = {
  /** Name of the pid file `_service.sh` writes. */
  name: string;
  title: string;
  port: number;
  /** The toggle script beside `_service.sh`. */
  script: string;
};

/** `external` is a server someone started elsewhere: it can be opened, not stopped. */
export type ServiceState = 'off' | 'starting' | 'running' | 'external';

export const SERVICES: Service[] = [
  { name: 'archive', title: 'Archive Site', port: 4173, script: 'toggle-archive-site.sh' },
  { name: 'review', title: 'Light Table', port: 5180, script: 'toggle-light-table.sh' },
  { name: 'atlas', title: 'Atlas', port: 5182, script: 'toggle-atlas.sh' },
];

export const serviceUrl = ({ port }: Service) => `http://localhost:${port}/`;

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

export async function readState(repo: string, service: Service): Promise<ServiceState> {
  const listening = await isListening(service.port);
  if (isOurs(repo, service.name)) return listening ? 'running' : 'starting';
  return listening ? 'external' : 'off';
}

const inFlight = new Set<string>();

/**
 * Starts or stops a service. The scripts are toggles, so a click on an outdated
 * row would do the opposite of its label: read the state again first, and never
 * run two at once. Returns whether anything was run.
 */
export async function setPower(
  repo: string,
  service: Service,
  power: 'on' | 'off',
  { openWhenReady = false } = {},
): Promise<boolean> {
  if (inFlight.has(service.name)) return false;
  inFlight.add(service.name);
  try {
    const state = await readState(repo, service);
    const applies = power === 'on' ? state === 'off' : state === 'running' || state === 'starting';
    if (!applies) return false;

    // The servers open the browser themselves once ready, unless BROWSER=none.
    const env = { ...process.env };
    if (openWhenReady) delete env.BROWSER;
    else env.BROWSER = 'none';
    await run(join(repo, 'raycast', service.script), [], { env });
    return true;
  } finally {
    inFlight.delete(service.name);
  }
}
