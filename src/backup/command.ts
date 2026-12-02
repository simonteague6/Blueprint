import { existsSync } from 'node:fs';
import path from 'node:path';
import { ensureBackend, stopBackend } from '../daemon/lifecycle.js';
import {
  BackupEnvelopeSchema,
  ErrorEnvelopeSchema,
  type BackupEnvelope,
} from '../shared/backup.js';
import type { BackendTarget } from '../shared/backend-target.js';
import { uniqueBackupPath } from './naming.js';

/** Large datasets can take a while; a timeout only protects against a wedged backend. */
const BACKUP_TIMEOUT_MS = 5 * 60_000;

export interface BackupCommandOptions {
  target: BackendTarget;
  file?: string;
}

/**
 * Takes one verified snapshot through the backend, starting a stopped backend and
 * stopping it again so the machine ends as it started.
 */
export async function runBackupCommand(options: BackupCommandOptions): Promise<BackupEnvelope> {
  const destination = options.file
    ? resolveExplicitTarget(options.file)
    : uniqueBackupPath(path.join(options.target.dataDir, 'backups'), 'backup');

  const backend = await ensureBackend(options.target);
  try {
    const response = await fetch(`${backend.url}/api/backup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file: destination }),
      signal: AbortSignal.timeout(BACKUP_TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => null);

    const failure = ErrorEnvelopeSchema.safeParse(body);
    if (failure.success) throw new Error(failure.data.error.message);

    const envelope = BackupEnvelopeSchema.safeParse(body);
    if (!envelope.success) {
      throw new Error(
        `The backend returned an unexpected backup response (HTTP ${response.status}).`,
      );
    }
    return envelope.data;
  } finally {
    if (backend.started) await stopBackend({ dataDir: options.target.dataDir });
  }
}

function resolveExplicitTarget(file: string): string {
  const destination = path.resolve(file);
  if (existsSync(destination)) {
    throw new Error(`Backup target "${destination}" already exists; refusing to overwrite it.`);
  }
  return destination;
}
