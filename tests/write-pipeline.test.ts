import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { loadBetterSqlite3 } from '../src/db/load.js';
import { runMigrations } from '../src/db/migrate.js';
import { careerDirection } from '../src/db/schema.js';
import { listGoals } from '../src/operations/goals.js';
import { listPeriods } from '../src/operations/periods.js';
import { signReadToken, type ReadTokenContext } from '../src/operations/read-token.js';
import { createWritePipeline, type WritePipeline } from '../src/operations/write-pipeline.js';
import { migrationsDir } from '../src/paths.js';
import { fixedToday } from '../src/shared/today.js';

const today = fixedToday('2026-11-23');

const goal = {
  title: 'Ship the backend',
  specific: 'Build and deploy the persistence layer.',
  measurable: 'The API serves reads from the dataset file.',
  achievable: 'One focused month of evenings.',
  relevant: 'It unblocks every screen in Blueprint.',
  target_timeframe: 'By the end of February.',
};

const period = {
  name: 'Winter 2026',
  start_date: '2026-01-05',
  end_date: '2026-04-10',
};

interface PipelineFixture {
  pipeline: WritePipeline;
  context: ReadTokenContext;
  db: BetterSQLite3Database;
  close(): void;
}

function openPipeline(): PipelineFixture {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'blueprint-pipeline-'));
  const Database = loadBetterSqlite3();
  const sqlite: BetterSqlite3.Database = new Database(path.join(dir, 'pipeline.db'));
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  runMigrations(sqlite, migrationsDir);

  const datasetId = randomUUID();
  const key = randomBytes(32);
  sqlite
    .prepare(
      "INSERT INTO career_direction (id, text, revision) VALUES ('career_direction', NULL, 1)",
    )
    .run();
  sqlite
    .prepare('INSERT INTO app_meta (id, dataset_id, token_key) VALUES (1, ?, ?)')
    .run(datasetId, key.toString('hex'));

  const db = drizzle(sqlite);
  const context = { datasetId, key };
  return {
    pipeline: createWritePipeline(db, { context, today }),
    context,
    db,
    close() {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('write pipeline', () => {
  let fixture: PipelineFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it('parses every change before resolving, reporting each parse failure in order', () => {
    fixture = openPipeline();

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_goal', data: {} },
          { op: 'create_period', data: {} },
          { op: 'create_unknown', data: {} },
        ],
      }),
    ).toMatchObject({
      applied: false,
      errors: [
        { change_index: 0, code: 'VALIDATION_ERROR' },
        { change_index: 1, code: 'VALIDATION_ERROR' },
        {
          change_index: 2,
          code: 'VALIDATION_ERROR',
          message: 'Unknown operation "create_unknown".',
        },
      ],
    });
  });

  it('resolves request-local references while preserving request order', () => {
    fixture = openPipeline();

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_goal', ref: 'new_goal', data: goal },
          { op: 'update_goal', id: { ref: 'new_goal' }, data: { title: 'Renamed' } },
          { op: 'create_period', ref: 'new_period', data: period },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, ref: 'new_goal', id: 'goal_1' },
        { change_index: 1, id: 'goal_1' },
        { change_index: 2, ref: 'new_period', id: 'period_1' },
      ],
    });
    const goals = listGoals(fixture.db, fixture.context);
    if ('error' in goals) throw new Error(goals.error.message);
    expect(goals.items).toEqual([{ id: 'goal_1', title: 'Renamed' }]);
  });

  it('routes all five kinds through one request', () => {
    fixture = openPipeline();

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_goal', ref: 'new_goal', data: goal },
          { op: 'create_period', ref: 'new_period', data: period },
          { op: 'create_topic', ref: 'new_topic', data: { name: 'TypeScript' } },
          {
            op: 'create_resource',
            ref: 'new_resource',
            data: { title: 'TypeScript Handbook', url: 'https://example.com/typescript' },
          },
          {
            op: 'create_commitment',
            ref: 'new_commitment',
            data: {
              title: 'Read the handbook',
              type: 'reading',
              goal_ids: [{ ref: 'new_goal' }],
              period_ids: [{ ref: 'new_period' }],
              topic_ids: [{ ref: 'new_topic' }],
              main_resource_id: { ref: 'new_resource' },
            },
          },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, ref: 'new_goal', id: 'goal_1' },
        { change_index: 1, ref: 'new_period', id: 'period_1' },
        { change_index: 2, ref: 'new_topic', id: 'topic_1' },
        { change_index: 3, ref: 'new_resource', id: 'resource_1' },
        { change_index: 4, ref: 'new_commitment', id: 'commitment_1' },
      ],
    });
  });

  it('refuses a request-local reference whose creation is a different kind', () => {
    fixture = openPipeline();

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_period', ref: 'new_period', data: period },
          { op: 'update_goal', id: { ref: 'new_period' }, data: { title: 'Renamed' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'VALIDATION_ERROR',
          message: 'ref "new_period" creates a period, not a goal.',
        },
      ],
    });
  });

  it('checks freshness before the period preflight', () => {
    fixture = openPipeline();
    const token = signReadToken(fixture.context, [{ kind: 'period', id: 'period_1', revision: 1 }]);
    fixture.pipeline.applyChanges({
      read_tokens: [],
      changes: [{ op: 'create_period', data: period }],
    });
    fixture.pipeline.applyChanges({
      read_tokens: [token],
      changes: [{ op: 'update_period', id: 'period_1', data: { name: 'Spring 2026' } }],
    });

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [token],
        changes: [
          { op: 'update_period', id: 'period_1', data: { name: 'Autumn 2026' } },
          { op: 'create_period', data: { ...period, name: 'Spring 2026' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: 'The period changed since it was read. Read it again before retrying.',
        },
      ],
    });
  });

  it('runs period uniqueness over the whole request, seeing earlier deletes', () => {
    fixture = openPipeline();
    fixture.pipeline.applyChanges({
      read_tokens: [],
      changes: [{ op: 'create_period', data: period }],
    });
    const token = signReadToken(fixture.context, [{ kind: 'period', id: 'period_1', revision: 1 }]);

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [token],
        changes: [
          { op: 'delete_period', id: 'period_1' },
          { op: 'create_period', data: period },
        ],
      }),
    ).toMatchObject({
      applied: true,
      results: [
        { change_index: 0, id: 'period_1' },
        { change_index: 1, id: 'period_2' },
      ],
    });
    const periods = listPeriods(fixture.db, fixture.context, {}, today);
    if ('error' in periods) throw new Error(periods.error.message);
    expect(periods.items).toHaveLength(1);
  });

  it('refuses duplicate period names inside one request before applying anything', () => {
    fixture = openPipeline();

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [],
        changes: [
          { op: 'create_period', data: period },
          { op: 'create_period', data: { ...period, name: 'winter 2026' } },
        ],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'CONFLICT',
          message: 'A period named "winter 2026" already exists.',
        },
      ],
    });
    const periods = listPeriods(fixture.db, fixture.context, {}, today);
    if ('error' in periods) throw new Error(periods.error.message);
    expect(periods.items).toEqual([]);
  });

  it('sets the career direction through its singleton slot and bumps the revision once', () => {
    fixture = openPipeline();
    const token = signReadToken(fixture.context, [
      { kind: 'career_direction', id: 'career_direction', revision: 1 },
    ]);

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [token],
        changes: [
          { op: 'set_career_direction', data: { text: 'First' } },
          { op: 'set_career_direction', data: { text: 'Second' } },
        ],
      }),
    ).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: 'career_direction' },
        { change_index: 1, id: 'career_direction' },
      ],
    });

    const row = fixture.db.select().from(careerDirection).get();
    expect(row).toMatchObject({ text: 'Second', revision: 2 });
  });

  it('requires a read for the career direction and never accepts a create or delete', () => {
    fixture = openPipeline();

    expect(
      fixture.pipeline.applyChanges({
        read_tokens: [],
        changes: [{ op: 'set_career_direction', data: { text: 'Backend.' } }],
      }),
    ).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'READ_REQUIRED',
          message: 'Read the career direction before changing it.',
        },
      ],
    });

    for (const op of ['create_career_direction', 'delete_career_direction']) {
      expect(
        fixture.pipeline.applyChanges({
          read_tokens: [],
          changes: [{ op, data: {} }],
        }),
      ).toMatchObject({
        applied: false,
        errors: [
          { change_index: 0, code: 'VALIDATION_ERROR', message: `Unknown operation "${op}".` },
        ],
      });
    }
  });
});
