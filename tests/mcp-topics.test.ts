import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { runCli } from './harness.js';
import { startMcp, toolEnvelope, type McpClient } from './mcp-client.js';

const LIST_TOPICS_DESCRIPTION =
  'Find topic summaries: roots by default, immediate children by parent, whole branches by subtree, or names across the tree. Results include paths, proficiency, paging, and current read evidence.';

const GET_TOPIC_DESCRIPTION =
  "Get a topic's name, proficiency, parent and immediate-child references, linked-record references, and current read token. Topic deletion removes the entire branch and ratings; branch coverage is required.";

const TOPIC_READ_TOOLS = ['list_topics', 'get_topic'];

interface ToolListing {
  name: string;
  description: string;
  inputSchema: {
    description?: string;
    properties?: Record<string, { description?: string }>;
    required?: string[];
  };
  annotations?: { readOnlyHint?: boolean };
}

function sentenceCount(text: string): number {
  return (text.match(/[.!?](?:\s|$)/g) ?? []).length;
}

function expectNoReadToken(envelope: unknown): void {
  expect(JSON.stringify(envelope)).not.toContain('read_token');
}

describe('mcp topics', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  async function temporaryDataDir(): Promise<string> {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'blueprint-mcp-topics-'));
    cleanups.push(async () => {
      await runCli(['stop', '--data-dir', dataDir]).catch(() => undefined);
      await rm(dataDir, { recursive: true, force: true });
    });
    return dataDir;
  }

  async function connected(): Promise<{ dataDir: string; client: McpClient }> {
    const dataDir = await temporaryDataDir();
    const client = startMcp(dataDir);
    cleanups.push(async () => {
      client.kill();
      await client.waitForExit(5_000).catch(() => undefined);
    });
    await client.initialize();
    return { dataDir, client };
  }

  async function call(client: McpClient, name: string, args: Record<string, unknown> = {}) {
    return toolEnvelope(await client.callTool(name, args));
  }

  function idsByRef(envelope: Record<string, unknown>): Record<string, string> {
    const results = envelope.results as Array<{ ref?: string; id: string }>;
    return Object.fromEntries(
      results.flatMap((result) => (result.ref === undefined ? [] : [[result.ref, result.id]])),
    );
  }

  interface TopicTree {
    programming: string;
    python: string;
    decorators: string;
    typescript: string;
    pythonTs: string;
  }

  async function seedTree(client: McpClient): Promise<TopicTree> {
    const roots = await call(client, 'apply_changes', {
      read_tokens: [],
      changes: [
        { op: 'create_topic', ref: 'programming', data: { name: 'Programming' } },
        { op: 'create_topic', ref: 'typescript', data: { name: 'TypeScript' } },
      ],
    });
    expect(roots.envelope['applied']).toBe(true);
    const rootIds = idsByRef(roots.envelope);

    const programming = await call(client, 'get_topic', { id: rootIds.programming });
    const typescript = await call(client, 'get_topic', { id: rootIds.typescript });
    const children = await call(client, 'apply_changes', {
      read_tokens: [programming.envelope['read_token'], typescript.envelope['read_token']],
      changes: [
        {
          op: 'create_topic',
          ref: 'python',
          data: { name: 'Python', parent_id: rootIds.programming, proficiency: 'advanced' },
        },
        {
          op: 'create_topic',
          ref: 'python_ts',
          data: { name: 'Python', parent_id: rootIds.typescript },
        },
      ],
    });
    expect(children.envelope['applied']).toBe(true);
    const childIds = idsByRef(children.envelope);

    const python = await call(client, 'get_topic', { id: childIds.python });
    const grandchild = await call(client, 'apply_changes', {
      read_tokens: [python.envelope['read_token']],
      changes: [
        {
          op: 'create_topic',
          ref: 'decorators',
          data: { name: 'Decorators', parent_id: childIds.python },
        },
      ],
    });
    expect(grandchild.envelope['applied']).toBe(true);

    return {
      programming: rootIds.programming,
      python: childIds.python,
      decorators: idsByRef(grandchild.envelope).decorators,
      typescript: rootIds.typescript,
      pythonTs: childIds.python_ts,
    };
  }

  it('lists both topic reads with the approved descriptions and proficiency guidance', async () => {
    const { client } = await connected();
    const listed = (await client.listTools()).result as { tools: ToolListing[] };
    const byName = new Map(listed.tools.map((tool) => [tool.name, tool]));

    for (const name of TOPIC_READ_TOOLS) {
      const tool = byName.get(name);
      expect(tool, `${name} is listed`).toBeDefined();
      expect(tool?.description).toBe(
        name === 'list_topics' ? LIST_TOPICS_DESCRIPTION : GET_TOPIC_DESCRIPTION,
      );
      expect(tool?.description.split(/\s+/).length).toBeLessThanOrEqual(45);
      expect(sentenceCount(tool?.description ?? '')).toBeLessThanOrEqual(2);
      expect(tool?.annotations).toEqual({ readOnlyHint: true });

      const guidance = tool?.inputSchema.description ?? '';
      expect(guidance).toMatch(/null means Unreported, not None/i);
      expect(guidance).toMatch(/"none" is an explicit self-reported rating/i);
      expect(guidance).toMatch(/self-reported and independent/i);
      expect(guidance).toMatch(
        /related topics, project mentions, and study state do not establish proficiency/i,
      );
      expect(guidance).toMatch(/save only authorized reports/i);
    }

    const listSchema = byName.get('list_topics')?.inputSchema;
    expect(Object.keys(listSchema?.properties ?? {})).toEqual([
      'query',
      'limit',
      'cursor',
      'parent_id',
      'subtree_id',
    ]);
    expect(listSchema?.required).toBeUndefined();

    const getSchema = byName.get('get_topic')?.inputSchema;
    expect(Object.keys(getSchema?.properties ?? {})).toEqual(['id']);
    expect(getSchema?.required).toEqual(['id']);
  });

  it('serves roots by default, immediate children by parent, and a whole branch by subtree', async () => {
    const { client } = await connected();
    const tree = await seedTree(client);

    const roots = await call(client, 'list_topics');
    expect(roots.isError).toBe(false);
    expect(roots.envelope).toEqual({
      items: [
        {
          id: tree.programming,
          name: 'Programming',
          path: 'Programming',
          proficiency: null,
          has_children: true,
        },
        {
          id: tree.typescript,
          name: 'TypeScript',
          path: 'TypeScript',
          proficiency: null,
          has_children: true,
        },
      ],
      read_token: expect.any(String),
      next_cursor: null,
    });

    const children = await call(client, 'list_topics', { parent_id: tree.programming });
    expect(children.isError).toBe(false);
    expect(children.envelope['items']).toEqual([
      {
        id: tree.python,
        name: 'Python',
        path: 'Programming/Python',
        proficiency: 'advanced',
        has_children: true,
      },
    ]);

    const branch = await call(client, 'list_topics', { subtree_id: tree.programming });
    expect(branch.isError).toBe(false);
    expect(branch.envelope['items']).toEqual([
      {
        id: tree.programming,
        name: 'Programming',
        path: 'Programming',
        proficiency: null,
        has_children: true,
      },
      {
        id: tree.python,
        name: 'Python',
        path: 'Programming/Python',
        proficiency: 'advanced',
        has_children: true,
      },
      {
        id: tree.decorators,
        name: 'Decorators',
        path: 'Programming/Python/Decorators',
        proficiency: null,
        has_children: false,
      },
    ]);
  });

  it('bounces mixed hierarchy scopes but lets a scope narrow a name search', async () => {
    const { client } = await connected();
    const tree = await seedTree(client);

    const mixed = await call(client, 'list_topics', {
      parent_id: tree.programming,
      subtree_id: tree.python,
    });
    expect(mixed.isError).toBe(true);
    expect(mixed.envelope).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('cannot be used together'),
      },
    });
    expectNoReadToken(mixed.envelope);
  });

  it('searches names case-insensitively across the tree, with paths, unless a scope narrows it', async () => {
    const { client } = await connected();
    const tree = await seedTree(client);

    const acrossTree = await call(client, 'list_topics', { query: 'PYTHON' });
    expect(acrossTree.isError).toBe(false);
    expect(acrossTree.envelope['items']).toEqual([
      {
        id: tree.python,
        name: 'Python',
        path: 'Programming/Python',
        proficiency: 'advanced',
        has_children: true,
      },
      {
        id: tree.pythonTs,
        name: 'Python',
        path: 'TypeScript/Python',
        proficiency: null,
        has_children: false,
      },
    ]);

    const byParent = await call(client, 'list_topics', {
      query: 'python',
      parent_id: tree.typescript,
    });
    expect(byParent.envelope['items']).toEqual([
      {
        id: tree.pythonTs,
        name: 'Python',
        path: 'TypeScript/Python',
        proficiency: null,
        has_children: false,
      },
    ]);

    const bySubtree = await call(client, 'list_topics', {
      query: 'dec',
      subtree_id: tree.programming,
    });
    expect(bySubtree.envelope['items']).toEqual([
      {
        id: tree.decorators,
        name: 'Decorators',
        path: 'Programming/Python/Decorators',
        proficiency: null,
        has_children: false,
      },
    ]);

    const emptyQuery = await call(client, 'list_topics', { query: '' });
    expect((emptyQuery.envelope['items'] as Array<{ id: string }>).map((item) => item.id)).toEqual([
      tree.programming,
      tree.typescript,
    ]);

    const unknown = await call(client, 'list_topics', { parentId: tree.programming });
    expect(unknown.isError).toBe(true);
    expect(unknown.envelope).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Unknown argument "parentId".' },
    });
    expectNoReadToken(unknown.envelope);
  });

  it('pages a branch in ID order and refuses a cursor from another question', async () => {
    const { client } = await connected();
    const tree = await seedTree(client);

    const first = await call(client, 'list_topics', { subtree_id: tree.programming, limit: 2 });
    expect(first.isError).toBe(false);
    expect((first.envelope['items'] as Array<{ id: string }>).map((item) => item.id)).toEqual([
      tree.programming,
      tree.python,
    ]);
    expect(first.envelope['next_cursor']).toEqual(expect.any(String));

    const second = await call(client, 'list_topics', {
      subtree_id: tree.programming,
      limit: 2,
      cursor: first.envelope['next_cursor'],
    });
    expect(second.isError).toBe(false);
    expect((second.envelope['items'] as Array<{ id: string }>).map((item) => item.id)).toEqual([
      tree.decorators,
    ]);
    expect(second.envelope['next_cursor']).toBeNull();

    for (const args of [
      { subtree_id: tree.typescript, cursor: first.envelope['next_cursor'] },
      { cursor: first.envelope['next_cursor'] },
    ]) {
      const mismatched = await call(client, 'list_topics', args);
      expect(mismatched.isError).toBe(true);
      expect(mismatched.envelope).toEqual({
        error: {
          code: 'INVALID_CURSOR',
          message: 'The cursor does not match this query. Start the list again.',
        },
      });
      expectNoReadToken(mismatched.envelope);
    }
  });

  it('defaults to 50 topics, continues by cursor without truncation, and rejects limits outside 1 to 100', async () => {
    const { client } = await connected();
    const created = await call(client, 'apply_changes', {
      read_tokens: [],
      changes: Array.from({ length: 55 }, (_, index) => ({
        op: 'create_topic',
        data: { name: `Topic ${index + 1}` },
      })),
    });
    expect(created.envelope['applied']).toBe(true);
    const allIds = (created.envelope['results'] as Array<{ id: string }>).map(
      (result) => result.id,
    );

    const first = await call(client, 'list_topics');
    expect(first.isError).toBe(false);
    expect(first.envelope['items']).toHaveLength(50);
    expect(first.envelope['next_cursor']).toEqual(expect.any(String));

    const second = await call(client, 'list_topics', {
      cursor: first.envelope['next_cursor'],
    });
    expect(second.isError).toBe(false);
    expect(second.envelope['items']).toHaveLength(5);
    expect(second.envelope['next_cursor']).toBeNull();

    const seen = [
      ...(first.envelope['items'] as Array<{ id: string }>),
      ...(second.envelope['items'] as Array<{ id: string }>),
    ].map((item) => item.id);
    expect(seen).toEqual(allIds);
    expect(new Set(seen).size).toBe(55);

    const maximum = await call(client, 'list_topics', { limit: 100 });
    expect(maximum.envelope['items']).toHaveLength(55);
    expect(maximum.envelope['next_cursor']).toBeNull();

    for (const limit of [0, 101]) {
      const rejected = await call(client, 'list_topics', { limit });
      expect(rejected.isError).toBe(true);
      expect(rejected.envelope).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
      expectNoReadToken(rejected.envelope);
    }
  });

  it('gets one topic with its parent, immediate children, linked commitments, and covering token', async () => {
    const { client } = await connected();
    const tree = await seedTree(client);
    const read = await call(client, 'get_topic', { id: tree.python });
    const written = await call(client, 'apply_changes', {
      read_tokens: [read.envelope['read_token']],
      changes: [
        {
          op: 'create_commitment',
          ref: 'decorators_commitment',
          data: {
            title: 'Master Python decorators',
            type: 'course',
            state: 'planned',
            topic_ids: [tree.python],
          },
        },
      ],
    });
    expect(written.envelope['applied']).toBe(true);
    const commitmentId = idsByRef(written.envelope).decorators_commitment;

    const detail = await call(client, 'get_topic', { id: tree.python });
    expect(detail.isError).toBe(false);
    expect(detail.envelope).toEqual({
      item: {
        id: tree.python,
        name: 'Python',
        proficiency: 'advanced',
        parent: { id: tree.programming, name: 'Programming' },
        children: [{ id: tree.decorators, name: 'Decorators' }],
        commitments: [{ id: commitmentId, title: 'Master Python decorators' }],
      },
      read_token: expect.any(String),
    });
  });

  it('reports deleted topic scopes and details as NOT_FOUND with no read token', async () => {
    const { client } = await connected();
    const tree = await seedTree(client);
    const branch = await call(client, 'list_topics', { subtree_id: tree.programming, limit: 100 });
    expect(branch.envelope['items']).toHaveLength(3);

    const deleted = await call(client, 'apply_changes', {
      read_tokens: [branch.envelope['read_token']],
      changes: [{ op: 'delete_topic', id: tree.programming }],
    });
    expect(deleted.envelope['applied']).toBe(true);

    const missing = await Promise.all([
      call(client, 'get_topic', { id: tree.programming }),
      call(client, 'list_topics', { parent_id: tree.programming }),
      call(client, 'list_topics', { subtree_id: tree.programming }),
      call(client, 'list_topics', { parent_id: 'topic_999' }),
    ]);
    for (const result of missing) {
      expect(result.isError).toBe(true);
      expect(result.envelope).toEqual({
        error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
      });
      expectNoReadToken(result.envelope);
    }
  });
});
