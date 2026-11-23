import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { StatusSchema, type Status } from '../shared/status.js';

/**
 * Per-dataset files:
 *
 *   <dataDir>/backend.json       single-owner claim and ownership record
 *   <dataDir>/logs/backend.log   stdout/stderr of the detached backend
 *
 * `backend.json` is written with O_EXCL to claim ownership and rewritten
 * atomically once the backend is listening. It is never trusted on its own:
 * callers confirm the record against GET /api/status before reusing it.
 */
export interface Ownership {
  instance: string;
  pid: number;
  /** Null while the owner is starting, before the OS-assigned port is known. */
  port: number | null;
  startedAt: string;
  version: string;
  dataDir: string;
  /** The backend is a detached process-group leader, so stop may signal the group. */
  detached: boolean;
}

export type OwnershipState =
  | { kind: 'none' }
  | { kind: 'stale'; owner: Ownership | null }
  | { kind: 'starting'; owner: Ownership }
  | { kind: 'running'; owner: Ownership; status: Status };

export function ownershipPath(dataDir: string): string {
  return path.join(dataDir, 'backend.json');
}

export function backendLogPath(dataDir: string): string {
  return path.join(dataDir, 'logs', 'backend.log');
}

export function urlForPort(port: number): string {
  return `http://127.0.0.1:${port}`;
}

/** True only when a status response still describes the same owner and dataset. */
export function statusMatchesOwner(status: Status, owner: Ownership, dataDir: string): boolean {
  return (
    status.instance === owner.instance &&
    status.pid === owner.pid &&
    path.resolve(status.dataDir) === path.resolve(dataDir)
  );
}

export function readOwnership(dataDir: string): Ownership | null {
  try {
    const raw = JSON.parse(readFileSync(ownershipPath(dataDir), 'utf8')) as Partial<Ownership>;
    if (
      typeof raw.instance !== 'string' ||
      typeof raw.pid !== 'number' ||
      (raw.port !== null && typeof raw.port !== 'number') ||
      typeof raw.startedAt !== 'string' ||
      typeof raw.version !== 'string' ||
      typeof raw.dataDir !== 'string' ||
      typeof raw.detached !== 'boolean'
    ) {
      return null;
    }
    return raw as Ownership;
  } catch {
    return null;
  }
}

export function tryClaimOwnership(dataDir: string, owner: Ownership): boolean {
  mkdirSync(dataDir, { recursive: true });
  try {
    writeFileSync(ownershipPath(dataDir), JSON.stringify(owner) + '\n', { flag: 'wx' });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  }
}

/** Atomically replaces the ownership record; readers see the old or the new file. */
export function writeOwnership(dataDir: string, owner: Ownership): void {
  const target = ownershipPath(dataDir);
  const temporary = `${target}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(owner) + '\n');
  renameSync(temporary, target);
}

/** Removes the record, but only if it still describes `instance` when given. */
export function removeOwnership(dataDir: string, instance?: string): void {
  try {
    if (instance !== undefined && readOwnership(dataDir)?.instance !== instance) return;
    unlinkSync(ownershipPath(dataDir));
  } catch {
    // Already gone.
  }
}

/** Removes an unreadable record left by an interrupted writer. */
export function removeUnreadableOwnership(dataDir: string): void {
  try {
    unlinkSync(ownershipPath(dataDir));
  } catch {
    // Already gone.
  }
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Bounded health identity probe. A stopped or hung backend returns null quickly. */
export async function probeStatus(port: number, timeoutMs = 750): Promise<Status | null> {
  try {
    const response = await fetch(`${urlForPort(port)}/api/status`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    const parsed = StatusSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function inspectOwnership(dataDir: string): Promise<OwnershipState> {
  if (!existsSync(ownershipPath(dataDir))) return { kind: 'none' };

  const owner = readOwnership(dataDir);
  if (!owner) return { kind: 'stale', owner: null };

  if (owner.port !== null) {
    const status = await probeStatus(owner.port);
    if (status && statusMatchesOwner(status, owner, dataDir)) {
      return { kind: 'running', owner, status };
    }
    // The port answers as some other backend (or dataset); this record no longer owns it.
    if (status) return { kind: 'stale', owner };
  }

  return isProcessAlive(owner.pid) ? { kind: 'starting', owner } : { kind: 'stale', owner };
}
