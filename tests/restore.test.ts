import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  .version as string;

const fakeBackendPath = fileURLToPath(new URL('./fixtures/fake-backend.mjs', import.meta.url));

interface RestoreEnvelope {
  file: string;
  bytes: number;
  dataset_id: string;
  app_version: string;
  schema_version: number;
  verified: boolean;
  pre_restore_file: string | null;
}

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
  'pre_restore_file',
  'schema_version',
  'verified',
];

function restoreEnvelope(result: Awaited<ReturnType<typeof runCli>>): RestoreEnvelope {
  expect(result.code, result.output).toBe(0);
  expect(result.stderr).toBe('');
  const parsed = JSON.parse(result.stdout) as RestoreEnvelope;
  expect(Object.keys(parsed).sort()).toEqual(ENVELOPE_FIELDS);
  expect(parsed.app_version).toBe(packageVersion);
  expect(parsed.verified).toBe(true);
  return parsed;
}

function backupEnvelope(result: Awaited<ReturnType<typeof runCli>>): BackupEnvelope {
  expect(result.code, result.output).toBe(0);
  expect(result.stderr).toBe('');
  return JSON.parse(result.stdout) as BackupEnvelope;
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

function readOwnership(dataDir: string): { pid: number; instance: string } {
  return JSON.parse(readFileSync(path.join(dataDir, 'backend.json'), 'utf8')) as {
    pid: number;
    instance: string;
  };
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function setCareerDirection(served: ServeProcess, text: string): Promise<void> {
  const read = (await (await served.fetch('/api/career-direction')).json()) as {
    read_token: string;
  };
  const response = await served.fetch(
    '/api/apply',
    postJson({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text } }],
    }),
  );
  expect(await response.json()).toMatchObject({ applied: true });
}

async function careerDirection(served: ServeProcess): Promise<string | null> {
  const response = (await (await served.fetch('/api/career-direction')).json()) as {
    item: { text: string | null };
  };
  return response.item.text;
}

function journalEntries(): Array<{ when: number; tag: string }> {
  return (
    JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')) as {
      entries: Array<{ when: number; tag: string }>;
    }
  ).entries;
}

/** A valid current dataset file with a known career direction, written outside the data dir. */
async function datasetFixture(dir: string, text: string | null): Promise<string> {
  const dataset = openTestDataset({ dir });
  try {
    if (text !== null) {
      const read = dataset.operations.getCareerDirection();
      if ('error' in read) throw new Error(read.error.message);
      dataset.operations.applyChanges({
        read_tokens: [read.read_token],
        changes: [{ op: 'set_career_direction', data: { text } }],
      });
    }
  } finally {
    dataset.close();
  }
  return dataset.dbPath;
}

function createForeignDatabase(file: string): void {
  const sqlite = new Database(file);
  try {
    sqlite.exec('CREATE TABLE something (id integer PRIMARY KEY, value text);');
  } finally {
    sqlite.close();
  }
}

function createNewerDatabase(source: string, target: string): void {
  copyFileSync(source, target);
  const newestBundled = Math.max(...journalEntries().map((entry) => entry.when));
  const sqlite = new Database(target);
  try {
    sqlite
      .prepare('INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)')
      .run('future-migration', newestBundled + 1_000);
  } finally {
    sqlite.close();
  }
}

function corruptDatabase(source: string, target: string): void {
  copyFileSync(source, target);
  const bytes = readFileSync(target);
  bytes.fill(0, 4_096, Math.min(8_192, bytes.length));
  writeFileSync(target, bytes);
}

function createOlderDatabase(file: string): string {
  const datasetId = 'legacy-dataset';
  const baseline = journalEntries().find((entry) => entry.tag === '0000_baseline');
  if (!baseline) throw new Error('Expected a 0000_baseline migration.');
  const sqlite = new Database(file);
  try {
    sqlite.exec(`CREATE TABLE "__drizzle_migrations" (
      id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      hash text NOT NULL,
      created_at numeric
    )`);
    sqlite
      .prepare('INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)')
      .run('legacy-baseline', baseline.when);
    sqlite.exec(`CREATE TABLE app_meta (
      id integer PRIMARY KEY NOT NULL,
      dataset_id text NOT NULL,
      token_key text NOT NULL,
      CONSTRAINT app_meta_singleton CHECK (id = 1)
    )`);
    sqlite
      .prepare('INSERT INTO app_meta (id, dataset_id, token_key) VALUES (1, ?, ?)')
      .run(datasetId, 'ab'.repeat(32));
  } finally {
    sqlite.close();
  }
  return datasetId;
}

function readDatasetIdentity(file: string): { datasetId: string; careerDirection: string | null } {
  const sqlite = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const meta = sqlite.prepare('SELECT dataset_id FROM app_meta WHERE id = 1').get() as {
      dataset_id: string;
    };
    const row = sqlite
      .prepare("SELECT text FROM career_direction WHERE id = 'career_direction'")
      .get() as { text: string | null };
    return { datasetId: meta.dataset_id, careerDirection: row.text };
  } finally {
    sqlite.close();
  }
}

describe('blueprint restore', () => {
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

  it('lists restore in top-level help', async () => {
    const result = await runCli(['--help']);
    expect(result.code, result.output).toBe(0);
    expect(result.stdout).toContain('blueprint restore');
  });

  it('prints restore help with its own usage, flags, and constraints', async () => {
    const result = await runCli(['restore', '--help']);
    expect(result.code, result.output).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Usage: blueprint restore <file>');
    expect(result.stdout).toContain('--data-dir <path>');
    expect(result.stdout).toMatch(/verified/i);
    expect(result.stdout).toMatch(/stop/i);
    expect(result.stdout).not.toContain('Usage: blueprint <command>');
  });

  it('requires a file path as a usage error', async () => {
    const result = await runCli(['restore']);
    expect(result.code, result.output).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/file/i);
    expect(result.stderr).toContain('Usage: blueprint restore <file>');
  });

  it('emits the error code delivered by the backend envelope', async () => {
    const dataDir = await temporaryDir('blueprint-restore-code-');
    const sourceDir = await temporaryDir('blueprint-restore-code-source-');
    const source = path.join(sourceDir, 'candidate.db');
    writeFileSync(source, 'unused by the fake backend');

    const fake = spawn(process.execPath, [fakeBackendPath, dataDir, packageVersion, 'CONFLICT'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let errors = '';
    fake.stdout.setEncoding('utf8');
    fake.stdout.on('data', (chunk: string) => {
      output += chunk;
    });
    fake.stderr.setEncoding('utf8');
    fake.stderr.on('data', (chunk: string) => {
      errors += chunk;
    });
    const exited = new Promise<void>((resolve) => fake.once('exit', () => resolve()));
    cleanups.push(async () => {
      if (fake.exitCode !== null || fake.signalCode !== null) return;
      fake.kill('SIGTERM');
      await exited;
    });
    await waitFor(
      () => output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0],
      `Expected the fake backend to report a URL:\n${output}${errors}`,
    );

    const result = await runCli(['restore', source, '--data-dir', dataDir]);
    expect(result.code, result.output).toBe(1);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toMatchObject({
      error: { code: 'CONFLICT', message: 'The fake backend refused this restore.' },
    });
  });

  async function expectRefusal(source: string, message: RegExp): Promise<void> {
    const served = await serve({ port: 0 });
    await setCareerDirection(served, 'Keep this direction');
    const before = readDatasetIdentity(served.dbPath);
    const owner = readOwnership(served.dataDir);

    const error = errorEnvelope(await runCli(['restore', source, '--data-dir', served.dataDir]));

    expect(error.message).toMatch(message);
    expect(readDatasetIdentity(served.dbPath)).toEqual(before);
    expect(readOwnership(served.dataDir).pid).toBe(owner.pid);
    expect((await served.fetch('/api/status')).status).toBe(200);
    expect(existsSync(path.join(served.dataDir, 'backups'))).toBe(false);
  }

  it('refuses a file that is not a SQLite database and leaves the running dataset untouched', async () => {
    const sourceDir = await temporaryDir('blueprint-restore-source-');
    const source = path.join(sourceDir, 'notes.txt');
    writeFileSync(source, 'not a database');
    await expectRefusal(source, /not a readable SQLite database/i);
  });

  it('refuses a file that fails its integrity check', async () => {
    const sourceDir = await temporaryDir('blueprint-restore-corrupt-');
    const valid = await datasetFixture(await temporaryDir('blueprint-restore-valid-'), 'Valid');
    const source = path.join(sourceDir, 'corrupt.db');
    corruptDatabase(valid, source);
    await expectRefusal(source, /failed its integrity check/i);
  });

  it('refuses a foreign SQLite database with no Blueprint identity', async () => {
    const sourceDir = await temporaryDir('blueprint-restore-foreign-');
    const source = path.join(sourceDir, 'foreign.db');
    createForeignDatabase(source);
    await expectRefusal(source, /dataset identity/i);
  });

  it('refuses a backup from a newer schema and tells the learner to update first', async () => {
    const sourceDir = await temporaryDir('blueprint-restore-newer-');
    const valid = await datasetFixture(await temporaryDir('blueprint-restore-valid-'), 'Newer');
    const source = path.join(sourceDir, 'newer.db');
    createNewerDatabase(valid, source);
    await expectRefusal(source, /newer version of Blueprint.*update Blueprint/i);
  });

  it('takes a pre-restore snapshot, replaces the dataset, and ends with the backend stopped', async () => {
    const served = await serve({ port: 0 });
    await setCareerDirection(served, 'First direction');
    const first = backupEnvelope(await runCli(['backup', '--data-dir', served.dataDir]));
    await setCareerDirection(served, 'Second direction');
    const stale = (await (await served.fetch('/api/career-direction')).json()) as {
      read_token: string;
    };
    const owner = readOwnership(served.dataDir);

    expect((await served.stop()).code).toBe(0);
    await waitFor(
      () => (!isAlive(owner.pid) ? true : undefined),
      `Expected backend pid ${owner.pid} to stop before restore`,
    );

    const envelope = restoreEnvelope(
      await runCli(['restore', first.file, '--data-dir', served.dataDir]),
    );

    expect(envelope.file).toBe(first.file);
    expect(envelope.bytes).toBe(statSync(first.file).size);
    expect(envelope.dataset_id).toBe(first.dataset_id);
    expect(envelope.schema_version).toBe(first.schema_version);
    const preRestore = envelope.pre_restore_file;
    expect(preRestore).not.toBeNull();
    if (!preRestore) throw new Error('Expected a pre-restore file.');
    expect(path.dirname(preRestore)).toBe(path.join(served.dataDir, 'backups'));
    expect(path.basename(preRestore)).toMatch(/^pre-restore-\d{8}-\d{6}\.db$/);
    expect(existsSync(preRestore)).toBe(true);
    expect(readDatasetIdentity(preRestore).careerDirection).toBe('Second direction');

    expect(existsSync(path.join(served.dataDir, 'backend.json'))).toBe(false);
    expect(isAlive(owner.pid)).toBe(false);

    const restored = await serve({ dataDir: served.dataDir, port: 0 });
    expect(await careerDirection(restored)).toBe('First direction');

    const staleWrite = await restored.fetch(
      '/api/apply',
      postJson({
        read_tokens: [stale.read_token],
        changes: [{ op: 'set_career_direction', data: { text: 'Overwrite with stale evidence' } }],
      }),
    );
    const staleBody = (await staleWrite.json()) as {
      applied: boolean;
      errors: Array<{ code: string }>;
    };
    expect(staleBody.applied).toBe(false);
    expect(staleBody.errors[0]?.code).toBe('STALE_READ');

    await setCareerDirection(restored, 'After restore');

    const roundTrip = restoreEnvelope(
      await runCli(['restore', preRestore, '--data-dir', served.dataDir]),
    );
    expect(roundTrip.dataset_id).toBe(first.dataset_id);
    expect(roundTrip.pre_restore_file).not.toBeNull();

    const back = await serve({ dataDir: served.dataDir, port: 0 });
    expect(await careerDirection(back)).toBe('Second direction');
  });

  it('restores onto an empty data directory without a pre-restore snapshot', async () => {
    const source = await datasetFixture(
      await temporaryDir('blueprint-restore-source-'),
      'One command',
    );
    const identity = readDatasetIdentity(source);
    const dataDir = await temporaryDir('blueprint-restore-new-machine-');

    const envelope = restoreEnvelope(await runCli(['restore', source, '--data-dir', dataDir]));

    expect(envelope.file).toBe(source);
    expect(envelope.dataset_id).toBe(identity.datasetId);
    expect(envelope.pre_restore_file).toBeNull();
    expect(existsSync(path.join(dataDir, 'backend.json'))).toBe(false);
    expect(existsSync(path.join(dataDir, 'backups'))).toBe(false);

    const restored = await serve({ dataDir, port: 0 });
    expect(await careerDirection(restored)).toBe('One command');
  });

  it('removes the empty dataset a refused verification auto-started on a new machine', async () => {
    const sourceDir = await temporaryDir('blueprint-restore-foreign-');
    const source = path.join(sourceDir, 'foreign.db');
    createForeignDatabase(source);
    const parent = await temporaryDir('blueprint-restore-cleanup-');

    const missing = path.join(parent, 'missing');
    expect(errorEnvelope(await runCli(['restore', source, '--data-dir', missing])).message).toMatch(
      /dataset identity/i,
    );
    expect(existsSync(missing)).toBe(false);

    const existing = path.join(parent, 'existing');
    mkdirSync(existing);
    expect(
      errorEnvelope(await runCli(['restore', source, '--data-dir', existing])).message,
    ).toMatch(/dataset identity/i);
    expect(readdirSync(existing)).toEqual([]);
  });

  it('leaves a stopped existing data directory as it found it when a candidate is refused', async () => {
    const dataDir = await temporaryDir('blueprint-restore-stopped-');
    const dataset = openTestDataset({ dir: dataDir });
    dataset.close();
    const dbPath = path.join(dataDir, 'blueprint.db');
    const before = readFileSync(dbPath);

    const sourceDir = await temporaryDir('blueprint-restore-foreign-');
    const source = path.join(sourceDir, 'foreign.db');
    createForeignDatabase(source);

    const child = spawn(process.execPath, [cliPath, 'restore', source, '--data-dir', dataDir], {
      stdio: 'ignore',
    });
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    const owner = await waitFor(
      () => {
        try {
          return JSON.parse(readFileSync(path.join(dataDir, 'backend.json'), 'utf8')) as {
            pid: number;
          };
        } catch {
          return undefined;
        }
      },
      'Expected the restore command to auto-start a backend for verification',
      15_000,
    );

    expect(await exited).toBe(1);
    expect(isAlive(owner.pid)).toBe(false);
    expect(readFileSync(dbPath)).toEqual(before);
    expect(existsSync(path.join(dataDir, 'backend.json'))).toBe(false);
    expect(readdirSync(dataDir)).toEqual(['blueprint.db']);
  });

  it('refuses a client request promptly after a restore stops the backend', async () => {
    const served = await serve({ port: 0 });
    const backup = backupEnvelope(await runCli(['backup', '--data-dir', served.dataDir]));
    restoreEnvelope(await runCli(['restore', backup.file, '--data-dir', served.dataDir]));
    expect(existsSync(path.join(served.dataDir, 'backend.json'))).toBe(false);

    const started = Date.now();
    await expect(
      fetch(new URL('/api/overview', served.url), { signal: AbortSignal.timeout(5_000) }),
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('keeps the restored dataset identity and refuses tokens from another dataset', async () => {
    const first = await serve({ port: 0 });
    await setCareerDirection(first, 'First dataset');
    const tokenFromFirst = (await (await first.fetch('/api/career-direction')).json()) as {
      read_token: string;
    };

    const second = await serve({ port: 0 });
    await setCareerDirection(second, 'Second dataset');
    const secondBackup = backupEnvelope(await runCli(['backup', '--data-dir', second.dataDir]));

    const envelope = restoreEnvelope(
      await runCli(['restore', secondBackup.file, '--data-dir', first.dataDir]),
    );
    expect(envelope.dataset_id).toBe(secondBackup.dataset_id);

    const restored = await serve({ dataDir: first.dataDir, port: 0 });
    expect(await careerDirection(restored)).toBe('Second dataset');

    const refused = await restored.fetch(
      '/api/apply',
      postJson({
        read_tokens: [tokenFromFirst.read_token],
        changes: [{ op: 'set_career_direction', data: { text: 'Wrong dataset' } }],
      }),
    );
    const body = (await refused.json()) as {
      applied: boolean;
      errors: Array<{ code: string }>;
    };
    expect(body.applied).toBe(false);
    expect(body.errors[0]?.code).toBe('READ_REQUIRED');
  });

  it('accepts an older schema and migrates it forward at the next startup', async () => {
    const target = await serve({ port: 0 });
    await setCareerDirection(target, 'Replaced direction');
    const sourceDir = await temporaryDir('blueprint-restore-older-');
    const source = path.join(sourceDir, 'older.db');
    const legacyId = createOlderDatabase(source);

    const envelope = restoreEnvelope(
      await runCli(['restore', source, '--data-dir', target.dataDir]),
    );
    expect(envelope.dataset_id).toBe(legacyId);
    expect(envelope.schema_version).toBe(1);
    expect(existsSync(path.join(target.dataDir, 'backend.json'))).toBe(false);

    const migrated = await serve({ dataDir: target.dataDir, port: 0 });
    expect((await migrated.fetch('/api/status')).status).toBe(200);
    expect((await migrated.fetch('/api/overview')).status).toBe(200);
    const afterMigration = backupEnvelope(await runCli(['backup', '--data-dir', target.dataDir]));
    expect(afterMigration.schema_version).toBeGreaterThan(envelope.schema_version);
    // Migration 0001 rebuilds app_meta, so this synthetic fixture cannot carry its identity forward.
    expect(afterMigration.dataset_id).not.toBe(legacyId);
  });

  it('never leaves a half-replaced dataset when interrupted during the swap', async () => {
    const source = await datasetFixture(
      await temporaryDir('blueprint-restore-interrupt-source-'),
      'Restored direction',
    );
    const sqlite = new Database(source);
    try {
      sqlite.exec('CREATE TABLE padding (data BLOB)');
      sqlite.prepare('INSERT INTO padding (data) VALUES (zeroblob(?))').run(256 * 1024 * 1024);
    } finally {
      sqlite.close();
    }
    const sourceBytes = statSync(source).size;

    const target = await serve({ port: 0 });
    await setCareerDirection(target, 'Original direction');

    const child = spawn(
      process.execPath,
      [cliPath, 'restore', source, '--data-dir', target.dataDir],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const exited = new Promise((resolve) => child.once('exit', resolve));
    const deadline = Date.now() + 30_000;
    while (
      Date.now() < deadline &&
      !readdirSync(target.dataDir).some((name) => name.startsWith('blueprint.db.restore-'))
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    expect(
      readdirSync(target.dataDir).some((name) => name.startsWith('blueprint.db.restore-')),
    ).toBe(true);

    child.kill('SIGKILL');
    await exited;

    const after = readDatasetIdentity(target.dbPath);
    expect(['Original direction', 'Restored direction']).toContain(after.careerDirection);
    expect(statSync(source).size).toBe(sourceBytes);
    expect(existsSync(path.join(target.dataDir, 'backend.json'))).toBe(false);

    const reopened = await serve({ dataDir: target.dataDir, port: 0 });
    expect(['Original direction', 'Restored direction']).toContain(await careerDirection(reopened));
  });
});
