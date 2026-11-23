import { spawn } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { describe, expect, it } from 'vite-plus/test';
import { isBlueprintProcess } from '../src/daemon/process-identity.js';
import { isAlive, startServe } from './harness.js';

describe.skipIf(process.platform === 'win32')('process identity', () => {
  it('recognises a real backend and rejects this test process and an unrelated one', async () => {
    expect(await isBlueprintProcess(process.pid, process.cwd())).toBe(false);

    const stranger = spawn('sleep', ['60']);
    try {
      expect(await isBlueprintProcess(stranger.pid!, process.cwd())).toBe(false);
    } finally {
      stranger.kill('SIGKILL');
    }

    const served = await startServe({ port: 0 });
    try {
      const owner = JSON.parse(await readFile(`${served.dataDir}/backend.json`, 'utf8')) as {
        pid: number;
      };

      expect(await isBlueprintProcess(owner.pid, served.dataDir)).toBe(true);
      // The same live process does not look like the backend for another dataset.
      expect(await isBlueprintProcess(owner.pid, `${served.dataDir}-other`)).toBe(false);
      expect(isAlive(owner.pid)).toBe(true);
    } finally {
      await served.stop();
      await rm(served.dataDir, { recursive: true, force: true });
    }
  });
});
