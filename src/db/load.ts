import { createRequire } from 'node:module';
import type BetterSqlite3 from 'better-sqlite3';
import { SQLITE_LOAD_ERROR_NAME } from '../shared/error-names.js';

export class SqliteLoadError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = SQLITE_LOAD_ERROR_NAME;
  }
}

export function sqliteLoadFailureMessage(
  error: unknown,
  info = { platform: process.platform, arch: process.arch, node: process.version },
): string {
  const detail = error instanceof Error ? error.message : String(error);
  return [
    `Blueprint could not load its SQLite driver for this platform (Node ${info.node}, ${info.platform}-${info.arch}).`,
    'The packaged prebuilt binary was not found. This usually means an unsupported platform/architecture or a corrupted install.',
    'Try: `npm rebuild better-sqlite3` (requires a C++ toolchain), or reinstall Blueprint with a supported Node LTS (22, 24 or 26) on Linux/macOS/Windows x64 or arm64.',
    `Details: ${detail}`,
  ].join(' ');
}

export function loadBetterSqlite3(
  loader: () => unknown = () => createRequire(import.meta.url)('better-sqlite3'),
): typeof BetterSqlite3 {
  try {
    return loader() as typeof BetterSqlite3;
  } catch (error) {
    throw new SqliteLoadError(sqliteLoadFailureMessage(error), { cause: error });
  }
}
