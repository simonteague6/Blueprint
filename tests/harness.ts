import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDataset, type Dataset } from '../src/db/database.js';
import type { Operations } from '../src/operations/types.js';
import type { Today } from '../src/shared/today.js';

export const cliPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'dist',
  'cli.js',
);

export interface CliResult {
  code: number | null;
  stdout: string;
  stderr: string;
  output: string;
}

export interface CliOptions {
  timeoutMs?: number;
  /** Node flags inserted before the CLI entry, for loader-based isolation checks. */
  nodeArgs?: string[];
  /** Written to the child's stdin, then stdin closes; omit to leave stdin empty. */
  input?: string;
}

/** Runs the installed CLI to completion and captures everything it printed. */
export async function runCli(args: string[], options: CliOptions = {}): Promise<CliResult> {
  if (!existsSync(cliPath)) {
    throw new Error(`Missing ${cliPath}. Run "npm run build" before the process tests.`);
  }
  const child = spawn(process.execPath, [...(options.nodeArgs ?? []), cliPath, ...args], {
    stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  });
  if (options.input !== undefined) child.stdin?.end(options.input);
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });

  return await new Promise<CliResult>((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(
        new Error(`blueprint ${args.join(' ')} did not exit in time. Output:\n${stdout}${stderr}`),
      );
    }, options.timeoutMs ?? 30_000);
    timeout.unref();
    child.once('error', reject);
    child.once('exit', (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr, output: stdout + stderr });
    });
  });
}

export interface TestDataset {
  readonly dir: string;
  readonly dbPath: string;
  readonly operations: Operations;
  /** Closes the dataset so a test can reopen the same file. */
  close(): void;
  /** Closes the dataset and deletes its temp directory. */
  remove(): void;
}

/** Opens the real dataset lifecycle against a fresh file in a temp directory. */
export function openTestDataset(
  options: { dir?: string; migrationsFolder?: string; today?: Today } = {},
): TestDataset {
  const dir = options.dir ?? mkdtempSync(path.join(os.tmpdir(), 'blueprint-dataset-'));
  const dbPath = path.join(dir, 'blueprint.db');
  let dataset: Dataset | undefined = openDataset(dbPath, {
    migrationsFolder: options.migrationsFolder,
    today: options.today,
  });

  return {
    dir,
    dbPath,
    get operations() {
      if (!dataset) throw new Error('The dataset is closed.');
      return dataset.operations;
    },
    close: () => {
      dataset?.close();
      dataset = undefined;
    },
    remove: () => {
      dataset?.close();
      dataset = undefined;
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export interface ServeProcess {
  /** Loopback URL printed by the CLI. */
  readonly url: string;
  readonly dataDir: string;
  readonly dbPath: string;
  /** Everything the CLI wrote to stdout or stderr. */
  output(): string;
  fetch(pathname: string, init?: RequestInit): Promise<Response>;
  /** Runs `blueprint stop` for this dataset. Idempotent. */
  stop(): Promise<CliResult>;
}

export interface ServeOptions {
  dataDir?: string;
  port?: number;
  host?: string;
}

/** Starts the real CLI against its own data dir and waits for the command to finish. */
export async function startServe(options: ServeOptions = {}): Promise<ServeProcess> {
  const dataDir = options.dataDir ?? (await mkdtemp(path.join(os.tmpdir(), 'blueprint-test-')));
  const args = ['serve', '--data-dir', dataDir];
  if (options.port !== undefined) args.push('--port', String(options.port));
  if (options.host !== undefined) args.push('--host', options.host);

  const result = await runCli(args, { timeoutMs: 45_000 });
  const url = result.output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  if (result.code !== 0 || !url) {
    await runCli(['stop', '--data-dir', dataDir], { timeoutMs: 15_000 }).catch(() => undefined);
    throw new Error(
      `blueprint serve failed (exit ${result.code}) for ${dataDir}:\n${result.output}`,
    );
  }

  return {
    url,
    dataDir,
    dbPath: path.join(dataDir, 'blueprint.db'),
    output: () => result.output,
    fetch: (pathname, init) =>
      fetch(new URL(pathname, url), { signal: AbortSignal.timeout(5_000), ...init }),
    stop: () => runCli(['stop', '--data-dir', dataDir], { timeoutMs: 20_000 }),
  };
}

export interface FakeBackend {
  readonly url: string;
  stop(): Promise<void>;
}

const fakeBackendPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'fake-backend.mjs',
);

/** Starts the fixture that owns a data dir but serves only what a test scripts. */
export async function startFakeBackend(
  dataDir: string,
  backendVersion: string,
  mode?: 'stall',
): Promise<FakeBackend> {
  const child = spawn(
    process.execPath,
    [fakeBackendPath, dataDir, backendVersion, ...(mode === undefined ? [] : [mode])],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let output = '';
  let errors = '';
  child.stdout?.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    errors += String(chunk);
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const url = await waitFor(
    () => output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0],
    `fake backend did not report a URL:\n${output}${errors}`,
    10_000,
  );
  return {
    url,
    stop: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      await exited;
    },
  };
}

export interface ForegroundProcess {
  readonly url: string;
  readonly dataDir: string;
  readonly child: ChildProcess;
  output(): string;
  fetch(pathname: string, init?: RequestInit): Promise<Response>;
  stop(): Promise<number | null>;
}

/** Runs `blueprint serve --foreground` attached, as a container or a terminal would. */
export async function startForeground(options: ServeOptions = {}): Promise<ForegroundProcess> {
  const dataDir = options.dataDir ?? (await mkdtemp(path.join(os.tmpdir(), 'blueprint-test-')));
  const args = ['serve', '--foreground', '--data-dir', dataDir];
  if (options.port !== undefined) args.push('--port', String(options.port));
  if (options.host !== undefined) args.push('--host', options.host);
  const child = spawn(process.execPath, [cliPath, ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    output += String(chunk);
  });

  const url = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`blueprint serve --foreground did not print a URL:\n${output}`));
    }, 20_000);
    timeout.unref();
    const poll = setInterval(() => {
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) {
        clearInterval(poll);
        clearTimeout(timeout);
        resolve(match[0]);
      }
    }, 50);
    child.once('exit', (code) => {
      clearInterval(poll);
      clearTimeout(timeout);
      reject(new Error(`foreground backend exited early (${code}):\n${output}`));
    });
  });

  return {
    url,
    dataDir,
    child,
    output: () => output,
    fetch: (pathname, init) =>
      fetch(new URL(pathname, url), { signal: AbortSignal.timeout(5_000), ...init }),
    stop: () =>
      new Promise<number | null>((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve(child.exitCode);
        child.once('exit', (code) => resolve(code));
        child.kill('SIGINT');
      }),
  };
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function waitFor<T>(
  probe: () => T | undefined,
  message: string,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = probe();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
}
