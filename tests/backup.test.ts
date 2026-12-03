import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  cliPath,
  isAlive,
  openTestDataset,
  runCli,
  startServe,
  waitFor,
  type ServeProcess,
} from './harness.js';
import { startMcp, toolEnvelope, type McpClient } from './mcp-client.js';

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  .version as string;

interface BackupEnvelope {
  file: string;
  bytes: number;
  dataset_id: string;
  app_version: string;
  schema_version: number;
  verified: boolean;
}

const ENVELOPE_FIELDS = [
  'app_version',
  'bytes',
  'dataset_id',
  'file',
  'schema_version',
  'verified',
];

function backupEnvelope(result: Awaited<ReturnType<typeof runCli>>): BackupEnvelope {
  expect(result.code, result.output).toBe(0);
  expect(result.stderr).toBe('');
  const parsed = JSON.parse(result.stdout) as BackupEnvelope;
  expect(Object.keys(parsed).sort()).toEqual(ENVELOPE_FIELDS);
  return parsed;
}

function errorEnvelope(result: Awaited<ReturnType<typeof runCli>>): {
  code: string;
  message: string;
} {
  expect(result.code, result.output).toBe(1);
  expect(result.stderr).toBe('');
  const parsed = JSON.parse(result.stdout) as { error: { code: string; message: string } };
  expect(parsed.error.code).toBe('VALIDATION_ERROR');
  return parsed.error;
}

function localStamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** Watches closely for the snapshot's temporary file so the kill lands mid-run. */
async function waitForTemporarySnapshot(directory: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(directory) && readdirSync(directory).some((name) => name.includes('.tmp-'))) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Expected a temporary snapshot in ${directory}`);
}

function readIdentity(file: string): { datasetId: string; schemaVersion: number } {
  const sqlite = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const meta = sqlite.prepare('SELECT dataset_id FROM app_meta WHERE id = 1').get() as {
      dataset_id: string;
    };
    const ledger = sqlite.prepare('SELECT count(*) AS count FROM "__drizzle_migrations"').get() as {
      count: number;
    };
    return { datasetId: meta.dataset_id, schemaVersion: ledger.count };
  } finally {
    sqlite.close();
  }
}

describe('blueprint backup', () => {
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

  async function temporaryDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    return dir;
  }

  async function servedLargeDataset(prefix: string): Promise<ServeProcess> {
    const dataDir = await temporaryDir(prefix);
    const dataset = openTestDataset({ dir: dataDir });
    dataset.close();

    const sqlite = new Database(path.join(dataDir, 'blueprint.db'));
    try {
      sqlite.exec('CREATE TABLE padding (data BLOB)');
      sqlite.prepare('INSERT INTO padding (data) VALUES (zeroblob(?))').run(256 * 1024 * 1024);
    } finally {
      sqlite.close();
    }

    return await serve({ dataDir, port: 0 });
  }

  it('takes a live verified snapshot without interrupting a connected client', async () => {
    const served = await serve({ port: 0 });
    let client: McpClient | undefined;
    cleanups.push(async () => {
      client?.kill();
      await client?.waitForExit(5_000).catch(() => undefined);
    });
    client = startMcp(served.dataDir);
    await client.initialize();
    const before = toolEnvelope(await client.callTool('get_overview'));
    expect(before.isError).toBe(false);

    const current = toolEnvelope(await client.callTool('get_career_direction'));
    const token = (current.envelope as { read_token: string }).read_token;
    const write = await client.callTool('apply_changes', {
      read_tokens: [token],
      changes: [{ op: 'set_career_direction', data: { text: 'Back up the live write.' } }],
    });
    expect(toolEnvelope(write).envelope).toMatchObject({ applied: true });

    const result = await runCli(['backup', '--data-dir', served.dataDir]);
    const envelope = backupEnvelope(result);

    expect(path.isAbsolute(envelope.file)).toBe(true);
    expect(path.dirname(envelope.file)).toBe(path.join(served.dataDir, 'backups'));
    expect(path.basename(envelope.file)).toMatch(/^backup-\d{8}-\d{6}\.db$/);
    expect(envelope.bytes).toBe(statSync(envelope.file).size);
    expect(envelope.bytes).toBeGreaterThan(0);
    expect(envelope.app_version).toBe(packageVersion);
    expect(envelope.verified).toBe(true);

    const identity = readIdentity(envelope.file);
    expect(envelope.dataset_id).toBe(identity.datasetId);
    expect(envelope.schema_version).toBe(identity.schemaVersion);
    expect(envelope.schema_version).toBeGreaterThan(0);

    const snapshot = new Database(envelope.file, { readonly: true, fileMustExist: true });
    try {
      expect(
        snapshot.prepare("SELECT text FROM career_direction WHERE id = 'career_direction'").get(),
      ).toEqual({ text: 'Back up the live write.' });
    } finally {
      snapshot.close();
    }
    expect(readdirSync(path.join(served.dataDir, 'backups'))).toEqual([
      path.basename(envelope.file),
    ]);

    expect(existsSync(path.join(served.dataDir, 'backend.json'))).toBe(true);
    const after = await client.callTool('get_overview');
    expect(toolEnvelope(after).isError).toBe(false);
    expect((await served.fetch('/api/overview')).status).toBe(200);
  });

  it('starts a backend when none runs and stops it again before exiting', async () => {
    const dataDir = await temporaryDir('blueprint-backup-');

    const result = await runCli(['backup', '--data-dir', dataDir]);
    const envelope = backupEnvelope(result);

    expect(envelope.file.startsWith(dataDir + path.sep)).toBe(true);
    expect(existsSync(path.join(dataDir, 'blueprint.db'))).toBe(true);
    expect(existsSync(path.join(dataDir, 'backend.json'))).toBe(false);

    const log = readFileSync(path.join(dataDir, 'logs', 'backend.log'), 'utf8');
    const pid = Number(log.match(/pid (\d+)/)?.[1]);
    expect(pid).toBeGreaterThan(0);
    await waitFor(
      () => (!isAlive(pid) ? true : undefined),
      `Expected the backend started for the backup (pid ${pid}) to be stopped`,
    );
  });

  it('suffixes a same-second backup instead of overwriting the existing name', async () => {
    const served = await serve({ port: 0 });
    const backupsDir = path.join(served.dataDir, 'backups');
    mkdirSync(backupsDir, { recursive: true });

    let suffix: string | undefined;
    for (let attempt = 0; attempt < 5 && suffix === undefined; attempt += 1) {
      const stamp = localStamp(new Date());
      const occupied = path.join(backupsDir, `backup-${stamp}.db`);
      writeFileSync(occupied, 'occupied');
      const envelope = backupEnvelope(await runCli(['backup', '--data-dir', served.dataDir]));
      if (path.basename(envelope.file).startsWith(`backup-${stamp}`)) {
        suffix = path.basename(envelope.file).slice(`backup-${stamp}`.length);
        expect(readFileSync(occupied, 'utf8')).toBe('occupied');
      }
    }

    expect(suffix).toBe('-2.db');
  });

  it('writes --file anywhere and refuses to overwrite an existing target', async () => {
    const served = await serve({ port: 0 });
    const targetDir = await temporaryDir('blueprint-backup-file-');
    const target = path.join(targetDir, 'chosen.db');

    const first = await runCli(['backup', '--data-dir', served.dataDir, '--file', target]);
    const envelope = backupEnvelope(first);
    expect(envelope.file).toBe(target);
    expect(existsSync(target)).toBe(true);
    const before = readFileSync(target);

    const second = await runCli(['backup', '--data-dir', served.dataDir, '--file', target]);
    const error = errorEnvelope(second);
    expect(error.message).toMatch(/already exists/i);
    expect(readFileSync(target)).toEqual(before);
    expect(readdirSync(targetDir)).toEqual(['chosen.db']);
  });

  it('deletes an unverified snapshot and reports a domain error', async () => {
    const served = await serve({ port: 0 });

    const sqlite = new Database(served.dbPath);
    try {
      sqlite.pragma('busy_timeout = 5000');
      sqlite.prepare('DROP TABLE app_meta').run();
    } finally {
      sqlite.close();
    }

    const result = await runCli(['backup', '--data-dir', served.dataDir]);
    const error = errorEnvelope(result);
    expect(error.message).toMatch(/dataset identity/i);

    const backupsDir = path.join(served.dataDir, 'backups');
    expect(readdirSync(backupsDir)).toEqual([]);
    expect(existsSync(path.join(served.dataDir, 'backend.json'))).toBe(true);
  });

  it('removes the temporary snapshot when the command is killed mid-run', async () => {
    const served = await servedLargeDataset('blueprint-backup-interrupt-');
    const backupsDir = path.join(served.dataDir, 'backups');

    const child = spawn(process.execPath, [cliPath, 'backup', '--data-dir', served.dataDir], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const exited = new Promise((resolve) => child.once('exit', resolve));

    await waitForTemporarySnapshot(backupsDir, 20_000);

    child.kill('SIGKILL');
    await exited;

    await waitFor(
      () => (readdirSync(backupsDir).every((name) => !name.includes('.tmp-')) ? true : undefined),
      'Expected the interrupted snapshot to be deleted',
      20_000,
    );
    expect(readdirSync(backupsDir).filter((name) => name.endsWith('.db'))).toEqual([]);
    expect((await served.fetch('/api/overview')).status).toBe(200);
  });

  it('reports a missing --file value as a usage error', async () => {
    const result = await runCli(['backup', '--file']);
    expect(result.code, result.output).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/argument/i);
    expect(result.stderr).toContain('Usage: blueprint backup');
  });

  it('lists backup in top-level help', async () => {
    const result = await runCli(['--help']);
    expect(result.code, result.output).toBe(0);
    expect(result.stdout).toContain('blueprint backup');
  });

  it('prints backup help with its own usage, flags, and constraints', async () => {
    const result = await runCli(['backup', '--help']);
    expect(result.code, result.output).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Usage: blueprint backup');
    expect(result.stdout).toContain('--data-dir <path>');
    expect(result.stdout).toContain('--file <path>');
    expect(result.stdout).toMatch(/verified/i);
    expect(result.stdout).not.toContain('Usage: blueprint <command>');
  });
});
