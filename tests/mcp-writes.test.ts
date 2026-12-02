import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli } from './harness.js';
import { startMcp, toolEnvelope, type McpClient, type ToolCallOutcome } from './mcp-client.js';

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

const EVALUATION = {
  review_date: '2026-11-21',
  verdict: 'A good fit for the backend goal.',
  prerequisites: 'Basic SQL knowledge.',
  overlap: 'Some familiar SQL concepts.',
  cost_time: 'Free. About eight hours.',
  inspected: [{ label: 'Course syllabus', url: 'https://example.com/syllabus' }],
  not_inspected: 'Exercises were not reviewed.',
  revisit: null,
};

const OPERATIONS = [
  'set_career_direction',
  'create_goal',
  'update_goal',
  'delete_goal',
  'create_commitment',
  'update_commitment',
  'delete_commitment',
  'create_period',
  'update_period',
  'delete_period',
  'create_resource',
  'update_resource',
  'delete_resource',
  'create_topic',
  'update_topic',
  'delete_topic',
];

interface OverviewItem {
  career_direction: string | null;
  goals: { total: number; items: Array<{ id: string; title: string }> };
  active_commitments: {
    total: number;
    items: Array<{ id: string; title: string; type: string; state: string }>;
  };
  commitment_counts: {
    planned: number;
    active: number;
    paused: number;
    completed: number;
    dropped: number;
  };
  periods: {
    total: number;
    current: { total: number; items: Array<{ id: string; name: string }> };
  };
  knowledge: {
    total_topics: number;
    total_roots: number;
    roots: Array<{ id: string; name: string; proficiency: string | null }>;
  };
  resources: { total: number; evaluated: number };
}

interface GoalItem {
  id: string;
  title: string;
  specific: string;
  measurable: string;
  achievable: string;
  relevant: string;
  target_timeframe: string;
  commitments: Array<{
    id: string;
    title: string;
    type: string;
    state: string;
    course_code: string | null;
  }>;
}

interface CommitmentItem {
  id: string;
  goals: Array<{ id: string; title: string }>;
  periods: Array<{ id: string; name: string }>;
  topics: Array<{ id: string; name: string }>;
  resources: Array<{ id: string; title: string | null; role: string }>;
}

interface PeriodItem {
  id: string;
  commitments: Array<{ id: string; title: string }>;
}

interface ResourceItem {
  id: string;
  latest_evaluation: unknown;
  commitments: Array<{ id: string; title: string }>;
}

interface TopicItem {
  id: string;
  children: Array<{ id: string; name: string }>;
  commitments: Array<{ id: string; title: string }>;
}

interface ToolListing {
  name: string;
  description: string;
  inputSchema: unknown;
}

interface WriteResult {
  applied: boolean;
  results?: Array<{ change_index: number; ref?: string; id: string }>;
  errors?: Array<{ change_index: number | null; code: string; message: string }>;
}

function sentenceCount(text: string): number {
  return (text.match(/[.!?](?:\s|$)/g) ?? []).length;
}

function expectNoReadToken(envelope: unknown): void {
  expect(JSON.stringify(envelope)).not.toContain('read_token');
}

describe('mcp writes', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function connected(): Promise<McpClient> {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-mcp-writes-'));
    cleanups.push(async () => {
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    });
    const client = startMcp(dataDir);
    cleanups.push(async () => {
      client.kill();
      await client.waitForExit(5_000).catch(() => undefined);
    });
    await client.initialize();
    return client;
  }

  async function call(
    client: McpClient,
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<ToolCallOutcome> {
    return toolEnvelope(await client.callTool(name, args));
  }

  async function apply(
    client: McpClient,
    changes: unknown[],
    readTokens: string[] = [],
  ): Promise<ToolCallOutcome> {
    return call(client, 'apply_changes', { read_tokens: readTokens, changes });
  }

  function writeResult(outcome: ToolCallOutcome): WriteResult {
    return outcome.envelope as unknown as WriteResult;
  }

  async function overview(client: McpClient): Promise<OverviewItem> {
    const result = await call(client, 'get_overview');
    expect(result.isError).toBe(false);
    return (result.envelope as { item: OverviewItem }).item;
  }

  async function overviewToken(client: McpClient): Promise<string> {
    const result = await call(client, 'get_overview');
    expect(result.isError).toBe(false);
    return result.envelope.read_token as string;
  }

  async function goal(client: McpClient, id: string): Promise<GoalItem> {
    const result = await call(client, 'get_goal', { id });
    expect(result.isError).toBe(false);
    return (result.envelope as { item: GoalItem }).item;
  }

  async function readItem<T>(client: McpClient, name: string, id: string): Promise<T> {
    const result = await call(client, name, { id });
    expect(result.isError).toBe(false);
    return (result.envelope as { item: T }).item;
  }

  function expectApplied(outcome: ToolCallOutcome): WriteResult {
    expect(outcome.isError).toBe(false);
    const result = writeResult(outcome);
    expect(result.applied).toBe(true);
    expect(result.errors).toBeUndefined();
    return result;
  }

  function expectFailure(
    outcome: ToolCallOutcome,
    errors: Array<{ change_index: number | null; code: string }>,
  ): WriteResult {
    expect(outcome.isError).toBe(true);
    const result = writeResult(outcome);
    expect(result.applied).toBe(false);
    expect(result.errors).toEqual(
      errors.map((error) => ({ ...error, message: expect.any(String) })),
    );
    expectNoReadToken(outcome.envelope);
    return result;
  }

  it('documents every typed operation and write contract within budget', async () => {
    const client = await connected();
    const listed = (await client.listTools()).result as { tools: ToolListing[] };
    const tool = listed.tools.find((candidate) => candidate.name === 'apply_changes');
    expect(tool).toBeDefined();
    if (!tool) return;

    expect(tool.description.split(/\s+/).length).toBeLessThanOrEqual(45);
    expect(sentenceCount(tool.description)).toBeLessThanOrEqual(2);

    const schema = JSON.stringify(tool.inputSchema);
    for (const operation of OPERATIONS) {
      expect(schema, `${operation} is documented`).toContain(operation);
    }
    expect(schema).toContain('request order');
    expect(schema).toContain('all or none');
    expect(schema).toMatch(/omitted fields? preserve/i);
    expect(schema).toContain('null clears');
    expect(schema).toMatch(/arrays? replace/i);
    expect(schema).toContain('latest_evaluation');
    expect(schema).toContain('review_date');
    expect(schema).toContain('inspected');
    expect(schema).toContain('revisit');
    expect(schema).toContain('whole branch');
    expect(schema).toContain('commitment links');
    expect(schema).toContain('placements');
    expect(schema).toContain('ratings');
    expect(schema).toContain('request-local');
    expect(schema).toContain('array elements');
    expect(schema).toMatch(/missing write response is uncertain/i);
    expect(schema).toMatch(/inspect current state before retrying/i);
    expect(schema).toContain('Null means Unreported, not None');
    expect(schema).toContain('self-reported and independent');
    expect(schema).toContain('do not establish proficiency');
    expect(schema).toMatch(/interpret common abbreviations/i);
    expect(schema).toMatch(/check relevant existing topics/i);
    expect(schema).toContain('create topics only when useful');
    expect(schema).toContain('compact dated latest assessment');
    expect(schema).toContain('distinguish inspected from uninspected');
    expect(schema).toContain('Refresh on request');
    expect(schema).toContain('does not select or change a commitment');
  });

  it('accepts independent creations with no tokens and maps refs to permanent ids', async () => {
    const client = await connected();
    const write = expectApplied(
      await apply(client, [
        { op: 'create_goal', ref: 'goal', data: GOAL },
        { op: 'create_period', ref: 'period', data: PERIOD },
        { op: 'create_resource', ref: 'main', data: { title: 'Course' } },
        { op: 'create_resource', ref: 'support', data: { title: 'Syllabus' } },
        { op: 'create_topic', ref: 'parent', data: { name: 'Databases' } },
        {
          op: 'create_topic',
          ref: 'topic',
          data: { name: 'SQL', parent_id: { ref: 'parent' } },
        },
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
            main_resource_id: { ref: 'main' },
            supporting_resource_ids: [{ ref: 'support' }],
          },
        },
        { op: 'update_goal', id: { ref: 'goal' }, data: { title: 'Ship the API' } },
        { op: 'update_commitment', id: { ref: 'commitment' }, data: { resume_note: 'Started.' } },
      ]),
    );

    expect(write.results?.map((result) => result.change_index)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(write.results?.[0]).toEqual({
      change_index: 0,
      ref: 'goal',
      id: expect.stringMatching(/^goal_\d+$/),
    });
    expect(write.results?.[1]?.id).toMatch(/^period_\d+$/);
    expect(write.results?.[2]?.id).toMatch(/^resource_\d+$/);
    expect(write.results?.[3]?.id).toMatch(/^resource_\d+$/);
    expect(write.results?.[4]?.id).toMatch(/^topic_\d+$/);
    expect(write.results?.[5]?.id).toMatch(/^topic_\d+$/);
    expect(write.results?.[6]).toEqual({
      change_index: 6,
      ref: 'commitment',
      id: expect.stringMatching(/^commitment_\d+$/),
    });
    expect(write.results?.[7]).toEqual({
      change_index: 7,
      id: expect.stringMatching(/^goal_\d+$/),
    });
    expect(write.results?.[8]).toEqual({
      change_index: 8,
      id: expect.stringMatching(/^commitment_\d+$/),
    });
    expect(write.results?.[7]?.id).toBe(write.results?.[0]?.id);
    expect(write.results?.[8]?.id).toBe(write.results?.[6]?.id);

    const goalId = write.results?.[0]?.id as string;
    const commitmentId = write.results?.[6]?.id as string;
    const item = await goal(client, goalId);
    expect(item).toMatchObject({ title: 'Ship the API', specific: GOAL.specific });
    expect(item.commitments).toEqual([
      {
        id: commitmentId,
        title: 'Study databases',
        type: 'course',
        state: 'active',
        course_code: null,
      },
    ]);

    const view = await overview(client);
    expect(view.active_commitments.items).toEqual([
      { id: commitmentId, title: 'Study databases', type: 'course', state: 'active' },
    ]);
    expect(view.periods.current.items.map((period) => period.name)).toContain(PERIOD.name);
    expect(view.knowledge.total_topics).toBe(2);
    expect(view.knowledge.roots).toEqual([
      { id: write.results?.[4]?.id, name: 'Databases', proficiency: null },
    ]);
    expect(view.resources).toEqual({ total: 2, evaluated: 0 });
  });

  it('uses refs as targets and array elements for every operation', async () => {
    const client = await connected();
    const write = expectApplied(
      await apply(client, [
        { op: 'create_goal', ref: 'goal', data: GOAL },
        { op: 'create_period', ref: 'period', data: PERIOD },
        { op: 'create_resource', ref: 'resource', data: { title: 'Course' } },
        { op: 'create_topic', ref: 'topic', data: { name: 'Databases' } },
        {
          op: 'create_commitment',
          ref: 'commitment',
          data: {
            title: 'Study databases',
            type: 'course',
            goal_ids: [{ ref: 'goal' }],
            period_ids: [{ ref: 'period' }],
            topic_ids: [{ ref: 'topic' }],
            main_resource_id: { ref: 'resource' },
          },
        },
        { op: 'update_goal', id: { ref: 'goal' }, data: { title: 'Ship the API' } },
        { op: 'update_period', id: { ref: 'period' }, data: { name: 'Renamed term' } },
        { op: 'update_resource', id: { ref: 'resource' }, data: { note: 'Read later.' } },
        { op: 'update_topic', id: { ref: 'topic' }, data: { proficiency: 'beginner' } },
        {
          op: 'update_commitment',
          id: { ref: 'commitment' },
          data: { title: 'Study SQL' },
        },
        { op: 'delete_goal', id: { ref: 'goal' } },
        { op: 'delete_period', id: { ref: 'period' } },
        { op: 'delete_resource', id: { ref: 'resource' } },
        { op: 'delete_topic', id: { ref: 'topic' } },
        { op: 'delete_commitment', id: { ref: 'commitment' } },
      ]),
    );

    expect(write.results).toHaveLength(15);
    expect(write.results?.map((result) => result.change_index)).toEqual(
      Array.from({ length: 15 }, (_, index) => index),
    );
    for (const [index, kind] of [
      [0, 'goal'],
      [1, 'period'],
      [2, 'resource'],
      [3, 'topic'],
      [4, 'commitment'],
    ] as const) {
      expect(write.results?.[index]?.id).toMatch(new RegExp(`^${kind}_\\d+$`));
    }
    for (const result of write.results ?? []) {
      expect(result.id).toMatch(/^(goal|period|resource|topic|commitment)_\d+$/);
    }

    const view = await overview(client);
    expect(view.goals.total).toBe(0);
    expect(view.active_commitments.total).toBe(0);
    expect(view.periods.total).toBe(0);
    expect(view.knowledge.total_topics).toBe(0);
    expect(view.resources.total).toBe(0);
  });

  it('preserves omitted fields, clears nulls, and replaces whole link lists', async () => {
    const client = await connected();
    const created = expectApplied(
      await apply(client, [
        { op: 'create_goal', ref: 'first', data: { ...GOAL, title: 'First goal' } },
        { op: 'create_goal', ref: 'second', data: { ...GOAL, title: 'Second goal' } },
        { op: 'create_period', ref: 'period', data: PERIOD },
        { op: 'create_topic', ref: 'topic', data: { name: 'Languages', proficiency: 'beginner' } },
        {
          op: 'create_commitment',
          ref: 'commitment',
          data: {
            title: 'Study databases',
            type: 'university_course',
            state: 'active',
            scope: 'Chapters 1 to 6',
            resume_note: 'Finished chapter 3.',
            workload: 'medium',
            course_code: 'CS101',
            credits: 300,
            goal_ids: [{ ref: 'first' }],
          },
        },
      ]),
    );
    const firstId = created.results?.[0]?.id as string;
    const secondId = created.results?.[1]?.id as string;
    const periodId = created.results?.[2]?.id as string;
    const topicId = created.results?.[3]?.id as string;
    const commitmentId = created.results?.[4]?.id as string;

    const token = await overviewToken(client);
    expectApplied(
      await apply(
        client,
        [
          { op: 'update_goal', id: firstId, data: { title: 'Renamed goal' } },
          {
            op: 'update_commitment',
            id: commitmentId,
            data: {
              course_code: null,
              credits: null,
              scope: null,
              resume_note: null,
              workload: null,
              goal_ids: [secondId],
            },
          },
          { op: 'update_period', id: periodId, data: { name: 'Renamed term' } },
          { op: 'update_topic', id: topicId, data: { proficiency: null } },
        ],
        [token],
      ),
    );

    expect(await goal(client, firstId)).toEqual({
      ...GOAL,
      id: firstId,
      title: 'Renamed goal',
      commitments: [],
    });
    expect((await goal(client, secondId)).commitments).toEqual([
      {
        id: commitmentId,
        title: 'Study databases',
        type: 'university_course',
        state: 'active',
        course_code: null,
      },
    ]);

    const view = await overview(client);
    expect(view.active_commitments.items).toEqual([
      {
        id: commitmentId,
        title: 'Study databases',
        type: 'university_course',
        state: 'active',
      },
    ]);
    expect(view.periods.current.items).toContainEqual({ id: periodId, name: 'Renamed term' });
    expect(view.knowledge.roots).toContainEqual({
      id: topicId,
      name: 'Languages',
      proficiency: null,
    });

    expectApplied(
      await apply(
        client,
        [{ op: 'update_commitment', id: commitmentId, data: { goal_ids: [] } }],
        [await overviewToken(client)],
      ),
    );
    expect((await goal(client, firstId)).commitments).toEqual([]);
    expect((await goal(client, secondId)).commitments).toEqual([]);
  });

  it('replaces or removes the latest evaluation whole and enforces its shape', async () => {
    const client = await connected();
    const created = expectApplied(
      await apply(client, [
        {
          op: 'create_resource',
          ref: 'evaluated',
          data: { title: 'Course', latest_evaluation: EVALUATION },
        },
      ]),
    );
    expect(created.results?.[0]?.id).toMatch(/^resource_\d+$/);
    expect((await overview(client)).resources).toEqual({ total: 1, evaluated: 1 });

    expectApplied(
      await apply(client, [
        { op: 'create_resource', ref: 'temporary', data: { title: 'Second' } },
        {
          op: 'update_resource',
          id: { ref: 'temporary' },
          data: { latest_evaluation: EVALUATION },
        },
      ]),
    );
    expect((await overview(client)).resources).toEqual({ total: 2, evaluated: 2 });

    expectApplied(
      await apply(client, [
        {
          op: 'create_resource',
          ref: 'cleared',
          data: { title: 'Third', latest_evaluation: EVALUATION },
        },
        {
          op: 'update_resource',
          id: { ref: 'cleared' },
          data: { latest_evaluation: null },
        },
      ]),
    );
    expect((await overview(client)).resources).toEqual({ total: 3, evaluated: 2 });

    const invalid: unknown[] = [
      { ...EVALUATION, review_date: '21/11/2026' },
      { ...EVALUATION, verdict: undefined },
      {
        ...EVALUATION,
        inspected: Array.from({ length: 6 }, (_, index) => ({
          label: `Page ${index}`,
          url: `https://example.com/${index}`,
        })),
      },
      { ...EVALUATION, revisit: 'first line\nsecond line' },
      { ...EVALUATION, verdict: 'Uses an em dash — and a semicolon;' },
      { ...EVALUATION, verdict: 'x'.repeat(281) },
    ];
    for (const latest_evaluation of invalid) {
      expectFailure(
        await apply(client, [
          { op: 'create_resource', data: { title: 'Invalid', latest_evaluation } },
        ]),
        [{ change_index: 0, code: 'VALIDATION_ERROR' }],
      );
    }
  });

  it('deletes each record with its cleanup and keeps connected independent records', async () => {
    const client = await connected();
    const seeded = expectApplied(
      await apply(client, [
        { op: 'create_goal', ref: 'goal', data: GOAL },
        { op: 'create_period', ref: 'period', data: PERIOD },
        { op: 'create_resource', ref: 'main', data: { title: 'Main' } },
        { op: 'create_resource', ref: 'support', data: { title: 'Supporting' } },
        { op: 'create_topic', ref: 'root', data: { name: 'Databases' } },
        {
          op: 'create_topic',
          ref: 'child',
          data: { name: 'SQL', parent_id: { ref: 'root' } },
        },
        {
          op: 'create_commitment',
          ref: 'commitment',
          data: {
            title: 'Study databases',
            type: 'course',
            state: 'active',
            goal_ids: [{ ref: 'goal' }],
            period_ids: [{ ref: 'period' }],
            topic_ids: [{ ref: 'root' }],
            main_resource_id: { ref: 'main' },
            supporting_resource_ids: [{ ref: 'support' }],
          },
        },
      ]),
    );
    const goalId = seeded.results?.[0]?.id as string;
    const periodId = seeded.results?.[1]?.id as string;
    const mainId = seeded.results?.[2]?.id as string;
    const rootId = seeded.results?.[4]?.id as string;
    const commitmentId = seeded.results?.[6]?.id as string;

    expectApplied(
      await apply(client, [{ op: 'delete_goal', id: goalId }], [await overviewToken(client)]),
    );
    const missing = await call(client, 'get_goal', { id: goalId });
    expect(missing.isError).toBe(true);
    expect(missing.envelope).toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
    expect((await readItem<CommitmentItem>(client, 'get_commitment', commitmentId)).goals).toEqual(
      [],
    );

    let view = await overview(client);
    expect(view.goals.total).toBe(0);
    expect(view.active_commitments.items).toEqual([
      { id: commitmentId, title: 'Study databases', type: 'course', state: 'active' },
    ]);
    expect(view.periods.current.items.map((period) => period.name)).toContain(PERIOD.name);
    expect(view.knowledge.total_topics).toBe(2);
    expect(view.resources.total).toBe(2);

    const commitmentRead = await call(client, 'get_commitment', { id: commitmentId });
    expectApplied(
      await apply(
        client,
        [{ op: 'delete_commitment', id: commitmentId }],
        [commitmentRead.envelope.read_token as string],
      ),
    );
    const gone = await call(client, 'get_commitment', { id: commitmentId });
    expect(gone.isError).toBe(true);
    expect(gone.envelope).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });
    expect((await readItem<PeriodItem>(client, 'get_period', periodId)).commitments).toEqual([]);
    expect((await readItem<TopicItem>(client, 'get_topic', rootId)).commitments).toEqual([]);
    expect((await readItem<ResourceItem>(client, 'get_resource', mainId)).commitments).toEqual([]);

    view = await overview(client);
    expect(view.active_commitments.total).toBe(0);
    expect(view.periods.current.items.map((period) => period.name)).toContain(PERIOD.name);
    expect(view.knowledge.total_topics).toBe(2);
    expect(view.resources.total).toBe(2);

    const placed = expectApplied(
      await apply(
        client,
        [
          {
            op: 'create_commitment',
            ref: 'commitment',
            data: {
              title: 'Placed commitment',
              type: 'reading',
              state: 'active',
              period_ids: [periodId],
            },
          },
        ],
        [await overviewToken(client)],
      ),
    );
    const placedId = placed.results?.[0]?.id as string;
    const periodRead = await call(client, 'get_period', { id: periodId });
    expectApplied(
      await apply(
        client,
        [{ op: 'delete_period', id: periodId }],
        [periodRead.envelope.read_token as string],
      ),
    );
    expect((await readItem<CommitmentItem>(client, 'get_commitment', placedId)).periods).toEqual(
      [],
    );
    view = await overview(client);
    expect(view.periods.total).toBe(0);
    expect(view.active_commitments.items.map((item) => item.id)).toContain(placedId);

    const withoutResource = expectApplied(
      await apply(client, [
        {
          op: 'create_resource',
          ref: 'resource',
          data: { title: 'Temporary', latest_evaluation: EVALUATION },
        },
        {
          op: 'create_commitment',
          ref: 'commitment',
          data: {
            title: 'Resource commitment',
            type: 'reading',
            state: 'active',
            main_resource_id: { ref: 'resource' },
          },
        },
        { op: 'delete_resource', id: { ref: 'resource' } },
      ]),
    );
    view = await overview(client);
    expect(view.resources).toEqual({ total: 2, evaluated: 0 });
    const resourceCommitmentId = withoutResource.results?.[1]?.id as string;
    expect(
      (await readItem<CommitmentItem>(client, 'get_commitment', resourceCommitmentId)).resources,
    ).toEqual([]);
    const removedResource = await call(client, 'get_resource', {
      id: withoutResource.results?.[0]?.id,
    });
    expect(removedResource.isError).toBe(true);
    expect(removedResource.envelope).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
    expect(view.active_commitments.items.map((item) => item.id)).toContain(resourceCommitmentId);

    const branchRefusal = expectFailure(
      await apply(client, [{ op: 'delete_topic', id: rootId }], [await overviewToken(client)]),
      [{ change_index: 0, code: 'READ_REQUIRED' }],
    );
    expect(branchRefusal.errors?.[0]?.message).toMatch(/every topic in this branch/i);
    view = await overview(client);
    expect(view.knowledge.total_topics).toBe(2);

    const standalone = expectApplied(
      await apply(client, [{ op: 'create_topic', ref: 'topic', data: { name: 'Standalone' } }]),
    );
    expectApplied(
      await apply(
        client,
        [{ op: 'delete_topic', id: standalone.results?.[0]?.id }],
        [await overviewToken(client)],
      ),
    );
    view = await overview(client);
    expect(view.knowledge.roots.map((root) => root.name)).not.toContain('Standalone');
    expect(view.knowledge.total_topics).toBe(2);

    const withoutBranch = expectApplied(
      await apply(client, [
        { op: 'create_topic', ref: 'root', data: { name: 'Temporary branch' } },
        {
          op: 'create_topic',
          ref: 'child',
          data: { name: 'Temporary child', parent_id: { ref: 'root' } },
        },
        {
          op: 'create_commitment',
          ref: 'commitment',
          data: {
            title: 'Topic commitment',
            type: 'reading',
            state: 'active',
            topic_ids: [{ ref: 'root' }],
          },
        },
        { op: 'delete_topic', id: { ref: 'root' } },
      ]),
    );
    view = await overview(client);
    expect(view.knowledge.total_topics).toBe(2);
    expect(view.knowledge.roots.map((root) => root.name)).not.toContain('Temporary branch');
    const branchCommitmentId = withoutBranch.results?.[2]?.id as string;
    expect(view.active_commitments.items.map((item) => item.id)).toContain(branchCommitmentId);
    for (const id of [withoutBranch.results?.[0]?.id, withoutBranch.results?.[1]?.id]) {
      const removed = await call(client, 'get_topic', { id });
      expect(removed.isError).toBe(true);
      expect(removed.envelope).toEqual({
        error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
      });
    }
    expect(
      (await readItem<CommitmentItem>(client, 'get_commitment', branchCommitmentId)).topics,
    ).toEqual([]);

    const branch = await call(client, 'list_topics', { subtree_id: rootId, limit: 100 });
    expect(branch.isError).toBe(false);
    expectApplied(
      await apply(
        client,
        [{ op: 'delete_topic', id: rootId }],
        [branch.envelope.read_token as string],
      ),
    );
    view = await overview(client);
    expect(view.knowledge.total_topics).toBe(0);
  });

  it('saves nothing on a stale or missing read and returns no replacement token', async () => {
    const client = await connected();
    const created = expectApplied(
      await apply(client, [{ op: 'create_goal', ref: 'goal', data: GOAL }]),
    );
    const goalId = created.results?.[0]?.id as string;

    const listed = await call(client, 'list_goals', { query: GOAL.title });
    const token = listed.envelope.read_token as string;
    expectApplied(
      await apply(
        client,
        [{ op: 'update_goal', id: goalId, data: { title: 'First edit' } }],
        [token],
      ),
    );

    expectFailure(
      await apply(
        client,
        [
          { op: 'update_goal', id: goalId, data: { title: 'Second edit' } },
          { op: 'create_goal', ref: 'other', data: { ...GOAL, title: 'Should not land' } },
        ],
        [token],
      ),
      [{ change_index: 0, code: 'STALE_READ' }],
    );
    expect((await goal(client, goalId)).title).toBe('First edit');
    expect((await overview(client)).goals.total).toBe(1);

    expectFailure(
      await apply(client, [{ op: 'update_goal', id: goalId, data: { title: 'Third edit' } }]),
      [{ change_index: 0, code: 'READ_REQUIRED' }],
    );
    expect((await goal(client, goalId)).title).toBe('First edit');
  });

  it('links existing content only with its covering token', async () => {
    const client = await connected();
    const created = expectApplied(
      await apply(client, [
        { op: 'create_goal', ref: 'goal', data: GOAL },
        { op: 'create_resource', ref: 'resource', data: { title: 'Course' } },
      ]),
    );
    const goalId = created.results?.[0]?.id as string;
    const resourceId = created.results?.[1]?.id as string;

    expectFailure(
      await apply(client, [
        {
          op: 'create_commitment',
          data: {
            title: 'Study databases',
            type: 'course',
            goal_ids: [goalId],
            main_resource_id: resourceId,
          },
        },
      ]),
      [{ change_index: 0, code: 'READ_REQUIRED' }],
    );
    expect((await overview(client)).active_commitments.total).toBe(0);
    expect((await goal(client, goalId)).commitments).toEqual([]);

    const goalRead = await call(client, 'get_goal', { id: goalId });
    expectFailure(
      await apply(
        client,
        [
          {
            op: 'create_commitment',
            data: {
              title: 'Study databases',
              type: 'course',
              goal_ids: [goalId],
              main_resource_id: resourceId,
            },
          },
        ],
        [goalRead.envelope.read_token as string],
      ),
      [{ change_index: 0, code: 'READ_REQUIRED' }],
    );

    expectApplied(
      await apply(
        client,
        [
          {
            op: 'create_commitment',
            data: {
              title: 'Study databases',
              type: 'course',
              goal_ids: [goalId],
            },
          },
        ],
        [goalRead.envelope.read_token as string],
      ),
    );
  });

  it('reports CONFLICT for domain refusals and saves the whole batch or none', async () => {
    const client = await connected();
    expectFailure(
      await apply(client, [
        { op: 'create_topic', ref: 'root', data: { name: 'Databases' } },
        {
          op: 'create_topic',
          ref: 'child',
          data: { name: 'SQL', parent_id: { ref: 'root' } },
        },
        { op: 'update_topic', id: { ref: 'root' }, data: { parent_id: { ref: 'child' } } },
      ]),
      [{ change_index: 2, code: 'CONFLICT' }],
    );
    expect((await overview(client)).knowledge.total_topics).toBe(0);

    expectFailure(
      await apply(client, [
        { op: 'create_period', data: PERIOD },
        { op: 'create_period', data: { ...PERIOD, name: 'WRITER TERM' } },
      ]),
      [{ change_index: 1, code: 'CONFLICT' }],
    );
    expect((await overview(client)).periods.total).toBe(0);

    expectFailure(
      await apply(client, [
        { op: 'create_goal', data: GOAL },
        { op: 'create_goal', data: { ...GOAL, title: 'Second', unknown_field: true } },
      ]),
      [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    );
    expect((await overview(client)).goals.total).toBe(0);

    expectFailure(await apply(client, [{ op: 'create_career_direction', data: {} }]), [
      { change_index: 0, code: 'VALIDATION_ERROR' },
    ]);
  });

  it('returns the write-failure envelope for an empty changes array', async () => {
    const client = await connected();

    const result = expectFailure(await apply(client, []), [
      { change_index: null, code: 'VALIDATION_ERROR' },
    ]);
    expect(result.results).toBeUndefined();
    expect(result.errors?.[0]?.message).toMatch(/non-empty/i);
    expect((await overview(client)).goals.total).toBe(0);
  });

  it('names the offending change and keeps call-wide errors at change_index null', async () => {
    const client = await connected();
    const direction = await call(client, 'get_career_direction');
    const token = direction.envelope.read_token as string;

    const mixed = expectFailure(
      await apply(
        client,
        [
          { op: 'set_career_direction', data: { text: 'Should not land.' } },
          { op: 'create_goal', data: { ...GOAL, title: '' } },
        ],
        [token],
      ),
      [{ change_index: 1, code: 'VALIDATION_ERROR' }],
    );
    expect(mixed.errors?.[0]?.message).toMatch(/title/i);
    const after = await call(client, 'get_career_direction');
    expect((after.envelope.item as { text: string | null }).text).toBeNull();

    const set = expectApplied(
      await apply(client, [{ op: 'set_career_direction', data: { text: 'Backend.' } }], [token]),
    );
    expect(set.results).toEqual([{ change_index: 0, id: 'career_direction' }]);
    expect((await call(client, 'get_career_direction')).envelope.item).toMatchObject({
      text: 'Backend.',
    });

    expectFailure(
      await apply(
        client,
        [{ op: 'create_goal', data: { ...GOAL, title: 'Bogus token' } }],
        ['not-a-read-token'],
      ),
      [{ change_index: null, code: 'READ_REQUIRED' }],
    );
    expect((await overview(client)).goals.total).toBe(0);

    const unknownArgument = await call(client, 'apply_changes', {
      read_tokens: [],
      changes: [],
      unexpected: true,
    });
    expect(unknownArgument.isError).toBe(true);
    expect(unknownArgument.envelope).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Unknown argument "unexpected".' },
    });
  });

  it('rejects duplicate, unknown, forward, and wrong-kind refs without saving', async () => {
    const client = await connected();
    const cases: Array<{ changes: unknown[]; change_index: number }> = [
      {
        changes: [
          { op: 'create_goal', ref: 'same', data: { ...GOAL, title: 'One' } },
          { op: 'create_goal', ref: 'same', data: { ...GOAL, title: 'Two' } },
        ],
        change_index: 1,
      },
      {
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: 'Study databases',
              type: 'course',
              goal_ids: [{ ref: 'missing' }],
            },
          },
        ],
        change_index: 0,
      },
      {
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: 'Study databases',
              type: 'course',
              goal_ids: [{ ref: 'later' }],
            },
          },
          { op: 'create_goal', ref: 'later', data: GOAL },
        ],
        change_index: 0,
      },
      {
        changes: [
          { op: 'create_goal', ref: 'goal', data: GOAL },
          {
            op: 'create_commitment',
            data: {
              title: 'Study databases',
              type: 'course',
              main_resource_id: { ref: 'goal' },
            },
          },
        ],
        change_index: 1,
      },
    ];

    for (const testCase of cases) {
      expectFailure(await apply(client, testCase.changes), [
        { change_index: testCase.change_index, code: 'VALIDATION_ERROR' },
      ]);
    }

    const view = await overview(client);
    expect(view.goals.total).toBe(0);
    expect(view.active_commitments.total).toBe(0);
    expect(view.resources.total).toBe(0);
  });
});
