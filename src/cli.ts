#!/usr/bin/env node
import { isIP } from 'node:net';
import { parseArgs } from 'node:util';
import { runBackupCommand } from './backup/command.js';
import { runDomainCommand } from './cli/commands.js';
import { RefusalError, messageOf, UsageError } from './cli/errors.js';
import { helpText, topLevelHelp } from './cli/help.js';
import { ensureBackend, stopBackend } from './daemon/lifecycle.js';
import { resolveDataDir } from './data-dir.js';
import { commandUsageText } from './generated/help.js';
import { AGENT_MANUAL } from './generated/agent-manual.js';
import { runMcpAdapter } from './mcp/adapter.js';
import { runRestoreCommand } from './restore/command.js';
import { CommandError } from './shared/backend-request.js';
import type { BackendTarget } from './shared/backend-target.js';
import { SQLITE_LOAD_ERROR_NAME } from './shared/error-names.js';
import { version, withVersion } from './version.js';

interface GlobalOptions {
  'data-dir'?: string;
  port?: string;
  host?: string;
  foreground?: boolean;
  help?: boolean;
  version?: boolean;
  skill?: boolean;
}

async function main(): Promise<void> {
  const { options, rest } = parseGlobalOptions(process.argv.slice(2));

  if (options.version) {
    console.log(version);
    return;
  }

  if (options.skill) {
    process.stdout.write(withVersion(AGENT_MANUAL));
    return;
  }

  const command = rest[0];
  if (!command || command === 'help') {
    console.log(topLevelHelp);
    return;
  }

  if (options.help) {
    console.log(helpText(rest));
    return;
  }

  if (command === 'serve' || command === '__serve') {
    expectNoExtraArgs(command, rest);
    const target = backendTarget(options);

    if (command === '__serve' || options.foreground) {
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
    expectNoExtraArgs(command, rest);
    await runMcpAdapter(backendTarget(options));
    return;
  }

  if (command === 'stop') {
    expectNoExtraArgs(command, rest);
    const dataDir = resolveDataDir(options['data-dir']);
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
    const parsed = parseBackupArgs(rest.slice(1));
    try {
      const envelope = await runBackupCommand({
        target: backendTarget(options),
        file: parsed.values.file,
      });
      console.log(JSON.stringify(envelope));
    } catch (error) {
      printCommandError(error);
    }
    return;
  }

  if (command === 'restore') {
    const parsed = parseRestoreArgs(rest.slice(1));
    try {
      const envelope = await runRestoreCommand({
        target: backendTarget(options),
        file: parsed.positionals[0]!,
      });
      console.log(JSON.stringify(envelope));
    } catch (error) {
      printCommandError(error);
    }
    return;
  }

  process.exitCode = await runDomainCommand(rest, backendTarget(options));
}

/** Backup and restore print delivered errors as JSON, unlike domain command refusals. */
function printCommandError(error: unknown): void {
  console.log(
    JSON.stringify({
      error: {
        code: error instanceof CommandError ? error.code : 'VALIDATION_ERROR',
        message: messageOf(error),
      },
    }),
  );
  process.exitCode = 1;
}

function parseBackupArgs(args: readonly string[]): {
  values: { file?: string };
  positionals: string[];
} {
  try {
    const parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: { file: { type: 'string' } },
    });
    if (parsed.positionals.length > 0) {
      throw new UsageError(
        `backup takes a snapshot of the data directory and no positional arguments.`,
      );
    }
    return parsed;
  } catch (error) {
    throw usageWithHelp(error, 'backup');
  }
}

function parseRestoreArgs(args: readonly string[]): { positionals: string[] } {
  try {
    const parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {},
    });
    if (parsed.positionals.length !== 1) {
      throw new UsageError('restore needs one file path.');
    }
    return parsed;
  } catch (error) {
    throw usageWithHelp(error, 'restore');
  }
}

function usageWithHelp(error: unknown, command: 'backup' | 'restore'): UsageError {
  if (error instanceof UsageError) {
    return new UsageError(`${error.message}\n\n${commandUsageText[command]}`);
  }
  return new UsageError(`${messageOf(error)}\n\n${commandUsageText[command]}`);
}

/** Pulls the binary-wide options out of argv so command parsers see only their own flags. */
function parseGlobalOptions(argv: readonly string[]): {
  options: GlobalOptions;
  rest: string[];
} {
  const options: GlobalOptions = {};
  const rest: string[] = [];

  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]!;
    if (token === '--') {
      rest.push(...argv.slice(index + 1));
      break;
    }
    if (token === '-h') {
      options.help = true;
      continue;
    }
    if (token === '-v') {
      options.version = true;
      continue;
    }
    if (!token.startsWith('--')) {
      rest.push(token);
      continue;
    }

    const equals = token.indexOf('=');
    const name = equals === -1 ? token.slice(2) : token.slice(2, equals);
    const inline = equals === -1 ? undefined : token.slice(equals + 1);

    if (name === 'help' || name === 'version' || name === 'foreground' || name === 'skill') {
      if (inline !== undefined) throw new UsageError(`--${name} does not take a value.`);
      if (name === 'help') options.help = true;
      else if (name === 'version') options.version = true;
      else if (name === 'skill') options.skill = true;
      else options.foreground = true;
      continue;
    }

    if (name === 'data-dir' || name === 'port' || name === 'host') {
      const value = inline ?? argv[++index];
      if (value === undefined) throw new UsageError(`--${name} needs a value.`);
      options[name] = value;
      continue;
    }

    rest.push(token);
  }

  return { options, rest };
}

function expectNoExtraArgs(command: string, rest: readonly string[]): void {
  if (rest.length > 1) throw new UsageError(`${command} takes no additional arguments.`);
}

function backendTarget(options: GlobalOptions): BackendTarget {
  return {
    dataDir: resolveDataDir(options['data-dir']),
    port: parsePort(options.port),
    host: parseHost(options.host),
  };
}

function parsePort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new UsageError(`--port must be an integer between 0 and 65535, got "${value}"`);
  }
  return port;
}

function parseHost(value: string | undefined): string | undefined {
  const host = value?.trim();
  if (value !== undefined && !host) {
    throw new UsageError('--host must name an interface to bind, for example 127.0.0.1');
  }
  if (host === undefined) return undefined;
  if (host === '0.0.0.0') {
    console.error(
      'Blueprint warning: --host 0.0.0.0 is intended for container use. Publish only on host loopback.',
    );
    return host;
  }
  if (isIP(host) === 4 && host.startsWith('127.')) return host;
  throw new UsageError(
    `--host only accepts a loopback address (127.0.0.0/8) or the container wildcard 0.0.0.0, got "${host}"`,
  );
}

main().catch((error: unknown) => {
  if (error instanceof UsageError) {
    console.error(withVersion(error.message));
    console.error('Run "blueprint --help" for the command list.');
    process.exitCode = 2;
    return;
  }
  if (error instanceof RefusalError) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  // Matched by name so the SQLite-owned module stays out of the MCP adapter's import graph.
  if (error instanceof Error && error.name === SQLITE_LOAD_ERROR_NAME) {
    console.error(error.message);
  } else {
    console.error(`Blueprint failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exitCode = 1;
});
