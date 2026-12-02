import { randomBytes, randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { migrationsDir } from '../paths.js';
import { createOperations } from '../operations/operations.js';
import type { Operations } from '../operations/types.js';
import type { Today } from '../shared/today.js';
import { writeVerifiedSnapshot, type SnapshotInfo } from './backup.js';
import { loadBetterSqlite3 } from './load.js';
import { runMigrations } from './migrate.js';

export interface Dataset {
  readonly path: string;
  readonly operations: Operations;
  /** Writes a verified snapshot and returns its identity and size. */
  snapshotTo(destination: string, signal?: AbortSignal): Promise<SnapshotInfo>;
  /** Checkpoints the WAL back into the dataset file, then closes it. */
  close(): void;
}

export interface OpenDatasetOptions {
  migrationsFolder?: string;
  /** The learner's local calendar day. Tests pin it; serving uses the system clock. */
  today?: Today;
}

/** Opens, migrates, and bootstraps the dataset before any read or write is served. */
export function openDataset(dbPath: string, options: OpenDatasetOptions = {}): Dataset {
  const DatabaseConstructor = loadBetterSqlite3();
  const sqlite = new DatabaseConstructor(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  try {
    runMigrations(sqlite, options.migrationsFolder ?? migrationsDir);
    bootstrap(sqlite);
    const operations = createOperations(sqlite, { today: options.today });
    let closed = false;
    return {
      path: dbPath,
      operations,
      snapshotTo: (destination, signal) => writeVerifiedSnapshot(sqlite, destination, signal),
      close() {
        if (closed) return;
        closed = true;
        closeSqlite(sqlite);
      },
    };
  } catch (error) {
    closeSqlite(sqlite);
    throw error;
  }
}

function closeSqlite(sqlite: BetterSqlite3.Database): void {
  try {
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    sqlite.close();
  }
}

/** First startup creates the singleton career direction and the dataset's identity. */
function bootstrap(sqlite: BetterSqlite3.Database): void {
  sqlite.transaction(() => {
    sqlite
      .prepare(
        "INSERT INTO career_direction (id, text, revision) VALUES ('career_direction', NULL, 1) ON CONFLICT DO NOTHING",
      )
      .run();
    sqlite
      .prepare(
        'INSERT INTO app_meta (id, dataset_id, token_key) VALUES (1, ?, ?) ON CONFLICT DO NOTHING',
      )
      .run(randomUUID(), randomBytes(32).toString('hex'));
  })();
}
