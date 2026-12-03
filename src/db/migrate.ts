import { readFileSync } from 'node:fs';
import path from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';

export const LEDGER_TABLE = '__drizzle_migrations';

export class MigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

interface Journal {
  entries: Array<{ idx: number; when: number; tag: string }>;
}

interface AppliedMigration {
  hash: string;
  created_at: number | string | null;
}

/** The newest bundled migration's journal timestamp, or undefined when none exists. */
export function newestBundledMigration(migrationsFolder: string): number | undefined {
  return readMigrationFiles({ migrationsFolder }).at(-1)?.folderMillis;
}

/**
 * Applies bundled migrations in journal order, each script and its ledger row in
 * their own transaction. Never edits an applied ledger row and never repairs.
 */
export function runMigrations(sqlite: BetterSqlite3.Database, migrationsFolder: string): void {
  const migrations = readMigrationFiles({ migrationsFolder });
  const tags = migrationTags(migrationsFolder);
  sqlite.exec(`CREATE TABLE IF NOT EXISTS "${LEDGER_TABLE}" (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    hash text NOT NULL,
    created_at numeric
  )`);

  const applied = sqlite
    .prepare(`SELECT hash, created_at FROM "${LEDGER_TABLE}" ORDER BY created_at ASC`)
    .all() as AppliedMigration[];
  const newestApplied = applied.at(-1)?.created_at;
  const newestBundled = migrations.at(-1)?.folderMillis;
  if (newestApplied != null && newestBundled != null && Number(newestApplied) > newestBundled) {
    throw new MigrationError(
      'This database was created by a newer version of Blueprint. Update Blueprint before opening it; this version will not guess at the plan.',
    );
  }

  const appliedAt = new Set(applied.map((row) => Number(row.created_at)));
  for (const migration of migrations) {
    if (appliedAt.has(migration.folderMillis)) continue;

    const tag = tags.get(migration.folderMillis) ?? String(migration.folderMillis);
    try {
      sqlite.transaction(() => {
        for (const statement of migration.sql) sqlite.exec(statement);
        sqlite
          .prepare(`INSERT INTO "${LEDGER_TABLE}" (hash, created_at) VALUES (?, ?)`)
          .run(migration.hash, migration.folderMillis);
      })();
    } catch (error) {
      throw new MigrationError(
        `Migration ${tag}.sql failed: ${messageOf(error)}. The database was left at its last successfully applied version.`,
        { cause: error },
      );
    }
  }
}

function migrationTags(migrationsFolder: string): Map<number, string> {
  const journal = JSON.parse(
    readFileSync(path.join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as Journal;
  return new Map(journal.entries.map((entry) => [entry.when, entry.tag]));
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
