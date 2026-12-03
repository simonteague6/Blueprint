import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { packageRoot } from '../paths.js';
import type { BackendTarget } from '../shared/backend-target.js';
import { sleep } from '../shared/sleep.js';
import {
  backendLogPath,
  inspectOwnership,
  isProcessAlive,
  ownershipPath,
  probeStatus,
  readOwnership,
  removeOwnership,
  removeUnreadableOwnership,
  statusMatchesOwner,
  urlForPort,
  type OwnershipState,
} from './ownership.js';
import { isBlueprintProcess } from './process-identity.js';

const cliEntry = path.join(packageRoot, 'dist', 'cli.js');
const START_TIMEOUT_MS = 30_000;

export interface EnsuredBackend {
  url: string;
  /** True only when this call spawned the process that now owns the data directory. */
  started: boolean;
}

/**
 * Ensures one backend owns the data directory and returns its URL.
 * Starts a detached backend when none is healthy, otherwise reuses the running one.
 */
export async function ensureBackend(options: BackendTarget): Promise<EnsuredBackend> {
  const { dataDir, port, host } = options;
  mkdirSync(dataDir, { recursive: true });

  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const state = await inspectOwnership(dataDir);
    const url = runningUrl(state);
    if (url) return { url, started: false };
    // None or stale: our child will take over the claim.
    if (state.kind === 'none' || state.kind === 'stale') break;
    // Another start is in flight; give it a chance to become ready.
    await sleep(100);
  }

  if (Date.now() >= deadline) {
    const state = await inspectOwnership(dataDir);
    const url = runningUrl(state);
    if (url) return { url, started: false };
    if (state.kind === 'starting') {
      throw new Error(
        `A Blueprint process (pid ${state.owner.pid}) already owns ${dataDir} but is not responding. ` +
          `Run "blueprint stop" or see ${backendLogPath(dataDir)}.`,
      );
    }
  }

  return await spawnDetachedBackend(dataDir, port, host);
}

async function spawnDetachedBackend(
  dataDir: string,
  port: number | undefined,
  host: string | undefined,
): Promise<EnsuredBackend> {
  const logFile = backendLogPath(dataDir);
  mkdirSync(path.dirname(logFile), { recursive: true });

  const args = [cliEntry, '__serve', '--data-dir', dataDir];
  if (port !== undefined) args.push('--port', String(port));
  if (host !== undefined) args.push('--host', host);

  const log = openSync(logFile, 'a');
  let child;
  try {
    child = spawn(process.execPath, args, {
      detached: true,
      stdio: ['ignore', log, log],
      windowsHide: true,
      env: { ...process.env, BLUEPRINT_DETACHED: '1' },
    });
  } finally {
    closeSync(log);
  }

  let spawnError: Error | undefined;
  let exitCode: number | null | undefined;
  child.once('error', (error) => {
    spawnError = error;
  });
  child.once('exit', (code) => {
    exitCode = code;
  });
  child.unref();

  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const state = await inspectOwnership(dataDir);
    const url = runningUrl(state);
    if (url) return { url, started: ownsProcess(state, child.pid) };
    if (spawnError) throw new Error(`Could not start the Blueprint backend: ${spawnError.message}`);
    if (exitCode !== undefined) {
      // A concurrent start may have won ownership while our child exited.
      const current = await inspectOwnership(dataDir);
      const url = runningUrl(current);
      if (url) return { url, started: ownsProcess(current, child.pid) };
      throw new Error(
        `Blueprint backend exited during startup (code ${exitCode}).\n${logTail(logFile)}`,
      );
    }
    await sleep(100);
  }

  stopFailedStart(child.pid);
  throw new Error(`Blueprint backend did not become ready.\n${logTail(logFile)}`);
}

/** True when the confirmed running owner is the child this call spawned. */
function ownsProcess(state: OwnershipState, pid: number | undefined): boolean {
  return state.kind === 'running' && state.owner.pid === pid;
}

/** The URL of a confirmed running owner, once its port is known. */
function runningUrl(state: OwnershipState): string | undefined {
  return state.kind === 'running' && state.owner.port !== null
    ? urlForPort(state.owner.port)
    : undefined;
}

function stopFailedStart(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // The process is already gone.
  }
}

export interface StopResult {
  stopped: boolean;
  stale: boolean;
  pid?: number;
  url?: string;
  /** A recorded PID that was left alone because it no longer looks like Blueprint. */
  leftAlive?: number;
}

/** Explicitly stops the dataset's owner. Safe to call when nothing runs. */
export async function stopBackend(options: { dataDir: string }): Promise<StopResult> {
  const { dataDir } = options;
  if (!existsSync(ownershipPath(dataDir))) return { stopped: false, stale: false };

  const owner = readOwnership(dataDir);
  if (!owner) {
    removeUnreadableOwnership(dataDir);
    return { stopped: false, stale: true };
  }

  const status = owner.port === null ? null : await probeStatus(owner.port);
  if (status && !statusMatchesOwner(status, owner, dataDir)) {
    // The port answers as another backend; never kill the stranger named by a stale record.
    removeOwnership(dataDir, owner.instance);
    return { stopped: false, stale: true };
  }

  if (!isProcessAlive(owner.pid)) {
    removeOwnership(dataDir, owner.instance);
    return { stopped: false, stale: true };
  }

  if (!status && !(await isBlueprintProcess(owner.pid, dataDir))) {
    // The record's PID may have been recycled; the URL is silent and the command line
    // does not identify this backend, so leave the process alone.
    removeOwnership(dataDir, owner.instance);
    return { stopped: false, stale: true, leftAlive: owner.pid };
  }

  await terminate(owner.pid, owner.detached);
  removeOwnership(dataDir, owner.instance);
  return {
    stopped: true,
    stale: false,
    pid: owner.pid,
    ...(owner.port === null ? {} : { url: urlForPort(owner.port) }),
  };
}

async function terminate(pid: number, detached: boolean): Promise<void> {
  if (process.platform === 'win32') {
    await taskkill(pid);
  } else {
    signal(pid, detached, 'SIGTERM');
  }

  if (await waitForExit(pid, 5_000)) return;

  if (process.platform === 'win32') {
    await taskkill(pid);
  } else {
    signal(pid, detached, 'SIGKILL');
  }
  await waitForExit(pid, 2_000);
}

function signal(pid: number, group: boolean, name: NodeJS.Signals): void {
  try {
    process.kill(group ? -pid : pid, name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    // Not a group leader (or already gone); try the process itself.
    try {
      process.kill(pid, name);
    } catch {
      // Already gone.
    }
  }
}

function taskkill(pid: number): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', () => resolve());
    child.once('exit', () => resolve());
  });
}

async function waitForExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await sleep(50);
  }
  return !isProcessAlive(pid);
}

function logTail(logFile: string): string {
  try {
    const text = readFileSync(logFile, 'utf8').trim();
    return text.slice(-4_000) || '(the backend wrote no log output)';
  } catch {
    return '(the backend wrote no log output)';
  }
}
