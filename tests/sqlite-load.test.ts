import { describe, expect, it } from 'vite-plus/test';
import { loadBetterSqlite3, SqliteLoadError } from '../src/db/load.js';
import { SQLITE_LOAD_ERROR_NAME } from '../src/shared/error-names.js';

describe('loading the SQLite driver', () => {
  it('returns the loader result when the native addon loads', () => {
    const fakeDriver = { name: 'better-sqlite3' };
    expect(loadBetterSqlite3(() => fakeDriver)).toBe(fakeDriver);
  });

  it('explains how to recover when the native addon is missing', () => {
    const cause = new Error(
      "Cannot find module '/pkg/node_modules/better-sqlite3/build/Release/better_sqlite3.node'",
    );

    let caught: unknown;
    try {
      loadBetterSqlite3(() => {
        throw cause;
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(SqliteLoadError);
    expect((caught as Error).name).toBe(SQLITE_LOAD_ERROR_NAME);
    const message = (caught as Error).message;
    expect(message).toContain('Blueprint could not load its SQLite driver');
    expect(message).toContain(`${process.platform}-${process.arch}`);
    expect(message).toContain('npm rebuild better-sqlite3');
    expect(message).toContain('Cannot find module');
    expect((caught as Error).cause).toBe(cause);
  });
});
