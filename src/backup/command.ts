import { existsSync } from 'node:fs';
import path from 'node:path';
import { ensureBackend, stopBackend } from '../daemon/lifecycle.js';
import { requestBackend } from '../shared/backend-request.js';
import { BackupEnvelopeSchema, type BackupEnvelope } from '../shared/backup.js';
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
    return await requestBackend(
      `${backend.url}/api/backup`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ file: destination }),
        signal: AbortSignal.timeout(BACKUP_TIMEOUT_MS),
      },
      BackupEnvelopeSchema,
      'backup',
    );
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
