import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli } from './harness.js';
import { startMcp, toolEnvelope, type McpClient, type ToolCallOutcome } from './mcp-client.js';

const DESCRIPTIONS: Record<string, string> = {
  list_commitments:
    'Find commitment summaries by title, state, type, or linked goal, period, resource, or topic. Results are paged; their read token covers shown records.',
  get_commitment:
    "Get a commitment's fields, dates, applicable university details, linked references, and read token. Linked resource references provide freshness evidence; resource details contain evaluations.",
  list_periods:
    'Find period summaries by name, current dates, or university marking. Results are paged; their read token covers shown records.',
  get_period:
    "Get a period's own fields, short linked-record references, and current read token. Period deletion removes placements, not commitments.",
  list_resources:
    'Find resource summaries by title, exact stored URL, or evaluation presence; results are paged and their read token covers shown records. Saving a resource does not create a commitment.',
  get_resource:
    "Get a resource's own fields, latest evaluation, short linked-record references, and current read token. There is no evaluation history.",
};

const COLLECTION_TOOLS = Object.keys(DESCRIPTIONS);

interface ToolListing {
  name: string;
  description: string;
  inputSchema: {
    properties?: Record<string, { description?: string }>;
    required?: string[];
    description?: string;
  };
  annotations?: { readOnlyHint?: boolean };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The learner's local calendar day, matching the server's clock. */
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

function noReadToken(envelope: unknown): void {
  expect(JSON.stringify(envelope)).not.toContain('read_token');
}

describe('mcp collections', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function temporaryDataDir(): Promise<string> {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-mcp-collections-'));
    cleanups.push(async () => {
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    });
    return dataDir;
  }

  async function adapter(dataDir: string): Promise<McpClient> {
    const client = startMcp(dataDir);
    cleanups.push(async () => {
      client.kill();
      await client.waitForExit(5_000).catch(() => undefined);
    });
    return client;
  }

  async function connected(): Promise<{ client: McpClient }> {
    const dataDir = await temporaryDataDir();
    const client = await adapter(dataDir);
    await client.initialize();
    return { client };
  }

  async function call(
    client: McpClient,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<ToolCallOutcome> {
    return toolEnvelope(await client.callTool(name, args));
  }

  async function seed(
    client: McpClient,
    changes: Array<Record<string, unknown>>,
  ): Promise<Record<string, string>> {
    const result = await call(client, 'apply_changes', { read_tokens: [], changes });
    expect(result.isError).toBe(false);
    const envelope = result.envelope as {
      applied: boolean;
      results: Array<{ ref?: string; id: string }>;
    };
    expect(envelope.applied).toBe(true);
    return Object.fromEntries(
      envelope.results
        .filter((item) => item.ref !== undefined)
        .map((item) => [item.ref as string, item.id]),
    );
  }

  function seedDatasetChanges(): Array<Record<string, unknown>> {
    const goal = (title: string) => ({
      title,
      specific: 'Specific',
      measurable: 'Measurable',
      achievable: 'Achievable',
      relevant: 'Relevant',
      target_timeframe: 'This year',
    });

    return [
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
  }

  async function seeded(client: McpClient): Promise<Record<string, string>> {
    const ids = await seed(client, seedDatasetChanges());
    for (const name of [
      'g_backend',
      'g_other',
      'p_current',
      'p_past',
      'p_personal',
      't_sql',
      't_child',
      'r_main',
      'r_secondary',
      'r_titleless',
      'c_active',
      'c_planned_uni',
      'c_completed_uni',
      'c_unknown_credits',
      'c_dropped_uni',
      'c_past_active',
      'c_other',
    ]) {
      expect(ids[name], `${name} was created`).toEqual(expect.any(String));
    }
    return ids;
  }

  function commitmentIds(outcome: ToolCallOutcome): string[] {
    return (outcome.envelope.items as Array<{ id: string }>).map((item) => item.id);
  }

  function periodIds(outcome: ToolCallOutcome): string[] {
    return (outcome.envelope.items as Array<{ id: string }>).map((item) => item.id);
  }

  function resourceIds(outcome: ToolCallOutcome): string[] {
    return (outcome.envelope.items as Array<{ id: string }>).map((item) => item.id);
  }

  it('lists the six collection tools with the approved descriptions and read-only annotations', async () => {
    const { client } = await connected();
    const listed = (await client.listTools()).result as { tools: ToolListing[] };
    const byName = new Map(listed.tools.map((tool) => [tool.name, tool]));

    for (const name of COLLECTION_TOOLS) {
      const tool = byName.get(name);
      expect(tool, `${name} is listed`).toBeDefined();
      expect(tool?.description).toBe(DESCRIPTIONS[name]);
      expect(tool?.description.split(/\s+/).length).toBeLessThanOrEqual(45);
      expect(tool?.annotations).toEqual({ readOnlyHint: true });
    }

    const properties = (name: string) =>
      Object.keys(byName.get(name)?.inputSchema.properties ?? {});
    expect(properties('list_commitments')).toEqual([
      'query',
      'limit',
      'cursor',
      'state',
      'type',
      'goal_id',
      'period_id',
      'resource_id',
      'topic_id',
    ]);
    expect(properties('get_commitment')).toEqual(['id']);
    expect(properties('list_periods')).toEqual([
      'query',
      'limit',
      'cursor',
      'current',
      'university',
    ]);
    expect(properties('get_period')).toEqual(['id']);
    expect(properties('list_resources')).toEqual(['query', 'limit', 'cursor', 'url', 'evaluated']);
    expect(properties('get_resource')).toEqual(['id']);

    for (const name of ['get_commitment', 'get_period', 'get_resource']) {
      expect(byName.get(name)?.inputSchema.required).toEqual(['id']);
    }

    const evaluated =
      byName.get('list_resources')?.inputSchema.properties?.evaluated?.description ?? '';
    expect(evaluated).toContain('compact dated latest evaluation');
    expect(evaluated).toContain('does not select or change a commitment');
    expect(byName.get('get_resource')?.inputSchema.description).toContain(
      'does not select or change a commitment',
    );
  });

  it('filters commitment summaries by query, state, type, and linked records', async () => {
    const { client } = await connected();
    const ids = await seeded(client);

    const all = await call(client, 'list_commitments');
    expect(all.isError).toBe(false);
    expect(commitmentIds(all)).toEqual([
      ids.c_active,
      ids.c_planned_uni,
      ids.c_completed_uni,
      ids.c_unknown_credits,
      ids.c_dropped_uni,
      ids.c_past_active,
      ids.c_other,
    ]);
    expect(all.envelope.read_token).toEqual(expect.any(String));
    expect(all.envelope.next_cursor).toBeNull();

    expect(commitmentIds(await call(client, 'list_commitments', { query: 'BACKEND' }))).toEqual([
      ids.c_active,
    ]);
    expect(commitmentIds(await call(client, 'list_commitments', { state: 'active' }))).toEqual([
      ids.c_active,
      ids.c_unknown_credits,
      ids.c_past_active,
    ]);
    expect(
      commitmentIds(await call(client, 'list_commitments', { type: 'university_course' })),
    ).toEqual([ids.c_planned_uni, ids.c_completed_uni, ids.c_unknown_credits, ids.c_dropped_uni]);
    expect(
      commitmentIds(await call(client, 'list_commitments', { goal_id: ids.g_backend })),
    ).toEqual([ids.c_active, ids.c_planned_uni]);
    expect(
      commitmentIds(await call(client, 'list_commitments', { period_id: ids.p_current })),
    ).toEqual([
      ids.c_active,
      ids.c_planned_uni,
      ids.c_completed_uni,
      ids.c_unknown_credits,
      ids.c_dropped_uni,
    ]);
    expect(
      commitmentIds(await call(client, 'list_commitments', { resource_id: ids.r_secondary })),
    ).toEqual([ids.c_active, ids.c_past_active]);
    expect(commitmentIds(await call(client, 'list_commitments', { topic_id: ids.t_sql }))).toEqual([
      ids.c_active,
    ]);
    expect(
      commitmentIds(await call(client, 'list_commitments', { topic_id: ids.t_child })),
    ).toEqual([ids.c_past_active]);
    expect(
      commitmentIds(await call(client, 'list_commitments', { state: 'active', type: 'reading' })),
    ).toEqual([ids.c_past_active]);
    expect(commitmentIds(await call(client, 'list_commitments', { query: 'missing' }))).toEqual([]);
  });

  it('returns commitment details with linked references and gathered notices', async () => {
    const { client } = await connected();
    const ids = await seeded(client);

    const active = await call(client, 'get_commitment', { id: ids.c_active });
    expect(active.isError).toBe(false);
    expect(active.envelope).toEqual({
      item: {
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
      },
      read_token: expect.any(String),
    });

    const leftover = await call(client, 'get_commitment', { id: ids.c_past_active });
    expect(leftover.envelope.item).toMatchObject({
      notices: [{ type: 'ended_leftover', period: { id: ids.p_past, name: 'Past semester' } }],
      resources: [{ id: ids.r_secondary, title: 'SQL reference', role: 'supporting' }],
    });

    const notStarted = await call(client, 'get_commitment', { id: ids.c_planned_uni });
    expect(notStarted.envelope.item).toMatchObject({
      course_code: 'CS 101',
      credits: 350,
      notices: [{ type: 'not_started', period: { id: ids.p_current, name: 'Current semester' } }],
    });

    const missing = await call(client, 'get_commitment', { id: 'commitment_999' });
    expect(missing.isError).toBe(true);
    expect(missing.envelope).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });
    noReadToken(missing.envelope);
  });

  it('filters periods and passes computed notices, credits, and university totals through', async () => {
    const { client } = await connected();
    const ids = await seeded(client);

    const all = await call(client, 'list_periods');
    expect(all.isError).toBe(false);
    expect(all.envelope.items).toEqual([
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
    expect(all.envelope).not.toHaveProperty('university_grand_total');

    expect(periodIds(await call(client, 'list_periods', { current: true }))).toEqual([
      ids.p_current,
      ids.p_personal,
    ]);
    expect(
      periodIds(await call(client, 'list_periods', { current: true, university: true })),
    ).toEqual([ids.p_current]);

    const university = await call(client, 'list_periods', { university: true });
    expect(periodIds(university)).toEqual([ids.p_current, ids.p_past]);
    expect(university.envelope.university_grand_total).toEqual({ credits: 850, missing: 1 });

    expect(periodIds(await call(client, 'list_periods', { university: false }))).toEqual([
      ids.p_personal,
    ]);
    expect(periodIds(await call(client, 'list_periods', { query: 'semester' }))).toEqual([
      ids.p_current,
      ids.p_past,
    ]);
    expect(periodIds(await call(client, 'list_periods', { query: 'missing' }))).toEqual([]);

    const current = await call(client, 'get_period', { id: ids.p_current });
    expect(current.isError).toBe(false);
    expect(current.envelope).toEqual({
      item: {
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
      },
      read_token: expect.any(String),
    });

    const past = await call(client, 'get_period', { id: ids.p_past });
    expect(past.envelope.item).toEqual({
      id: ids.p_past,
      name: 'Past semester',
      start_date: localDay(-200),
      end_date: localDay(-100),
      university: true,
      commitments: [
        {
          id: ids.c_completed_uni,
          title: 'Algorithms',
          type: 'university_course',
          notice: null,
          credits: 500,
        },
        {
          id: ids.c_past_active,
          title: 'Reading backlog',
          type: 'reading',
          notice: 'ended_leftover',
        },
      ],
      university_totals: { credits: 500, missing: 0 },
    });

    const personal = await call(client, 'get_period', { id: ids.p_personal });
    expect(personal.envelope.item).toMatchObject({
      commitments: [
        { id: ids.c_other, title: 'Frontend project', type: 'project', notice: 'not_started' },
      ],
    });
    expect(personal.envelope.item).not.toHaveProperty('university_totals');

    const missing = await call(client, 'get_period', { id: 'period_999' });
    expect(missing.isError).toBe(true);
    expect(missing.envelope).toEqual({
      error: { code: 'NOT_FOUND', message: 'This period no longer exists.' },
    });
    noReadToken(missing.envelope);
  });

  it('filters resources by title, exact URL, and evaluation presence, and returns latest-only detail', async () => {
    const { client } = await connected();
    const ids = await seeded(client);

    const all = await call(client, 'list_resources');
    expect(all.isError).toBe(false);
    expect(all.envelope.items).toEqual([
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

    expect(resourceIds(await call(client, 'list_resources', { query: 'databases' }))).toEqual([
      ids.r_main,
    ]);
    expect(
      resourceIds(await call(client, 'list_resources', { url: 'https://example.com/untitled' })),
    ).toEqual([ids.r_titleless]);
    expect(resourceIds(await call(client, 'list_resources', { evaluated: true }))).toEqual([
      ids.r_main,
    ]);
    expect(resourceIds(await call(client, 'list_resources', { evaluated: false }))).toEqual([
      ids.r_secondary,
      ids.r_titleless,
    ]);
    expect(resourceIds(await call(client, 'list_resources', { query: 'missing' }))).toEqual([]);
    expect(
      resourceIds(await call(client, 'list_resources', { url: 'https://example.com/missing' })),
    ).toEqual([]);

    const main = await call(client, 'get_resource', { id: ids.r_main });
    expect(main.isError).toBe(false);
    expect(main.envelope).toEqual({
      item: {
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
      },
      read_token: expect.any(String),
    });

    const secondary = await call(client, 'get_resource', { id: ids.r_secondary });
    expect(secondary.envelope.item).toMatchObject({
      latest_evaluation: null,
      commitments: [
        {
          id: ids.c_active,
          title: 'Backend foundations',
          state: 'active',
          role: 'supporting',
        },
        { id: ids.c_past_active, title: 'Reading backlog', state: 'active', role: 'supporting' },
      ],
    });

    const titleless = await call(client, 'get_resource', { id: ids.r_titleless });
    expect(titleless.envelope.item).toMatchObject({
      title: null,
      note: null,
      latest_evaluation: null,
      commitments: [],
    });

    const replacement = {
      ...evaluation,
      review_date: localDay(-1),
      verdict: 'Updated verdict after a closer look.',
    };
    const write = await call(client, 'apply_changes', {
      read_tokens: [main.envelope.read_token],
      changes: [
        {
          op: 'update_resource',
          id: ids.r_main,
          data: { latest_evaluation: replacement },
        },
      ],
    });
    expect(write.isError).toBe(false);
    expect(write.envelope.applied).toBe(true);

    const reread = await call(client, 'get_resource', { id: ids.r_main });
    expect((reread.envelope.item as { latest_evaluation: unknown }).latest_evaluation).toEqual(
      replacement,
    );
    expect(JSON.stringify(reread.envelope)).not.toContain('A good fit for the backend goal.');
  });

  it('defaults to 50, honors limits, continues by cursor, and rejects bad limits and cursors', async () => {
    const { client } = await connected();
    const changes = Array.from({ length: 55 }, (_, index) => ({
      op: 'create_commitment',
      ref: `c${index}`,
      data: { title: `Commitment ${index + 1}`, type: 'reading', state: 'planned' },
    }));
    await seed(client, changes);

    const first = await call(client, 'list_commitments');
    expect(first.isError).toBe(false);
    expect(first.envelope.items).toHaveLength(50);
    expect(first.envelope.next_cursor).toEqual(expect.any(String));

    const defaultRest = await call(client, 'list_commitments', {
      cursor: first.envelope.next_cursor,
    });
    expect(defaultRest.envelope.items).toHaveLength(5);
    expect(defaultRest.envelope.next_cursor).toBeNull();

    const limited = await call(client, 'list_commitments', { limit: 100 });
    expect(limited.envelope.items).toHaveLength(55);
    expect(limited.envelope.next_cursor).toBeNull();

    const page = await call(client, 'list_commitments', { limit: 2 });
    expect(page.envelope.items).toHaveLength(2);
    const next = await call(client, 'list_commitments', {
      limit: 2,
      cursor: page.envelope.next_cursor,
    });
    expect(next.envelope.items).toHaveLength(2);
    expect((next.envelope.items as Array<{ id: string }>)[0]?.id).not.toBe(
      (page.envelope.items as Array<{ id: string }>)[0]?.id,
    );

    const emptyQuery = await call(client, 'list_commitments', {
      limit: 2,
      query: '',
      cursor: page.envelope.next_cursor,
    });
    expect(emptyQuery.isError).toBe(false);
    expect(emptyQuery.envelope.items).toHaveLength(2);

    for (const limit of [0, 101]) {
      const result = await call(client, 'list_commitments', { limit });
      expect(result.isError).toBe(true);
      expect(result.envelope).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
      noReadToken(result.envelope);
    }

    const mismatched = await call(client, 'list_commitments', {
      limit: 2,
      state: 'active',
      cursor: page.envelope.next_cursor,
    });
    expect(mismatched.isError).toBe(true);
    expect(mismatched.envelope).toMatchObject({ error: { code: 'INVALID_CURSOR' } });
    noReadToken(mismatched.envelope);
  });

  it('reports deleted ID filters as NOT_FOUND and value filters as empty items', async () => {
    const { client } = await connected();

    const ids = await seed(client, [
      {
        op: 'create_goal',
        ref: 'g',
        data: {
          title: 'Temporary goal',
          specific: 'Specific',
          measurable: 'Measurable',
          achievable: 'Achievable',
          relevant: 'Relevant',
          target_timeframe: 'This year',
        },
      },
      {
        op: 'create_period',
        ref: 'p',
        data: {
          name: 'Temporary period',
          start_date: localDay(-10),
          end_date: localDay(10),
        },
      },
      { op: 'create_topic', ref: 't', data: { name: 'Temporary topic' } },
      { op: 'create_resource', ref: 'r', data: { title: 'Temporary resource' } },
      {
        op: 'create_commitment',
        ref: 'c',
        data: {
          title: 'Temporary commitment',
          type: 'reading',
          state: 'active',
          goal_ids: [{ ref: 'g' }],
          period_ids: [{ ref: 'p' }],
          topic_ids: [{ ref: 't' }],
          supporting_resource_ids: [{ ref: 'r' }],
        },
      },
    ]);

    const linked = await call(client, 'get_commitment', { id: ids.c });
    expect(linked.isError).toBe(false);

    const deleted = await call(client, 'apply_changes', {
      read_tokens: [linked.envelope.read_token],
      changes: [
        { op: 'delete_goal', id: ids.g },
        { op: 'delete_period', id: ids.p },
        { op: 'delete_topic', id: ids.t },
        { op: 'delete_resource', id: ids.r },
      ],
    });
    expect(deleted.isError).toBe(false);
    expect(deleted.envelope).toEqual({
      applied: true,
      results: [
        { change_index: 0, id: ids.g },
        { change_index: 1, id: ids.p },
        { change_index: 2, id: ids.t },
        { change_index: 3, id: ids.r },
      ],
    });

    const cases: Array<[Record<string, unknown>, string]> = [
      [{ goal_id: ids.g }, 'This goal no longer exists.'],
      [{ period_id: ids.p }, 'This period no longer exists.'],
      [{ resource_id: ids.r }, 'This resource no longer exists.'],
      [{ topic_id: ids.t }, 'This topic no longer exists.'],
    ];
    for (const [args, message] of cases) {
      const result = await call(client, 'list_commitments', args);
      expect(result.isError).toBe(true);
      expect(result.envelope).toEqual({ error: { code: 'NOT_FOUND', message } });
      noReadToken(result.envelope);
    }

    expect(commitmentIds(await call(client, 'list_commitments', { query: 'missing' }))).toEqual([]);
    expect(commitmentIds(await call(client, 'list_commitments', { state: 'paused' }))).toEqual([]);
  });
});
