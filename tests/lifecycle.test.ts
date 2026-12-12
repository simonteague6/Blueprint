import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { DEFAULT_HOST, listenWithFallback } from '../src/server/run.js';
import {
  isAlive,
  runCli,
  startForeground,
  startServe,
  waitFor,
  type ServeProcess,
} from './harness.js';

interface OwnershipRecord {
  instance: string;
  pid: number;
  port: number | null;
  startedAt: string;
  version: string;
  dataDir: string;
  detached: boolean;
}

function readOwnership(dataDir: string): OwnershipRecord {
  return JSON.parse(readFileSync(path.join(dataDir, 'backend.json'), 'utf8')) as OwnershipRecord;
}

function writeOwnership(dataDir: string, record: OwnershipRecord): void {
  writeFileSync(path.join(dataDir, 'backend.json'), JSON.stringify(record) + '\n');
}

/** A port that was just free, so a health probe refuses immediately. */
async function closedPort(): Promise<number> {
  const squatter = await occupy(0);
  const { port } = squatter;
  await close(squatter.server);
  return port;
}

function ownershipExists(dataDir: string): boolean {
  return existsSync(path.join(dataDir, 'backend.json'));
}

function urlFrom(output: string): string | undefined {
  return output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
}

function occupy(port: number): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address ? address.port : port });
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('daemon lifecycle', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function serve(options: Parameters<typeof startServe>[0] = {}): Promise<ServeProcess> {
    const process = await startServe(options);
    cleanups.push(async () => {
      await process.stop();
      await rm(process.dataDir, { recursive: true, force: true });
    });
    return process;
  }

  async function temporaryDataDir(): Promise<string> {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-lifecycle-'));
    cleanups.push(async () => {
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    });
    return dataDir;
  }

  it('leaves the backend running after the command exits, with logs in the data directory', async () => {
    const served = await serve({ port: 0 });

    const status = await served.fetch('/api/status');
    expect(status.status).toBe(200);
    const body = (await status.json()) as { pid: number; instance: string };
    expect(body.pid).toBeGreaterThan(0);

    const ownership = readOwnership(served.dataDir);
    expect(ownership).toMatchObject({
      pid: body.pid,
      instance: body.instance,
      dataDir: served.dataDir,
      detached: true,
    });
    expect(ownership.port).toBe(Number(new URL(served.url).port));
    expect(Date.parse(ownership.startedAt)).not.toBeNaN();

    const logFile = path.join(served.dataDir, 'logs', 'backend.log');
    const log = await waitFor(() => {
      const text = readFileSync(logFile, 'utf8');
      return text.includes(served.url) ? text : undefined;
    }, `Expected ${logFile} to record the backend URL`);
    expect(log).toContain('Blueprint');
  });

  it('reuses a running backend instead of creating a second owner', async () => {
    const first = await serve({ port: 0 });
    const before = (await (await first.fetch('/api/status')).json()) as {
      pid: number;
      instance: string;
    };

    const second = await startServe({ dataDir: first.dataDir });
    cleanups.push(async () => {
      await second.stop();
    });

    expect(second.url).toBe(first.url);
    expect(second.output()).toContain(first.url);

    const after = (await (await first.fetch('/api/status')).json()) as {
      pid: number;
      instance: string;
    };
    expect(after).toEqual(before);
    expect(readOwnership(first.dataDir).instance).toBe(before.instance);
  });

  it('stops explicitly, is a clean no-op afterwards, and refuses requests promptly', async () => {
    const served = await serve({ port: 0 });
    const owner = readOwnership(served.dataDir);

    const stopped = await served.stop();
    expect(stopped.code).toBe(0);
    expect(stopped.output).toContain('Stopped Blueprint');

    await waitFor(
      () => (!isAlive(owner.pid) ? true : undefined),
      `Expected backend pid ${owner.pid} to exit`,
    );
    expect(ownershipExists(served.dataDir)).toBe(false);

    const again = await served.stop();
    expect(again.code).toBe(0);
    expect(again.output).toContain('not running');

    const startedAt = Date.now();
    await expect(served.fetch('/api/status')).rejects.toThrow();
    expect(Date.now() - startedAt).toBeLessThan(2_000);
  });

  it('stops only the selected dataset', async () => {
    const first = await serve({ port: 0 });
    const second = await serve({ port: 0 });
    const secondOwner = readOwnership(second.dataDir);

    await first.stop();

    expect((await second.fetch('/api/status')).status).toBe(200);
    expect(readOwnership(second.dataDir)).toMatchObject({
      pid: secondOwner.pid,
      instance: secondOwner.instance,
    });
  });

  it('converges concurrent starts on exactly one owner', async () => {
    const dataDir = await temporaryDataDir();

    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        runCli(['serve', '--data-dir', dataDir, '--port', '0'], { timeoutMs: 20_000 }),
      ),
    );

    for (const result of results) {
      expect(result.code, result.output).toBe(0);
      expect(urlFrom(result.output), result.output).toBeDefined();
    }

    const urls = new Set(results.map((result) => urlFrom(result.output)));
    expect(urls.size).toBe(1);

    const owner = readOwnership(dataDir);
    const status = (await (
      await fetch(`${urlFrom(results[0].output)}/api/status`, {
        signal: AbortSignal.timeout(5_000),
      })
    ).json()) as { pid: number; instance: string };
    expect(status).toMatchObject({ pid: owner.pid, instance: owner.instance });

    await sleep(300);
    expect(readOwnership(dataDir).instance).toBe(owner.instance);
  });

  it('recovers a stale record left by a crashed owner', async () => {
    const first = await serve({ port: 0 });
    const stale = readOwnership(first.dataDir);

    try {
      process.kill(-stale.pid, 'SIGKILL');
    } catch {
      process.kill(stale.pid, 'SIGKILL');
    }
    await waitFor(
      () => (!isAlive(stale.pid) ? true : undefined),
      `Expected crashed owner ${stale.pid} to exit`,
    );
    expect(ownershipExists(first.dataDir)).toBe(true);

    const restarted = await startServe({ dataDir: first.dataDir });
    cleanups.push(async () => {
      await restarted.stop();
    });

    const current = readOwnership(first.dataDir);
    expect(current.instance).not.toBe(stale.instance);
    expect(current.pid).not.toBe(stale.pid);
    expect((await restarted.fetch('/api/status')).status).toBe(200);
  });

  it('treats a crashed owner as a clean stop no-op', async () => {
    const served = await serve({ port: 0 });
    const owner = readOwnership(served.dataDir);

    try {
      process.kill(-owner.pid, 'SIGKILL');
    } catch {
      process.kill(owner.pid, 'SIGKILL');
    }
    await waitFor(
      () => (!isAlive(owner.pid) ? true : undefined),
      `Expected crashed owner ${owner.pid} to exit`,
    );

    const stopped = await served.stop();
    expect(stopped.code).toBe(0);
    expect(stopped.output).toContain('not running');
    expect(ownershipExists(served.dataDir)).toBe(false);
  });

  it.skipIf(process.platform === 'win32')(
    'leaves an unrelated process alone when a stale record names its PID',
    async () => {
      const dataDir = await temporaryDataDir();
      const stranger = spawn('sleep', ['60']);
      const pid = stranger.pid!;
      cleanups.push(async () => {
        stranger.kill('SIGKILL');
      });

      writeOwnership(dataDir, {
        instance: 'stale-instance',
        pid,
        port: await closedPort(),
        startedAt: new Date().toISOString(),
        version: '0.0.0',
        dataDir,
        detached: true,
      });

      const result = await runCli(['stop', '--data-dir', dataDir], { timeoutMs: 20_000 });

      expect(result.code, result.output).toBe(0);
      expect(result.output).toContain(`did not stop PID ${pid}`);
      expect(result.output).toMatch(/no longer looks like Blueprint/i);
      expect(isAlive(pid)).toBe(true);
      expect(ownershipExists(dataDir)).toBe(false);
    },
  );

  it('stops the recorded owner when its URL is silent but its command line still matches', async () => {
    const served = await serve({ port: 0 });
    const owner = readOwnership(served.dataDir);
    writeOwnership(served.dataDir, { ...owner, port: await closedPort() });

    const result = await served.stop();

    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain(`Stopped Blueprint`);
    await waitFor(
      () => (!isAlive(owner.pid) ? true : undefined),
      `Expected backend pid ${owner.pid} to exit`,
    );
    expect(ownershipExists(served.dataDir)).toBe(false);
  });

  it('picks a free port when the default port is occupied', async () => {
    const squatter = await occupy(0);
    cleanups.push(() => close(squatter.server));

    const { server, address } = await listenWithFallback(
      () => new Response('ok'),
      undefined,
      DEFAULT_HOST,
      squatter.port,
    );
    cleanups.push(() => close(server));

    expect(address.port).not.toBe(squatter.port);
    expect(await (await fetch(`http://${DEFAULT_HOST}:${address.port}`)).text()).toBe('ok');
  });

  it('fails clearly when an explicit port is occupied', async () => {
    const squatter = await occupy(0);
    const dataDir = await temporaryDataDir();
    try {
      const result = await runCli(
        ['serve', '--data-dir', dataDir, '--port', String(squatter.port)],
        { timeoutMs: 20_000 },
      );
      expect(result.code).toBe(1);
      expect(result.output).toContain(String(squatter.port));
      expect(result.output).toMatch(/already in use/i);
      expect(ownershipExists(dataDir)).toBe(false);
    } finally {
      await close(squatter.server);
    }
  });

  it('runs independent backends for different data directories on the default port', async () => {
    const first = await serve();
    const second = await serve();

    expect(first.url).not.toBe(second.url);
    expect((await first.fetch('/api/status')).status).toBe(200);
    expect((await second.fetch('/api/status')).status).toBe(200);

    await first.stop();
    expect((await second.fetch('/api/status')).status).toBe(200);
  });

  it('keeps serving after the browser-facing response completes', async () => {
    const served = await serve({ port: 0 });

    const page = await served.fetch('/');
    expect(page.status).toBe(200);
    await page.text();

    const later = await served.fetch('/api/status');
    expect(later.status).toBe(200);
  });

  it('runs attached in the foreground until interrupted', async () => {
    const foreground = await startForeground({ port: 0 });
    cleanups.push(async () => {
      await foreground.stop();
      await rm(foreground.dataDir, { recursive: true, force: true });
    });

    expect(readOwnership(foreground.dataDir)).toMatchObject({
      pid: foreground.child.pid,
      detached: false,
    });
    expect((await foreground.fetch('/api/status')).status).toBe(200);

    const code = await foreground.stop();
    expect(code).toBe(0);
    expect(ownershipExists(foreground.dataDir)).toBe(false);
  });
});
