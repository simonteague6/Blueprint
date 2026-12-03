import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli, startServe, type CliResult, type ServeProcess } from './harness.js';

const GOAL = {
  title: 'Ship the backend',
  specific: 'Build the persistence layer.',
  measurable: 'Reads serve from the dataset.',
  achievable: 'One month of evenings.',
  relevant: 'It unblocks the screens.',
  target_timeframe: 'By February.',
};

const PERIOD = {
  name: 'Writer term',
  start_date: '2000-01-01',
  end_date: '2099-12-31',
};

interface WriteEnvelope {
  applied: boolean;
  results?: Array<{ change_index: number; ref?: string; id: string }>;
  errors?: Array<{ change_index: number | null; code: string; message: string }>;
}

function request(changes: unknown[], readTokens: string[] = []): string {
  return JSON.stringify({ read_tokens: readTokens, changes });
}

function envelopeOf(result: { stdout: string }): WriteEnvelope {
  return JSON.parse(result.stdout) as WriteEnvelope;
}

describe('blueprint apply', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function serve(): Promise<ServeProcess> {
    const process = await startServe();
    cleanups.push(async () => {
      await process.stop();
      await rm(process.dataDir, { recursive: true, force: true });
    });
    return process;
  }

  async function requestFile(body: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-apply-file-'));
    cleanups.push(async () => {
      await rm(dir, { recursive: true, force: true });
    });
    const file = path.join(dir, 'request.json');
    await writeFile(file, body, 'utf8');
    return file;
  }

  async function apply(
    process: ServeProcess,
    changes: unknown[],
    readTokens: string[] = [],
  ): Promise<CliResult> {
    return runCli(['apply', '--data-dir', process.dataDir], {
      input: request(changes, readTokens),
    });
  }

  it('prints the same result for the same request over stdin and --file', async () => {
    const overStdin = await serve();
    const overFile = await serve();
    const body = request([{ op: 'create_resource', ref: 'course', data: { title: 'Databases' } }]);
    const file = await requestFile(body);

    const fromStdin = await runCli(['apply', '--data-dir', overStdin.dataDir], { input: body });
    const fromFile = await runCli(['apply', '--file', file, '--data-dir', overFile.dataDir]);

    expect(fromStdin.code, fromStdin.output).toBe(0);
    expect(fromFile.code, fromFile.output).toBe(0);
    expect(fromStdin.stderr).toBe('');
    expect(fromFile.stderr).toBe('');
    expect(fromStdin.stdout).toBe(fromFile.stdout);
    expect(envelopeOf(fromStdin)).toEqual({
      applied: true,
      results: [{ change_index: 0, ref: 'course', id: 'resource_1' }],
    });
  });

  it('prefers --file when stdin is also supplied', async () => {
    const process = await serve();
    const fileBody = request([{ op: 'create_goal', ref: 'file', data: GOAL }]);
    const file = await requestFile(fileBody);

    const result = await runCli(['apply', '--file', file, '--data-dir', process.dataDir], {
      input: request([{ op: 'create_topic', ref: 'stdin', data: { name: 'Ignored' } }]),
    });

    expect(result.code, result.output).toBe(0);
    expect(envelopeOf(result)).toEqual({
      applied: true,
      results: [{ change_index: 0, ref: 'file', id: 'goal_1' }],
    });
    const topics = (await (await process.fetch('/api/topics')).json()) as { items: unknown[] };
    expect(topics.items).toEqual([]);
  });

  it('applies a multi-change batch and maps request-local refs to permanent IDs', async () => {
    const process = await serve();
    const result = await apply(process, [
      { op: 'create_goal', ref: 'goal', data: GOAL },
      { op: 'create_period', ref: 'period', data: PERIOD },
      { op: 'create_resource', ref: 'resource', data: { title: 'Databases' } },
      { op: 'create_topic', ref: 'topic', data: { name: 'SQL' } },
      {
        op: 'create_commitment',
        ref: 'commitment',
        data: {
          title: 'Study databases',
          type: 'course',
          state: 'active',
          goal_ids: [{ ref: 'goal' }],
          period_ids: [{ ref: 'period' }],
          topic_ids: [{ ref: 'topic' }],
          main_resource_id: { ref: 'resource' },
        },
      },
      { op: 'update_goal', id: { ref: 'goal' }, data: { title: 'Ship the API' } },
    ]);

    expect(result.code, result.output).toBe(0);
    expect(result.stderr).toBe('');
    const write = envelopeOf(result);
    expect(write.applied).toBe(true);
    expect(write.results?.map((entry) => entry.change_index)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(write.results?.[0]).toEqual({
      change_index: 0,
      ref: 'goal',
      id: 'goal_1',
    });
    expect(write.results?.[1]?.id).toBe('period_1');
    expect(write.results?.[2]?.id).toBe('resource_1');
    expect(write.results?.[3]?.id).toBe('topic_1');
    expect(write.results?.[4]).toEqual({
      change_index: 4,
      ref: 'commitment',
      id: 'commitment_1',
    });
    expect(write.results?.[5]).toEqual({ change_index: 5, id: 'goal_1' });

    const view = await runCli(['goal', 'view', 'goal_1', '--data-dir', process.dataDir]);
    const goal = (JSON.parse(view.stdout) as { item: { title: string; commitments: unknown[] } })
      .item;
    expect(goal.title).toBe('Ship the API');
    expect(goal.commitments).toContainEqual(
      expect.objectContaining({ id: 'commitment_1', title: 'Study databases' }),
    );
  });

  it('saves nothing from a refused batch and reports its change_index', async () => {
    const process = await serve();
    const result = await apply(process, [
      { op: 'create_goal', ref: 'good', data: GOAL },
      { op: 'create_goal', ref: 'bad', data: { title: 'Missing the SMART components' } },
    ]);

    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    expect(envelopeOf(result)).toEqual({
      applied: false,
      errors: [
        {
          change_index: 1,
          code: 'VALIDATION_ERROR',
          message: expect.any(String),
        },
      ],
    });
    expect(result.stdout).not.toContain('read_token');

    const listed = await runCli(['goal', 'list', '--data-dir', process.dataDir]);
    expect((JSON.parse(listed.stdout) as { items: unknown[] }).items).toEqual([]);
  });

  it('lands a quick capture with no read tokens and no prior read', async () => {
    const process = await serve();
    const result = await apply(process, [
      { op: 'create_resource', data: { url: 'https://example.com/databases' } },
    ]);

    expect(result.code, result.output).toBe(0);
    expect(result.stderr).toBe('');
    expect(envelopeOf(result)).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'resource_1' }],
    });

    const resources = (await (await process.fetch('/api/resources')).json()) as {
      items: Array<{ id: string; url: string }>;
    };
    expect(resources.items).toEqual([
      expect.objectContaining({ id: 'resource_1', url: 'https://example.com/databases' }),
    ]);
  });

  it('bounces a stale write with STALE_READ and no replacement token', async () => {
    const process = await serve();
    await apply(process, [{ op: 'create_goal', ref: 'goal', data: GOAL }]);

    const viewed = await runCli(['goal', 'view', 'goal_1', '--data-dir', process.dataDir]);
    const token = (JSON.parse(viewed.stdout) as { read_token: string }).read_token;

    const first = await apply(
      process,
      [{ op: 'update_goal', id: 'goal_1', data: { title: 'First edit' } }],
      [token],
    );
    expect(first.code, first.output).toBe(0);

    const stale = await apply(
      process,
      [{ op: 'update_goal', id: 'goal_1', data: { title: 'Second edit' } }],
      [token],
    );
    expect(stale.code).toBe(1);
    expect(stale.stderr).toBe('');
    expect(envelopeOf(stale)).toEqual({
      applied: false,
      errors: [
        {
          change_index: 0,
          code: 'STALE_READ',
          message: expect.any(String),
        },
      ],
    });
    expect(stale.stdout).not.toContain('read_token');

    const after = await runCli(['goal', 'view', 'goal_1', '--data-dir', process.dataDir]);
    expect((JSON.parse(after.stdout) as { item: { title: string } }).item.title).toBe('First edit');
  });

  it('answers unparseable or empty input with usage text and exit 2 before starting a backend', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-apply-usage-'));
    cleanups.push(async () => {
      await rm(dataDir, { recursive: true, force: true });
    });

    const malformed = await runCli(['apply', '--data-dir', dataDir], { input: '{"changes": [' });
    expect(malformed.code).toBe(2);
    expect(malformed.stdout).toBe('');
    expect(malformed.stderr).toContain('blueprint apply');
    expect(malformed.stderr.toLowerCase()).toContain('parse');

    const empty = await runCli(['apply', '--data-dir', dataDir]);
    expect(empty.code).toBe(2);
    expect(empty.stdout).toBe('');
    expect(empty.stderr).toContain('blueprint apply');

    expect(existsSync(path.join(dataDir, 'backend.json'))).toBe(false);
  });

  it('returns the operations envelope for parseable input it rejects', async () => {
    const process = await serve();
    const result = await runCli(['apply', '--data-dir', process.dataDir], {
      input: request([]),
    });

    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    expect(envelopeOf(result)).toEqual({
      applied: false,
      errors: [
        {
          change_index: null,
          code: 'VALIDATION_ERROR',
          message: 'changes must be a non-empty array.',
        },
      ],
    });
  });

  it('keeps --dry-run, --yes, and --read-only as usage errors', async () => {
    for (const flag of ['--dry-run', '--yes', '--read-only']) {
      const result = await runCli(['apply', flag], { input: request([]) });

      expect(result.code, flag).toBe(2);
      expect(result.stdout, flag).toBe('');
      expect(result.stderr, flag).toContain(flag);
      expect(result.stderr, flag).toContain('blueprint apply');
    }
  });
});
