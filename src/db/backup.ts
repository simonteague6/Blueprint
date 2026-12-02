import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';
import { loadBetterSqlite3 } from './load.js';

const LEDGER_TABLE = '__drizzle_migrations';

export interface DatabaseIdentity {
  datasetId: string;
  schemaVersion: number;
}

export interface SnapshotInfo extends DatabaseIdentity {
  bytes: number;
}

/**
 * Writes a consistent snapshot beside the destination, verifies it read-only, then
 * renames it into place. A failed or interrupted snapshot never leaves a file at
 * the destination, and its temporary file is deleted.
 */
export async function writeVerifiedSnapshot(
  sqlite: BetterSqlite3.Database,
  destination: string,
  signal?: AbortSignal,
): Promise<SnapshotInfo> {
  mkdirSync(path.dirname(destination), { recursive: true });
  refuseExistingTarget(destination);

  const temporary = `${destination}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await sqlite.backup(temporary, {
      progress: () => {
        throwIfInterrupted(signal);
        return 100;
      },
    });
    throwIfInterrupted(signal);
    checkpointSnapshot(temporary);

    const identity = verifyDatabaseFile(temporary);
    // A read-only WAL open recreates empty sidecars; the snapshot is one file.
    removeSidecars(temporary);
    throwIfInterrupted(signal);
    refuseExistingTarget(destination);

    renameSync(temporary, destination);
    return { ...identity, bytes: statSync(destination).size };
  } catch (error) {
    removeSnapshotFiles(temporary);
    throw error;
  }
}

/** Folds any WAL sidecars back into the snapshot and leaves it as one portable file. */
function checkpointSnapshot(file: string): void {
  const DatabaseConstructor = loadBetterSqlite3();
  const sqlite = new DatabaseConstructor(file);
  try {
    sqlite.pragma('journal_mode = DELETE');
  } finally {
    sqlite.close();
  }
}

function removeSnapshotFiles(file: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(`${file}${suffix}`, { force: true });
  }
}

function removeSidecars(file: string): void {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    rmSync(`${file}${suffix}`, { force: true });
  }
}

export interface VerifyDatabaseOptions {
  /** Refuse a ledger written after this bundled migration timestamp. */
  newestBundledMigration?: number;
}

/** Opens a candidate read-only and confirms it is an intact Blueprint database. */
export function verifyDatabaseFile(
  file: string,
  options: VerifyDatabaseOptions = {},
): DatabaseIdentity {
  const DatabaseConstructor = loadBetterSqlite3();
  let sqlite: BetterSqlite3.Database;
  try {
    sqlite = new DatabaseConstructor(file, { readonly: true, fileMustExist: true });
  } catch (error) {
    throw new Error(`"${file}" is not a readable SQLite database: ${messageOf(error)}`);
  }

  try {
    let integrity: unknown;
    try {
      integrity = sqlite.pragma('integrity_check', { simple: true });
    } catch (error) {
      if ((error as { code?: unknown }).code === 'SQLITE_NOTADB') {
        throw new Error(`"${file}" is not a readable SQLite database: ${messageOf(error)}`);
      }
      throw new Error(`"${file}" failed its integrity check: ${messageOf(error)}`);
    }
    if (integrity !== 'ok') {
      throw new Error(`"${file}" failed its integrity check: ${String(integrity)}`);
    }

    let meta: { dataset_id?: unknown; token_key?: unknown } | undefined;
    try {
      meta = sqlite.prepare('SELECT dataset_id, token_key FROM app_meta WHERE id = 1').get() as
        | { dataset_id?: unknown; token_key?: unknown }
        | undefined;
    } catch {
      meta = undefined;
    }
    if (
      !meta ||
      typeof meta.dataset_id !== 'string' ||
      meta.dataset_id.length === 0 ||
      typeof meta.token_key !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(meta.token_key)
    ) {
      throw new Error(
        `"${file}" is not a Blueprint backup: it carries no complete dataset identity.`,
      );
    }

    const newestApplied = readNewestAppliedMigration(sqlite);
    if (
      options.newestBundledMigration !== undefined &&
      newestApplied !== undefined &&
      newestApplied > options.newestBundledMigration
    ) {
      throw new Error(
        `"${file}" was created by a newer version of Blueprint. Update Blueprint before restoring it.`,
      );
    }

    return { datasetId: meta.dataset_id, schemaVersion: readSchemaVersion(sqlite) };
  } finally {
    sqlite.close();
  }
}

/** The number of migrations in the file's ledger; zero when the ledger is absent. */
export function readSchemaVersion(sqlite: BetterSqlite3.Database): number {
  if (!hasLedger(sqlite)) return 0;
  const row = sqlite.prepare(`SELECT count(*) AS count FROM "${LEDGER_TABLE}"`).get() as {
    count: number;
  };
  return Number(row.count);
}

/** The newest applied migration's journal timestamp, or undefined without a ledger. */
function readNewestAppliedMigration(sqlite: BetterSqlite3.Database): number | undefined {
  if (!hasLedger(sqlite)) return undefined;
  const row = sqlite.prepare(`SELECT max(created_at) AS newest FROM "${LEDGER_TABLE}"`).get() as {
    newest: number | string | null;
  };
  return row.newest == null ? undefined : Number(row.newest);
}

function hasLedger(sqlite: BetterSqlite3.Database): boolean {
  return Boolean(
    sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(LEDGER_TABLE),
  );
}

function refuseExistingTarget(destination: string): void {
  if (existsSync(destination)) {
    throw new Error(`Backup target "${destination}" already exists; refusing to overwrite it.`);
  }
}

function throwIfInterrupted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  throw new Error('The backup was interrupted before it could be verified; no backup was kept.');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
