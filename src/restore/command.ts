import { randomUUID } from 'node:crypto';
import { constants, copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { uniqueBackupPath } from '../backup/naming.js';
import { ensureBackend, stopBackend, type EnsuredBackend } from '../daemon/lifecycle.js';
import {
  ErrorEnvelopeSchema,
  RestoreEnvelopeSchema,
  type RestoreEnvelope,
} from '../shared/backup.js';
import type { BackendTarget } from '../shared/backend-target.js';

/** Large datasets can take a while; a timeout only protects against a wedged backend. */
const RESTORE_TIMEOUT_MS = 5 * 60_000;
const DATASET_SUFFIXES = ['', '-wal', '-shm', '-journal'] as const;

export interface RestoreCommandOptions {
  target: BackendTarget;
  file: string;
}

/**
 * Verifies the candidate in the backend, snapshots what it replaces, stops the
 * backend, then swaps the verified file into place. The backend always ends stopped.
 */
export async function runRestoreCommand(options: RestoreCommandOptions): Promise<RestoreEnvelope> {
  const { target } = options;
  const source = path.resolve(options.file);
  if (!existsSync(source)) throw new Error(`Restore source "${source}" does not exist.`);

  const dbPath = path.join(target.dataDir, 'blueprint.db');
  const datasetExisted = existsSync(dbPath);
  const dataDirExisted = existsSync(target.dataDir);
  const logsDir = path.join(target.dataDir, 'logs');
  const logsExisted = existsSync(logsDir);

  let backend: EnsuredBackend;
  try {
    backend = await ensureBackend(target);
  } catch (error) {
    if (!datasetExisted) {
      discardBootstrap(target.dataDir, dbPath, logsDir, dataDirExisted, logsExisted);
    }
    throw error;
  }

  try {
    // A pre-restore name is chosen without creating anything; the snapshot writes it.
    const preRestoreFile = datasetExisted
      ? uniqueBackupPath(path.join(target.dataDir, 'backups'), 'pre-restore')
      : null;

    const response = await fetch(`${backend.url}/api/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file: source, pre_restore_file: preRestoreFile }),
      signal: AbortSignal.timeout(RESTORE_TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => null);

    const failure = ErrorEnvelopeSchema.safeParse(body);
    if (failure.success) throw new Error(failure.data.error.message);

    const envelope = RestoreEnvelopeSchema.safeParse(body);
    if (!envelope.success) {
      throw new Error(
        `The backend returned an unexpected restore response (HTTP ${response.status}).`,
      );
    }

    await stopBackend({ dataDir: target.dataDir });
    swapDataset(source, dbPath);
    return envelope.data;
  } catch (error) {
    if (backend.started) await stopBackend({ dataDir: target.dataDir });
    if (!datasetExisted) {
      discardBootstrap(target.dataDir, dbPath, logsDir, dataDirExisted, logsExisted);
    }
    throw error;
  }
}

/** Copies beside the dataset, then renames so the dataset is never half-replaced. */
function swapDataset(source: string, dbPath: string): void {
  for (const suffix of DATASET_SUFFIXES.slice(1)) rmSync(`${dbPath}${suffix}`, { force: true });

  const temporary = `${dbPath}.restore-${process.pid}-${randomUUID()}`;
  try {
    copyFileSync(source, temporary, constants.COPYFILE_EXCL);
    renameSync(temporary, dbPath);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Removes the empty dataset and directory scaffolding an auto-start created for verification. */
function discardBootstrap(
  dataDir: string,
  dbPath: string,
  logsDir: string,
  dataDirExisted: boolean,
  logsExisted: boolean,
): void {
  for (const suffix of DATASET_SUFFIXES) rmSync(`${dbPath}${suffix}`, { force: true });
  if (!logsExisted) rmSync(logsDir, { recursive: true, force: true });
  if (!dataDirExisted) rmSync(dataDir, { recursive: true, force: true });
}
