#!/usr/bin/env node
import { isIP } from 'node:net';
import { parseArgs } from 'node:util';
import { runBackupCommand } from './backup/command.js';
import { ensureBackend, stopBackend } from './daemon/lifecycle.js';
import { runRestoreCommand } from './restore/command.js';
import { backendLogPath } from './daemon/ownership.js';
import { resolveDataDir } from './data-dir.js';
import { runMcpAdapter } from './mcp/adapter.js';
import { DEFAULT_PORT } from './server/config.js';
import { CommandError } from './shared/backend-request.js';
import type { BackendTarget } from './shared/backend-target.js';
import { SQLITE_LOAD_ERROR_NAME } from './shared/error-names.js';
import { version } from './version.js';

const HELP = `Blueprint ${version}

Usage: blueprint <command> [options]

Commands:
  serve                 Start Blueprint in the background and print its URL
  mcp                   Run the stdio MCP adapter that agent clients register
  stop                  Stop this data directory's backend
  backup                Take a verified live snapshot of the dataset
  restore <file>        Replace the dataset with a verified backup and stop the backend

Options:
  --data-dir <path>     Store the dataset in this directory instead of the OS default
  --file <path>         With backup, write the snapshot here instead of backups/ (must not exist)
  --port <number>       Loopback port (default ${DEFAULT_PORT}; explicit ports must be free)
  --host <address>      Loopback address to bind (default 127.0.0.1).
                        Container-only: 0.0.0.0 binds every interface and warns.
  --foreground          With serve, stay attached to the terminal (containers, debugging)
  -h, --help            Show this help
  -v, --version         Print the package version

The backend detaches and keeps running until "blueprint stop".
Logs: ${backendLogPath('<data-dir>')}
Blueprint never registers itself to start at login.
`;

// Static per-command help for these two lifecycle commands. Generated help from the
// operations table, including the agent manual line, is deferred to CLI spec #88.
const BACKUP_HELP = `Usage: blueprint backup [--data-dir <path>] [--file <path>]

Take a verified live snapshot of the dataset.

Options:
  --data-dir <path>     Store the dataset in this directory instead of the OS default
  --file <path>         Write the snapshot here instead of backups/ (must not exist)

The backend starts if needed and stops again before the command exits.
Success prints the backup envelope as JSON and exits 0; a delivered error prints JSON and exits 1.
`;

const RESTORE_HELP = `Usage: blueprint restore <file> [--data-dir <path>]

Replace the dataset with a verified backup and stop the backend.

Options:
  --data-dir <path>     Store the dataset in this directory instead of the OS default

The file is verified before anything changes, and a refused file leaves the dataset untouched.
The current dataset is saved under backups/ first, and the backend is stopped afterwards.
Success prints the restore envelope as JSON and exits 0; a delivered error prints JSON and exits 1.
`;

const COMMAND_HELP: Record<string, string> = { backup: BACKUP_HELP, restore: RESTORE_HELP };

async function main(): Promise<void> {
  let values: {
    'data-dir'?: string;
    file?: string;
    port?: string;
    host?: string;
    foreground?: boolean;
    help?: boolean;
    version?: boolean;
  };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        'data-dir': { type: 'string' },
        file: { type: 'string' },
        port: { type: 'string' },
        host: { type: 'string' },
        foreground: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    }));
  } catch (error) {
    const command = process.argv[2];
    if (command === 'backup' || command === 'restore') {
      printCommandError(error);
      return;
    }
    throw error;
  }

  if (values.version) {
    console.log(version);
    return;
  }

  const command = positionals[0];
  if (values.help) {
    console.log((command && COMMAND_HELP[command]) || HELP);
    return;
  }
  if (!command || command === 'help') {
    console.log(HELP);
    return;
  }

  if (command === 'serve' || command === '__serve') {
    const target = backendTarget(values);

    if (command === '__serve' || values.foreground) {
      // Lazy so the stdio MCP adapter never loads the backend's SQLite stack.
      const { runServer } = await import('./server/run.js');
      await runServer(target);
      return;
    }

    const { url } = await ensureBackend(target);
    console.log(`Blueprint ${version} is running at ${url}`);
    return;
  }

  if (command === 'mcp') {
    await runMcpAdapter(backendTarget(values));
    return;
  }

  if (command === 'stop') {
    const dataDir = resolveDataDir(values['data-dir']);
    const result = await stopBackend({ dataDir });
    if (result.stopped) {
      const where = result.url ? ` at ${result.url}` : '';
      console.log(`Stopped Blueprint${where} (pid ${result.pid}).`);
    } else if (result.leftAlive !== undefined) {
      console.log(
        `Removed a stale ownership record; did not stop PID ${result.leftAlive} because it no longer looks like Blueprint.`,
      );
    } else if (result.stale) {
      console.log(`Blueprint is not running for ${dataDir} (removed a stale backend record).`);
    } else {
      console.log(`Blueprint is not running for ${dataDir}.`);
    }
    return;
  }

  if (command === 'backup') {
    try {
      const envelope = await runBackupCommand({
        target: backendTarget(values),
        file: values.file,
      });
      console.log(JSON.stringify(envelope));
    } catch (error) {
      printCommandError(error);
    }
    return;
  }

  if (command === 'restore') {
    const file = positionals[1];
    if (!file) {
      printCommandError(new Error('blueprint restore requires a file path.'));
      return;
    }
    try {
      const envelope = await runRestoreCommand({ target: backendTarget(values), file });
      console.log(JSON.stringify(envelope));
    } catch (error) {
      printCommandError(error);
    }
    return;
  }

  console.error(`Unknown command "${command}".\n\n${HELP}`);
  process.exitCode = 1;
}

function printCommandError(error: unknown): void {
  console.log(
    JSON.stringify({
      error: {
        code: error instanceof CommandError ? error.code : 'VALIDATION_ERROR',
        message: error instanceof Error ? error.message : String(error),
      },
    }),
  );
  process.exitCode = 1;
}

function backendTarget(values: {
  'data-dir'?: string;
  port?: string;
  host?: string;
}): BackendTarget {
  return {
    dataDir: resolveDataDir(values['data-dir']),
    port: parsePort(values.port),
    host: parseHost(values.host),
  };
}

function parsePort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`--port must be an integer between 0 and 65535, got "${value}"`);
  }
  return port;
}

function parseHost(value: string | undefined): string | undefined {
  const host = value?.trim();
  if (value !== undefined && !host) {
    throw new Error('--host must name an interface to bind, for example 127.0.0.1');
  }
  if (host === undefined) return undefined;
  if (host === '0.0.0.0') {
    console.error(
      'Blueprint warning: --host 0.0.0.0 is intended for container use. Publish only on host loopback.',
    );
    return host;
  }
  if (isIP(host) === 4 && host.startsWith('127.')) return host;
  throw new Error(
    `--host only accepts a loopback address (127.0.0.0/8) or the container wildcard 0.0.0.0, got "${host}"`,
  );
}

main().catch((error: unknown) => {
  // Matched by name so the SQLite-owned module stays out of the MCP adapter's import graph.
  if (error instanceof Error && error.name === SQLITE_LOAD_ERROR_NAME) {
    console.error(error.message);
  } else {
    console.error(`Blueprint failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exitCode = 1;
});
