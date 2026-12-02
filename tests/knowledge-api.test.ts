import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createApp } from '../src/server/app.js';
import type { Status } from '../src/shared/status.js';
import { openTestDataset, type TestDataset } from './harness.js';

const status: Status = {
  version: 'test',
  dataDir: '/tmp/blueprint-test',
  dbPath: '/tmp/blueprint-test/blueprint.db',
  host: '127.0.0.1',
  instance: 'test-instance',
  pid: 1,
  startedAt: new Date().toISOString(),
};

function postJson(body: unknown, raw = false) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: raw ? (body as string) : JSON.stringify(body),
  };
}

describe('knowledge api', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  function app() {
    dataset = openTestDataset();
    return createApp(status, dataset.operations);
  }

  it('serves root topics, single topics, and creates over apply', async () => {
    const server = app();

    const empty = await server.request('/api/topics');
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({
      items: [],
      read_token: expect.any(String),
      next_cursor: null,
    });

    const created = await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name: 'Python' } }],
      }),
    );
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({
      applied: true,
      results: [{ change_index: 0, id: 'topic_1' }],
    });

    const roots = await server.request('/api/topics');
    expect(await roots.json()).toMatchObject({
      items: [{ id: 'topic_1', name: 'Python', path: 'Python', proficiency: null }],
    });

    const one = await server.request('/api/topics/topic_1');
    expect(one.status).toBe(200);
    expect(await one.json()).toMatchObject({
      item: {
        id: 'topic_1',
        name: 'Python',
        proficiency: null,
        parent: null,
        children: [],
      },
    });
  });

  it('maps the topic list query scopes to the operations request', async () => {
    const server = app();
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name: 'Python' } }],
      }),
    );
    const read = (await (await server.request('/api/topics/topic_1')).json()) as {
      read_token: string;
    };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [read.read_token],
        changes: [{ op: 'create_topic', data: { name: 'Decorators', parent_id: 'topic_1' } }],
      }),
    );

    const children = (await (await server.request('/api/topics?parent_id=topic_1')).json()) as {
      items: Array<{ name: string }>;
    };
    expect(children.items.map((item) => item.name)).toEqual(['Decorators']);

    const subtree = (await (await server.request('/api/topics?subtree_id=topic_1')).json()) as {
      items: Array<{ name: string }>;
    };
    expect(subtree.items.map((item) => item.name)).toEqual(['Python', 'Decorators']);

    const search = (await (await server.request('/api/topics?query=decor')).json()) as {
      items: Array<{ name: string; path: string }>;
    };
    expect(search.items).toEqual([
      {
        id: 'topic_2',
        name: 'Decorators',
        path: 'Python/Decorators',
        proficiency: null,
        has_children: false,
      },
    ]);
  });

  it('serves the whole topic outline without shadowing detail reads', async () => {
    const server = app();
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name: 'Python' } }],
      }),
    );
    const read = (await (await server.request('/api/topics/topic_1')).json()) as {
      read_token: string;
    };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [read.read_token],
        changes: [{ op: 'create_topic', data: { name: 'Decorators', parent_id: 'topic_1' } }],
      }),
    );

    const outline = await server.request('/api/topics/outline');
    expect(outline.status).toBe(200);
    expect(await outline.json()).toEqual({
      item: {
        topics: [
          {
            id: 'topic_1',
            name: 'Python',
            parent: null,
            proficiency: null,
            revision: 2,
            commitments: [],
          },
          {
            id: 'topic_2',
            name: 'Decorators',
            parent: { id: 'topic_1', name: 'Python' },
            proficiency: null,
            revision: 1,
            commitments: [],
          },
        ],
      },
      read_token: expect.any(String),
    });

    const detail = await server.request('/api/topics/topic_1');
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ item: { id: 'topic_1', name: 'Python' } });
  });

  it('returns 404 for a missing topic read', async () => {
    const server = app();

    const response = await server.request('/api/topics/topic_99');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'This topic no longer exists.' },
    });
  });

  it('returns 400 for malformed json and the write envelope for invalid apply bodies', async () => {
    const server = app();

    const malformed = await server.request('/api/apply', postJson('{', true));
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const invalid = await server.request('/api/apply', postJson({ read_tokens: [], changes: [] }));
    expect(invalid.status).toBe(200);
    expect(await invalid.json()).toEqual({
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

  it('returns a refused write as a 200 operation result', async () => {
    const server = app();
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name: 'Python' } }],
      }),
    );

    const refused = await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name: 'Python' } }],
      }),
    );

    expect(refused.status).toBe(200);
    expect(await refused.json()).toMatchObject({
      applied: false,
      errors: [{ change_index: 0, code: 'CONFLICT' }],
    });
  });

  it('keeps the status route and the api fallback', async () => {
    const server = app();

    const statusResponse = await server.request('/api/status');
    expect(statusResponse.status).toBe(200);
    expect(await statusResponse.json()).toMatchObject({ version: 'test' });

    const missing = await server.request('/api/not-a-route');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'Not found' });
  });
});
