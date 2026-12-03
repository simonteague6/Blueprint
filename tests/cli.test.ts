import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli, startFakeBackend, startServe, type ServeProcess } from './harness.js';
import { startMcp, toolEnvelope, type McpClient } from './mcp-client.js';

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  .version as string;

const noDbImportsPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'no-db-imports.mjs',
);

interface OwnershipRecord {
  pid: number;
  port: number | null;
}

function readOwnership(dataDir: string): OwnershipRecord {
  return JSON.parse(readFileSync(path.join(dataDir, 'backend.json'), 'utf8')) as OwnershipRecord;
}

function envelopeOf(result: { stdout: string }): Record<string, unknown> {
  return JSON.parse(result.stdout) as Record<string, unknown>;
}

describe('blueprint CLI', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function temporaryDataDir(): Promise<string> {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-cli-'));
    cleanups.push(async () => {
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    });
    return dataDir;
  }

  async function serve(): Promise<ServeProcess> {
    const process = await startServe();
    cleanups.push(async () => {
      await process.stop();
      await rm(process.dataDir, { recursive: true, force: true });
    });
    return process;
  }

  async function adapter(dataDir: string): Promise<McpClient> {
    const client = startMcp(dataDir);
    cleanups.push(async () => {
      client.kill();
      await client.waitForExit(5_000).catch(() => undefined);
    });
    await client.initialize();
    return client;
  }

  async function createGoal(process: ServeProcess, title: string): Promise<void> {
    const response = await process.fetch('/api/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        read_tokens: [],
        changes: [
          {
            op: 'create_goal',
            data: {
              title,
              specific: 'A specific outcome.',
              measurable: 'A measurable result.',
              achievable: 'One month of evenings.',
              relevant: 'It matters to the learner.',
              target_timeframe: 'By the end of the month.',
            },
          },
        ],
      }),
    });
    const body = (await response.json()) as { applied?: boolean };
    expect(body.applied).toBe(true);
  }

  it('prints the package version and nothing else', async () => {
    const result = await runCli(['--version'], { timeoutMs: 10_000 });

    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`${packageVersion}\n`);
    expect(result.stderr).toBe('');
  });

  it('answers an unknown command with usage text on stderr and exit 2', async () => {
    const result = await runCli(['nope'], { timeoutMs: 10_000 });

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('nope');
    expect(result.stderr).toContain('blueprint --help');
  });

  it('answers an unknown flag with usage text on stderr and exit 2', async () => {
    const dataDir = await temporaryDataDir();
    const result = await runCli(['goal', 'list', '--wat', '--data-dir', dataDir]);

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--wat');
    expect(result.stderr).toContain('blueprint goal list');
  });

  it('answers a malformed --port as a usage error', async () => {
    const result = await runCli(['--port', 'abc', 'goal', 'list'], { timeoutMs: 10_000 });

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--port must be an integer');
    expect(result.stderr).toContain('blueprint --help');
  });

  it('answers a non-loopback --host as a usage error', async () => {
    const result = await runCli(['--host', '1.2.3.4', 'goal', 'list'], { timeoutMs: 10_000 });

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--host only accepts a loopback');
  });

  it('answers a blank --host as a usage error', async () => {
    const result = await runCli(['--host', '', 'goal', 'list'], { timeoutMs: 10_000 });

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--host must name an interface');
  });

  it('names the available verbs when a noun has no verb', async () => {
    const result = await runCli(['goal'], { timeoutMs: 10_000 });

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('goal list');
    expect(result.stderr).toContain('goal view');
  });

  it('lists the domain commands in top-level help', async () => {
    const result = await runCli(['--help'], { timeoutMs: 10_000 });

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('career-direction view');
    expect(result.stdout).toContain('goal list');
    expect(result.stdout).toContain('goal view');
    expect(result.stdout).toContain('serve');
  });

  it('answers a missing positional ID with usage text on stderr and exit 2', async () => {
    const dataDir = await temporaryDataDir();
    const result = await runCli(['goal', 'view', '--data-dir', dataDir]);

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('goal ID');
    expect(result.stderr).toContain('goal_1');
  });

  it('refuses a name in the positional ID slot as a usage error', async () => {
    const dataDir = await temporaryDataDir();
    const result = await runCli(['goal', 'view', 'Ship the backend', '--data-dir', dataDir]);

    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('not a goal ID');
    expect(result.stderr).toContain('goal list');
  });

  it('starts a backend for the first domain command and reuses it for the next', async () => {
    const dataDir = await temporaryDataDir();

    const career = await runCli(['career-direction', 'view', '--data-dir', dataDir], {
      nodeArgs: ['--import', noDbImportsPath],
      timeoutMs: 45_000,
    });
    expect(career.code, career.output).toBe(0);
    expect(career.stderr).toBe('');
    expect(envelopeOf(career)).toEqual({
      item: { id: 'career_direction', text: null },
      read_token: expect.any(String),
    });

    const owner = readOwnership(dataDir);
    expect(owner.port).toBeGreaterThan(0);

    const goals = await runCli(['goal', 'list', '--data-dir', dataDir], {
      timeoutMs: 20_000,
    });
    expect(goals.code, goals.output).toBe(0);
    expect(envelopeOf(goals)).toEqual({
      items: [],
      read_token: expect.any(String),
      next_cursor: null,
    });
    expect(readOwnership(dataDir).pid).toBe(owner.pid);
  });

  it('lists goals with the approved page envelope and pages by cursor', async () => {
    const process = await serve();
    await createGoal(process, 'Ship the API');
    await createGoal(process, 'Ship the CLI');
    await createGoal(process, 'Learn SQL');

    const full = await runCli(['goal', 'list', '--data-dir', process.dataDir]);
    expect(full.code, full.output).toBe(0);
    expect(full.stderr).toBe('');
    expect(envelopeOf(full)).toMatchObject({
      items: [
        { id: 'goal_1', title: 'Ship the API' },
        { id: 'goal_2', title: 'Ship the CLI' },
        { id: 'goal_3', title: 'Learn SQL' },
      ],
      read_token: expect.any(String),
      next_cursor: null,
    });

    const firstPage = await runCli(['goal', 'list', '--limit', '2', '--data-dir', process.dataDir]);
    const first = envelopeOf(firstPage);
    expect(first.items).toEqual([
      { id: 'goal_1', title: 'Ship the API' },
      { id: 'goal_2', title: 'Ship the CLI' },
    ]);
    expect(first.next_cursor).toEqual(expect.any(String));

    const secondPage = await runCli([
      'goal',
      'list',
      '--limit',
      '2',
      '--cursor',
      String(first.next_cursor),
      '--data-dir',
      process.dataDir,
    ]);
    expect(envelopeOf(secondPage)).toMatchObject({
      items: [{ id: 'goal_3', title: 'Learn SQL' }],
      next_cursor: null,
    });

    const queryPage = await runCli([
      'goal',
      'list',
      '--query',
      'ship',
      '--limit',
      '1',
      '--data-dir',
      process.dataDir,
    ]);
    const queried = envelopeOf(queryPage);
    expect(queried.items).toEqual([{ id: 'goal_1', title: 'Ship the API' }]);
    expect(queried.next_cursor).toEqual(expect.any(String));

    const foreign = await runCli([
      'goal',
      'list',
      '--query',
      'learn',
      '--limit',
      '1',
      '--cursor',
      String(queried.next_cursor),
      '--data-dir',
      process.dataDir,
    ]);
    expect(foreign.code).toBe(1);
    expect(foreign.stderr).toBe('');
    expect(envelopeOf(foreign)).toEqual({
      error: {
        code: 'INVALID_CURSOR',
        message: 'The cursor does not match this query. Start the list again.',
      },
    });
  });

  it('returns one goal detail envelope and exits 1 for a delivered error', async () => {
    const process = await serve();
    await createGoal(process, 'Ship the backend');

    const found = await runCli(['goal', 'view', 'goal_1', '--data-dir', process.dataDir]);
    expect(found.code, found.output).toBe(0);
    expect(found.stderr).toBe('');
    expect(envelopeOf(found)).toMatchObject({
      item: {
        id: 'goal_1',
        title: 'Ship the backend',
        specific: 'A specific outcome.',
        commitments: [],
      },
      read_token: expect.any(String),
    });

    const missing = await runCli(['goal', 'view', 'goal_999', '--data-dir', process.dataDir]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe('');
    expect(envelopeOf(missing)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
  });

  it('prints envelopes byte-identical to the MCP tool results', async () => {
    const process = await serve();
    await createGoal(process, 'Ship the API');
    await createGoal(process, 'Ship the CLI');
    const client = await adapter(process.dataDir);

    const cliList = await runCli([
      'goal',
      'list',
      '--query',
      'ship',
      '--limit',
      '1',
      '--data-dir',
      process.dataDir,
    ]);
    const mcpList = toolEnvelope(await client.callTool('list_goals', { query: 'ship', limit: 1 }));
    expect(cliList.stdout.trimEnd()).toBe(JSON.stringify(mcpList.envelope));

    const cliView = await runCli(['goal', 'view', 'goal_1', '--data-dir', process.dataDir]);
    const mcpView = toolEnvelope(await client.callTool('get_goal', { id: 'goal_1' }));
    expect(cliView.stdout.trimEnd()).toBe(JSON.stringify(mcpView.envelope));

    const cliCareer = await runCli(['career-direction', 'view', '--data-dir', process.dataDir]);
    const mcpCareer = toolEnvelope(await client.callTool('get_career_direction', {}));
    expect(cliCareer.stdout.trimEnd()).toBe(JSON.stringify(mcpCareer.envelope));
  });

  it('names both versions when the running backend is skewed', async () => {
    const dataDir = await temporaryDataDir();
    const fake = await startFakeBackend(dataDir, '9.9.9');
    cleanups.push(async () => {
      await fake.stop();
    });

    const result = await runCli(['goal', 'list', '--data-dir', dataDir]);

    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('version mismatch');
    expect(result.stderr).toContain(packageVersion);
    expect(result.stderr).toContain('9.9.9');
    expect(result.stderr).toContain('blueprint stop');
  });

  it('refuses clearly without hanging when the backend stops responding', async () => {
    const dataDir = await temporaryDataDir();
    const fake = await startFakeBackend(dataDir, packageVersion, 'stall');
    cleanups.push(async () => {
      await fake.stop();
    });

    const startedAt = Date.now();
    const result = await runCli(['goal', 'list', '--data-dir', dataDir], { timeoutMs: 15_000 });

    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('backend');
    expect(result.stderr).toContain('blueprint serve');
  });
});
