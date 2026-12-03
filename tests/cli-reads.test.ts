import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli, startServe, type ServeProcess } from './harness.js';
import { startMcp, toolEnvelope, type McpClient } from './mcp-client.js';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function localDay(offset = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const TODAY = localDay();

const evaluation = {
  review_date: localDay(-2),
  verdict: 'A good fit for the backend goal.',
  prerequisites: 'Basic SQL knowledge.',
  overlap: 'Some familiar SQL concepts.',
  cost_time: 'Free. About eight hours.',
  inspected: [{ label: 'Course syllabus', url: 'https://example.com/databases/syllabus' }],
  not_inspected: 'Exercises were not reviewed.',
  revisit: null,
};

function envelopeOf(result: { stdout: string }): Record<string, unknown> {
  return JSON.parse(result.stdout) as Record<string, unknown>;
}

function idsOf(envelope: Record<string, unknown>): string[] {
  return (envelope.items as Array<{ id: string }>).map((item) => item.id);
}

const invalidCursor = {
  error: {
    code: 'INVALID_CURSOR',
    message: 'The cursor does not match this query. Start the list again.',
  },
};

describe('blueprint CLI reads', () => {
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

  async function adapter(dataDir: string): Promise<McpClient> {
    const client = startMcp(dataDir);
    cleanups.push(async () => {
      client.kill();
      await client.waitForExit(5_000).catch(() => undefined);
    });
    await client.initialize();
    return client;
  }

  async function seed(process: ServeProcess): Promise<Record<string, string>> {
    const goal = (title: string) => ({
      title,
      specific: 'Specific',
      measurable: 'Measurable',
      achievable: 'Achievable',
      relevant: 'Relevant',
      target_timeframe: 'This year',
    });

    const changes = [
      { op: 'create_goal', ref: 'g_backend', data: goal('Build a production-ready backend') },
      { op: 'create_goal', ref: 'g_other', data: goal('Ship a personal site') },
      {
        op: 'create_period',
        ref: 'p_current',
        data: {
          name: 'Current semester',
          start_date: localDay(-30),
          end_date: localDay(30),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'p_past',
        data: {
          name: 'Past semester',
          start_date: localDay(-200),
          end_date: localDay(-100),
          university: true,
        },
      },
      {
        op: 'create_period',
        ref: 'p_personal',
        data: {
          name: 'Personal plan',
          start_date: localDay(-30),
          end_date: localDay(30),
          university: false,
        },
      },
      { op: 'create_topic', ref: 't_sql', data: { name: 'SQL' } },
      {
        op: 'create_topic',
        ref: 't_child',
        data: { name: 'SQL joins', parent_id: { ref: 't_sql' } },
      },
      {
        op: 'create_resource',
        ref: 'r_main',
        data: {
          title: 'Introduction to databases',
          url: 'https://example.com/databases',
          note: 'Recommended in chat.',
          latest_evaluation: evaluation,
        },
      },
      {
        op: 'create_resource',
        ref: 'r_secondary',
        data: { title: 'SQL reference', url: 'https://example.com/sql-reference' },
      },
      { op: 'create_resource', ref: 'r_titleless', data: { url: 'https://example.com/untitled' } },
      {
        op: 'create_commitment',
        ref: 'c_active',
        data: {
          title: 'Backend foundations',
          type: 'course',
          state: 'active',
          scope: 'Chapters 1 to 6',
          resume_note: 'Finished chapter 3.',
          workload: 'medium',
          started_date: localDay(-20),
          goal_ids: [{ ref: 'g_backend' }],
          period_ids: [{ ref: 'p_current' }],
          topic_ids: [{ ref: 't_sql' }],
          main_resource_id: { ref: 'r_main' },
          supporting_resource_ids: [{ ref: 'r_secondary' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'c_planned_uni',
        data: {
          title: 'Database systems',
          type: 'university_course',
          state: 'planned',
          course_code: 'CS 101',
          credits: 350,
          goal_ids: [{ ref: 'g_backend' }],
          period_ids: [{ ref: 'p_current' }],
          main_resource_id: { ref: 'r_main' },
        },
      },
      {
        op: 'create_commitment',
        ref: 'c_completed_uni',
        data: {
          title: 'Algorithms',
          type: 'university_course',
          state: 'completed',
          finished_date: localDay(-50),
          credits: 500,
          period_ids: [{ ref: 'p_current' }, { ref: 'p_past' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'c_unknown_credits',
        data: {
          title: 'Networks',
          type: 'university_course',
          state: 'active',
          period_ids: [{ ref: 'p_current' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'c_dropped_uni',
        data: {
          title: 'Dropped course',
          type: 'university_course',
          state: 'dropped',
          finished_date: localDay(-50),
          credits: 900,
          period_ids: [{ ref: 'p_current' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'c_past_active',
        data: {
          title: 'Reading backlog',
          type: 'reading',
          state: 'active',
          period_ids: [{ ref: 'p_past' }],
          topic_ids: [{ ref: 't_child' }],
          supporting_resource_ids: [{ ref: 'r_secondary' }],
        },
      },
      {
        op: 'create_commitment',
        ref: 'c_other',
        data: {
          title: 'Frontend project',
          type: 'project',
          state: 'planned',
          goal_ids: [{ ref: 'g_other' }],
          period_ids: [{ ref: 'p_personal' }],
        },
      },
    ];

    const response = await process.fetch('/api/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ read_tokens: [], changes }),
    });
    const body = (await response.json()) as {
      applied: boolean;
      results: Array<{ ref?: string; id: string }>;
    };
    expect(body.applied).toBe(true);
    return Object.fromEntries(
      body.results.flatMap((result) =>
        result.ref === undefined ? [] : [[result.ref, result.id] as const],
      ),
    );
  }

  /** Runs one CLI read and proves its stdout is the MCP tool's envelope, byte for byte. */
  async function sameAsMcp(
    client: McpClient,
    tool: string,
    mcpArgs: Record<string, unknown>,
    cliArgs: string[],
    dataDir: string,
  ): Promise<Record<string, unknown>> {
    const cli = await runCli([...cliArgs, '--data-dir', dataDir]);
    expect(cli.code, cli.output).toBe(0);
    expect(cli.stderr).toBe('');
    const mcp = toolEnvelope(await client.callTool(tool, mcpArgs));
    expect(mcp.isError).toBe(false);
    expect(cli.stdout.trimEnd()).toBe(JSON.stringify(mcp.envelope));
    return envelopeOf(cli);
  }

  it('orients with the overview envelope', async () => {
    const process = await serve();
    const ids = await seed(process);
    const client = await adapter(process.dataDir);

    const overview = await sameAsMcp(client, 'get_overview', {}, ['overview'], process.dataDir);
    expect(overview).toMatchObject({
      item: {
        career_direction: null,
        goals: {
          total: 2,
          items: [
            { id: ids.g_backend, title: 'Build a production-ready backend' },
            { id: ids.g_other, title: 'Ship a personal site' },
          ],
        },
        active_commitments: {
          total: 3,
          items: [
            { id: ids.c_active, title: 'Backend foundations', state: 'active' },
            { id: ids.c_unknown_credits, title: 'Networks', state: 'active' },
            { id: ids.c_past_active, title: 'Reading backlog', state: 'active' },
          ],
        },
        commitment_counts: { planned: 2, active: 3, paused: 0, completed: 1, dropped: 1 },
        periods: {
          total: 3,
          current: { total: 2 },
          notice_count: 3,
        },
        knowledge: {
          total_topics: 2,
          total_roots: 1,
          roots: [{ id: ids.t_sql, name: 'SQL', proficiency: null }],
        },
        resources: { total: 3, evaluated: 1 },
      },
      read_token: expect.any(String),
    });
  });

  it('maps every commitment list flag and returns linked detail and errors unchanged', async () => {
    const process = await serve();
    const ids = await seed(process);
    const client = await adapter(process.dataDir);
    const list = (cliArgs: string[], mcpArgs: Record<string, unknown> = {}) =>
      sameAsMcp(
        client,
        'list_commitments',
        mcpArgs,
        ['commitment', 'list', ...cliArgs],
        process.dataDir,
      );

    expect(idsOf(await list([], {}))).toEqual([
      ids.c_active,
      ids.c_planned_uni,
      ids.c_completed_uni,
      ids.c_unknown_credits,
      ids.c_dropped_uni,
      ids.c_past_active,
      ids.c_other,
    ]);
    expect(idsOf(await list(['--query', 'BACKEND'], { query: 'BACKEND' }))).toEqual([ids.c_active]);
    expect(idsOf(await list(['--state', 'active'], { state: 'active' }))).toEqual([
      ids.c_active,
      ids.c_unknown_credits,
      ids.c_past_active,
    ]);
    expect(
      idsOf(await list(['--type', 'university_course'], { type: 'university_course' })),
    ).toEqual([ids.c_planned_uni, ids.c_completed_uni, ids.c_unknown_credits, ids.c_dropped_uni]);
    expect(idsOf(await list(['--goal-id', ids.g_backend!], { goal_id: ids.g_backend }))).toEqual([
      ids.c_active,
      ids.c_planned_uni,
    ]);
    expect(
      idsOf(await list(['--period-id', ids.p_current!], { period_id: ids.p_current })),
    ).toEqual([
      ids.c_active,
      ids.c_planned_uni,
      ids.c_completed_uni,
      ids.c_unknown_credits,
      ids.c_dropped_uni,
    ]);
    expect(
      idsOf(await list(['--resource-id', ids.r_secondary!], { resource_id: ids.r_secondary })),
    ).toEqual([ids.c_active, ids.c_past_active]);
    expect(idsOf(await list(['--topic-id', ids.t_sql!], { topic_id: ids.t_sql }))).toEqual([
      ids.c_active,
    ]);

    const first = await list(['--limit', '2'], { limit: 2 });
    expect(idsOf(first)).toEqual([ids.c_active, ids.c_planned_uni]);
    expect(first.next_cursor).toEqual(expect.any(String));
    const second = await list(['--limit', '2', '--cursor', String(first.next_cursor)], {
      limit: 2,
      cursor: first.next_cursor,
    });
    expect(idsOf(second)).toEqual([ids.c_completed_uni, ids.c_unknown_credits]);

    const activePage = await list(['--state', 'active', '--limit', '1'], {
      state: 'active',
      limit: 1,
    });
    const foreign = await runCli([
      'commitment',
      'list',
      '--state',
      'planned',
      '--limit',
      '1',
      '--cursor',
      String(activePage.next_cursor),
      '--data-dir',
      process.dataDir,
    ]);
    expect(foreign.code).toBe(1);
    expect(foreign.stderr).toBe('');
    expect(envelopeOf(foreign)).toEqual(invalidCursor);

    const detail = await sameAsMcp(
      client,
      'get_commitment',
      { id: ids.c_active },
      ['commitment', 'view', ids.c_active!],
      process.dataDir,
    );
    expect(detail.item).toEqual({
      id: ids.c_active,
      title: 'Backend foundations',
      type: 'course',
      state: 'active',
      scope: 'Chapters 1 to 6',
      resume_note: 'Finished chapter 3.',
      workload: 'medium',
      started_date: localDay(-20),
      finished_date: null,
      course_code: null,
      credits: null,
      goals: [{ id: ids.g_backend, title: 'Build a production-ready backend' }],
      periods: [{ id: ids.p_current, name: 'Current semester' }],
      topics: [{ id: ids.t_sql, name: 'SQL' }],
      resources: [
        { id: ids.r_main, title: 'Introduction to databases', role: 'main' },
        { id: ids.r_secondary, title: 'SQL reference', role: 'supporting' },
      ],
      notices: [],
    });

    const missing = await runCli([
      'commitment',
      'view',
      'commitment_999',
      '--data-dir',
      process.dataDir,
    ]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe('');
    expect(envelopeOf(missing)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });

    const named = await runCli([
      'commitment',
      'view',
      'Backend foundations',
      '--data-dir',
      process.dataDir,
    ]);
    expect(named.code).toBe(2);
    expect(named.stdout).toBe('');
    expect(named.stderr).toContain('not a commitment ID');
  });

  it('maps every period list flag and passes notices and university totals through', async () => {
    const process = await serve();
    const ids = await seed(process);
    const client = await adapter(process.dataDir);
    const list = (cliArgs: string[], mcpArgs: Record<string, unknown> = {}) =>
      sameAsMcp(client, 'list_periods', mcpArgs, ['period', 'list', ...cliArgs], process.dataDir);

    const all = await list([], {});
    expect(all.items).toEqual([
      {
        id: ids.p_current,
        name: 'Current semester',
        start_date: localDay(-30),
        end_date: localDay(30),
        university: true,
      },
      {
        id: ids.p_past,
        name: 'Past semester',
        start_date: localDay(-200),
        end_date: localDay(-100),
        university: true,
      },
      {
        id: ids.p_personal,
        name: 'Personal plan',
        start_date: localDay(-30),
        end_date: localDay(30),
        university: false,
      },
    ]);
    expect(all).not.toHaveProperty('university_grand_total');

    expect(idsOf(await list(['--query', 'semester'], { query: 'semester' }))).toEqual([
      ids.p_current,
      ids.p_past,
    ]);
    expect(idsOf(await list(['--current'], { current: true }))).toEqual([
      ids.p_current,
      ids.p_personal,
    ]);
    expect(idsOf(await list(['--current', 'false'], { current: false }))).toEqual([ids.p_past]);
    const university = await list(['--university'], { university: true });
    expect(idsOf(university)).toEqual([ids.p_current, ids.p_past]);
    expect(university.university_grand_total).toEqual({ credits: 850, missing: 1 });
    expect(idsOf(await list(['--university', 'false'], { university: false }))).toEqual([
      ids.p_personal,
    ]);

    const first = await list(['--current', 'true', '--limit', '1'], { current: true, limit: 1 });
    expect(first.next_cursor).toEqual(expect.any(String));
    const foreign = await runCli([
      'period',
      'list',
      '--university',
      'true',
      '--cursor',
      String(first.next_cursor),
      '--data-dir',
      process.dataDir,
    ]);
    expect(foreign.code).toBe(1);
    expect(foreign.stderr).toBe('');
    expect(envelopeOf(foreign)).toEqual(invalidCursor);

    const detail = await sameAsMcp(
      client,
      'get_period',
      { id: ids.p_current },
      ['period', 'view', ids.p_current!],
      process.dataDir,
    );
    expect(detail.item).toEqual({
      id: ids.p_current,
      name: 'Current semester',
      start_date: localDay(-30),
      end_date: localDay(30),
      university: true,
      commitments: [
        { id: ids.c_active, title: 'Backend foundations', type: 'course', notice: null },
        {
          id: ids.c_planned_uni,
          title: 'Database systems',
          type: 'university_course',
          notice: 'not_started',
          credits: 350,
        },
        {
          id: ids.c_completed_uni,
          title: 'Algorithms',
          type: 'university_course',
          notice: null,
          credits: 500,
        },
        {
          id: ids.c_unknown_credits,
          title: 'Networks',
          type: 'university_course',
          notice: null,
          credits: null,
        },
        {
          id: ids.c_dropped_uni,
          title: 'Dropped course',
          type: 'university_course',
          notice: null,
          credits: 900,
        },
      ],
      university_totals: { credits: 850, missing: 1 },
    });

    const missing = await runCli(['period', 'view', 'period_999', '--data-dir', process.dataDir]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe('');
    expect(envelopeOf(missing)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This period no longer exists.' },
    });
  });

  it('maps every resource list flag and returns the latest evaluation on detail', async () => {
    const process = await serve();
    const ids = await seed(process);
    const client = await adapter(process.dataDir);
    const list = (cliArgs: string[], mcpArgs: Record<string, unknown> = {}) =>
      sameAsMcp(
        client,
        'list_resources',
        mcpArgs,
        ['resource', 'list', ...cliArgs],
        process.dataDir,
      );

    const all = await list([], {});
    expect(all.items).toEqual([
      {
        id: ids.r_main,
        title: 'Introduction to databases',
        url: 'https://example.com/databases',
        saved_date: TODAY,
        evaluated: true,
      },
      {
        id: ids.r_secondary,
        title: 'SQL reference',
        url: 'https://example.com/sql-reference',
        saved_date: TODAY,
        evaluated: false,
      },
      {
        id: ids.r_titleless,
        title: null,
        url: 'https://example.com/untitled',
        saved_date: TODAY,
        evaluated: false,
      },
    ]);
    expect(idsOf(await list(['--query', 'databases'], { query: 'databases' }))).toEqual([
      ids.r_main,
    ]);
    expect(
      idsOf(
        await list(['--url', 'https://example.com/untitled'], {
          url: 'https://example.com/untitled',
        }),
      ),
    ).toEqual([ids.r_titleless]);
    expect(idsOf(await list(['--evaluated'], { evaluated: true }))).toEqual([ids.r_main]);
    expect(idsOf(await list(['--evaluated', 'false'], { evaluated: false }))).toEqual([
      ids.r_secondary,
      ids.r_titleless,
    ]);

    const first = await list(['--limit', '1'], { limit: 1 });
    expect(first.next_cursor).toEqual(expect.any(String));
    const foreign = await runCli([
      'resource',
      'list',
      '--query',
      'sql',
      '--limit',
      '1',
      '--cursor',
      String(first.next_cursor),
      '--data-dir',
      process.dataDir,
    ]);
    expect(foreign.code).toBe(1);
    expect(foreign.stderr).toBe('');
    expect(envelopeOf(foreign)).toEqual(invalidCursor);

    const detail = await sameAsMcp(
      client,
      'get_resource',
      { id: ids.r_main },
      ['resource', 'view', ids.r_main!],
      process.dataDir,
    );
    expect(detail.item).toEqual({
      id: ids.r_main,
      title: 'Introduction to databases',
      url: 'https://example.com/databases',
      note: 'Recommended in chat.',
      saved_date: TODAY,
      latest_evaluation: evaluation,
      commitments: [
        { id: ids.c_active, title: 'Backend foundations', state: 'active', role: 'main' },
        { id: ids.c_planned_uni, title: 'Database systems', state: 'planned', role: 'main' },
      ],
    });

    const missing = await runCli([
      'resource',
      'view',
      'resource_999',
      '--data-dir',
      process.dataDir,
    ]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe('');
    expect(envelopeOf(missing)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
  });

  it('maps every topic list flag and returns the branch detail and errors unchanged', async () => {
    const process = await serve();
    const ids = await seed(process);
    const client = await adapter(process.dataDir);
    const list = (cliArgs: string[], mcpArgs: Record<string, unknown> = {}) =>
      sameAsMcp(client, 'list_topics', mcpArgs, ['topic', 'list', ...cliArgs], process.dataDir);

    const roots = await list([], {});
    expect(roots.items).toEqual([
      {
        id: ids.t_sql,
        name: 'SQL',
        path: 'SQL',
        proficiency: null,
        has_children: true,
      },
    ]);
    expect(idsOf(await list(['--query', 'joins'], { query: 'joins' }))).toEqual([ids.t_child]);
    expect(idsOf(await list(['--parent-id', ids.t_sql!], { parent_id: ids.t_sql }))).toEqual([
      ids.t_child,
    ]);
    const branch = await list(['--subtree-id', ids.t_sql!], { subtree_id: ids.t_sql });
    expect(branch.items).toEqual([
      {
        id: ids.t_sql,
        name: 'SQL',
        path: 'SQL',
        proficiency: null,
        has_children: true,
      },
      {
        id: ids.t_child,
        name: 'SQL joins',
        path: 'SQL/SQL joins',
        proficiency: null,
        has_children: false,
      },
    ]);

    const first = await list(['--subtree-id', ids.t_sql!, '--limit', '1'], {
      subtree_id: ids.t_sql,
      limit: 1,
    });
    expect(idsOf(first)).toEqual([ids.t_sql]);
    expect(first.next_cursor).toEqual(expect.any(String));
    const second = await list(
      ['--subtree-id', ids.t_sql!, '--limit', '1', '--cursor', String(first.next_cursor)],
      { subtree_id: ids.t_sql, limit: 1, cursor: first.next_cursor },
    );
    expect(idsOf(second)).toEqual([ids.t_child]);

    const foreign = await runCli([
      'topic',
      'list',
      '--parent-id',
      ids.t_sql!,
      '--cursor',
      String(first.next_cursor),
      '--data-dir',
      process.dataDir,
    ]);
    expect(foreign.code).toBe(1);
    expect(foreign.stderr).toBe('');
    expect(envelopeOf(foreign)).toEqual(invalidCursor);

    const detail = await sameAsMcp(
      client,
      'get_topic',
      { id: ids.t_sql },
      ['topic', 'view', ids.t_sql!],
      process.dataDir,
    );
    expect(detail.item).toEqual({
      id: ids.t_sql,
      name: 'SQL',
      proficiency: null,
      parent: null,
      children: [{ id: ids.t_child, name: 'SQL joins' }],
      commitments: [{ id: ids.c_active, title: 'Backend foundations' }],
    });

    const missing = await runCli(['topic', 'view', 'topic_999', '--data-dir', process.dataDir]);
    expect(missing.code).toBe(1);
    expect(missing.stderr).toBe('');
    expect(envelopeOf(missing)).toEqual({
      error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
    });
  });

  it('lists every read command and its flags in help', async () => {
    const top = await runCli(['--help']);
    expect(top.code).toBe(0);
    for (const command of [
      'overview',
      'commitment list',
      'commitment view',
      'period list',
      'period view',
      'resource list',
      'resource view',
      'topic list',
      'topic view',
    ]) {
      expect(top.stdout).toContain(command);
    }

    const flags: Array<[string[], string[]]> = [
      [
        ['commitment', 'list'],
        [
          'query',
          'limit',
          'cursor',
          'state',
          'type',
          'goal-id',
          'period-id',
          'resource-id',
          'topic-id',
        ],
      ],
      [
        ['period', 'list'],
        ['query', 'limit', 'cursor', 'current', 'university'],
      ],
      [
        ['resource', 'list'],
        ['query', 'limit', 'cursor', 'url', 'evaluated'],
      ],
      [
        ['topic', 'list'],
        ['query', 'limit', 'cursor', 'parent-id', 'subtree-id'],
      ],
    ];
    for (const [path, names] of flags) {
      const help = await runCli([...path, '--help']);
      expect(help.code).toBe(0);
      for (const name of names) expect(help.stdout).toContain(`--${name}`);
    }
  });
});
