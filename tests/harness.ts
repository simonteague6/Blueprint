import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cliPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.js');

export interface ServeProcess {
  /** Loopback URL printed by the CLI. */
  readonly url: string;
  readonly dataDir: string;
  readonly dbPath: string;
  /** Everything the process wrote to stdout or stderr so far. */
  output(): string;
  fetch(pathname: string, init?: RequestInit): Promise<Response>;
  stop(): Promise<void>;
}

export interface ServeOptions {
  dataDir?: string;
  port?: number;
}

/** Starts the real CLI as a child process and waits for its printed URL. */
export async function startServe(options: ServeOptions = {}): Promise<ServeProcess> {
  if (!existsSync(cliPath)) {
    throw new Error(`Missing ${cliPath}. Run "npm run build" before the process tests.`);
  }
  const dataDir = options.dataDir ?? (await mkdtemp(path.join(os.tmpdir(), 'blueprint-test-')));
  const port = options.port ?? 0;
  const child = spawn(
    process.execPath,
    [cliPath, 'serve', '--data-dir', dataDir, '--port', String(port)],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let output = '';
  let exited = false;
  const exitPromise = new Promise<number | null>((resolve) => {
    child.once('exit', (code) => {
      exited = true;
      resolve(code);
    });
  });
  child.stdout?.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    output += String(chunk);
  });

  const url = await waitForUrl(
    () => output,
    () => exited,
    exitPromise,
    child,
  );

  return {
    url,
    dataDir,
    dbPath: path.join(dataDir, 'blueprint.db'),
    output: () => output,
    fetch: (pathname, init) => fetch(new URL(pathname, url), init),
    stop: async () => {
      if (!exited) {
        child.kill('SIGTERM');
        const timeout = setTimeout(() => child.kill('SIGKILL'), 5_000);
        await exitPromise;
        clearTimeout(timeout);
      }
    },
  };
}

async function waitForUrl(
  output: () => string,
  exited: () => boolean,
  exitPromise: Promise<number | null>,
  child: ChildProcess,
): Promise<string> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const match = output().match(/http:\/\/127\.0\.0\.1:\d+/);
    if (match) return match[0];
    if (exited()) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  child.kill('SIGKILL');
  await exitPromise;
  throw new Error(`blueprint serve did not print a URL. Output:\n${output()}`);
}
