import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { migrationsDir } from '../paths.js';
import { loadBetterSqlite3 } from './load.js';

/** Opens the dataset, applies every registered migration, and returns the owner handle. */
export function openDatabase(dbPath: string): Database.Database {
  const DatabaseConstructor = loadBetterSqlite3();
  const sqlite = new DatabaseConstructor(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  migrate(drizzle(sqlite), { migrationsFolder: migrationsDir });
  return sqlite;
}
