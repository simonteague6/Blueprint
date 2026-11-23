import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  startForeground,
  startServe,
  type ForegroundProcess,
  type ServeProcess,
} from './harness.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function statusHost(process: ServeProcess | ForegroundProcess): Promise<string> {
  const response = await process.fetch('/api/status');
  expect(response.status).toBe(200);
  return ((await response.json()) as { host: string }).host;
}

async function track(process: ServeProcess | ForegroundProcess): Promise<void> {
  cleanups.push(async () => {
    await process.stop();
    await rm(process.dataDir, { recursive: true, force: true });
  });
}

describe('bind host', () => {
  it('defaults to loopback', async () => {
    const served = await startServe({ port: 0 });
    await track(served);

    expect(await statusHost(served)).toBe('127.0.0.1');
  });

  it('binds all interfaces in the foreground with --host 0.0.0.0', async () => {
    const foreground = await startForeground({ port: 0, host: '0.0.0.0' });
    await track(foreground);

    expect(await statusHost(foreground)).toBe('0.0.0.0');
    expect((await foreground.fetch('/')).status).toBe(200);
  });

  it('forwards --host to the detached backend', async () => {
    const served = await startServe({ port: 0, host: '0.0.0.0' });
    await track(served);

    expect(await statusHost(served)).toBe('0.0.0.0');
  });
});
