import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { migrationsDir } from '../src/paths.js';
import { openTestDataset, type TestDataset } from './harness.js';

function tempDir(): string {
  return mkdtempSync(path.join(os.tmpdir(), 'blueprint-lifecycle-'));
}

function copyMigrations(tags: string[], extra?: { tag: string; sql: string }): string {
  const folder = tempDir();
  mkdirSync(path.join(folder, 'meta'), { recursive: true });
  const entries = tags.map((tag, idx) => {
    copyFileSync(path.join(migrationsDir, `${tag}.sql`), path.join(folder, `${tag}.sql`));
    const journal = JSON.parse(
      readFileSync(path.join(migrationsDir, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: Array<{ idx: number; when: number; tag: string }> };
    return { idx, version: '6', when: journal.entries.find((e) => e.tag === tag)!.when, tag };
  });
  if (extra) {
    writeFileSync(path.join(folder, `${extra.tag}.sql`), extra.sql);
    entries.push({
      idx: entries.length,
      version: '6',
      when: Math.max(...entries.map((entry) => entry.when), Date.now()) + 1000,
      tag: extra.tag,
    });
  }
  writeFileSync(
    path.join(folder, 'meta', '_journal.json'),
    JSON.stringify({ version: '7', dialect: 'sqlite', entries }),
  );
  return folder;
}

describe('database lifecycle', () => {
  const cleanup: string[] = [];
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
    for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('keeps committed writes and existing read tokens across a restart', () => {
    const dir = tempDir();
    cleanup.push(dir);

    dataset = openTestDataset({ dir });
    const read = dataset.operations.getCareerDirection();
    if ('error' in read) throw new Error(read.error.message);
    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend and systems.' } }],
    });
    const afterWrite = dataset.operations.getCareerDirection();
    if ('error' in afterWrite) throw new Error(afterWrite.error.message);
    dataset.close();

    dataset = openTestDataset({ dir });
    const reopened = dataset.operations.getCareerDirection();
    expect(reopened).toMatchObject({
      item: { id: 'career_direction', text: 'Backend and systems.' },
    });

    const reused = dataset.operations.applyChanges({
      read_tokens: [afterWrite.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend, systems, compilers.' } }],
    });
    expect(reused.applied).toBe(true);
    expect(dataset.operations.getCareerDirection()).toMatchObject({
      item: { text: 'Backend, systems, compilers.' },
    });
  });

  it('uses WAL while open and folds it back into one file on a clean close', () => {
    const dir = tempDir();
    cleanup.push(dir);
    dataset = openTestDataset({ dir });

    const read = dataset.operations.getCareerDirection();
    if ('error' in read) throw new Error(read.error.message);
    dataset.operations.applyChanges({
      read_tokens: [read.read_token],
      changes: [{ op: 'set_career_direction', data: { text: 'WAL' } }],
    });
    expect(existsSync(`${dataset.dbPath}-wal`)).toBe(true);

    dataset.close();
    expect(existsSync(`${dataset.dbPath}-wal`)).toBe(false);
    expect(existsSync(`${dataset.dbPath}-shm`)).toBe(false);
    expect(readdirSync(dir)).toEqual(['blueprint.db']);
  });

  it('applies nothing new when opening a current file', () => {
    const dir = tempDir();
    const currentMigrations = copyMigrations(['0000_baseline', '0001_full_schema']);
    cleanup.push(dir, currentMigrations);

    dataset = openTestDataset({ dir });
    dataset.close();
    dataset = undefined;

    // An already-applied script must never run again, so even unreadable SQL is ignored.
    writeFileSync(path.join(currentMigrations, '0001_full_schema.sql'), 'this is not sql;');
    dataset = openTestDataset({ dir, migrationsFolder: currentMigrations });
    expect(dataset.operations.getCareerDirection()).toMatchObject({
      item: { id: 'career_direction', text: null },
    });
  });

  it('fails loudly when an older app opens a newer database', () => {
    const dir = tempDir();
    const olderMigrations = copyMigrations(['0000_baseline']);
    cleanup.push(dir, olderMigrations);

    dataset = openTestDataset({ dir });
    dataset.close();
    dataset = undefined;

    expect(() => openTestDataset({ dir, migrationsFolder: olderMigrations })).toThrow(
      /created by a newer version of Blueprint/,
    );

    dataset = openTestDataset({ dir });
    expect(dataset.operations.getCareerDirection()).toMatchObject({
      item: { id: 'career_direction', text: null },
    });
  });

  it('rolls back a poisoned script, names it, and keeps earlier migrations applied', () => {
    const dir = tempDir();
    const poisoned = copyMigrations(['0000_baseline', '0001_full_schema'], {
      tag: '0002_poison',
      sql: 'CREATE TABLE poison_side_effect (id integer);\n--> statement-breakpoint\nINSERT INTO table_that_does_not_exist VALUES (1);',
    });
    cleanup.push(dir, poisoned);

    expect(() => openTestDataset({ dir, migrationsFolder: poisoned })).toThrow(/0002_poison\.sql/);

    const sqlite = new Database(path.join(dir, 'blueprint.db'));
    const poison = sqlite
      .prepare(
        "select name from sqlite_master where type = 'table' and name = 'poison_side_effect'",
      )
      .get();
    sqlite.close();
    expect(poison).toBeUndefined();

    dataset = openTestDataset({ dir });
    const read = dataset.operations.getCareerDirection();
    expect(read).toMatchObject({ item: { id: 'career_direction', text: null } });
  });
});
