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

const sampleEvaluation = {
  review_date: '2026-03-02',
  verdict: 'A good fit for the backend goal.',
  prerequisites: 'Basic SQL knowledge.',
  overlap: 'Some familiar SQL concepts.',
  cost_time: 'Free. About eight hours.',
  inspected: [{ label: 'Course syllabus', url: 'https://example.com/db/syllabus' }],
  not_inspected: 'Exercises were not reviewed.',
  revisit: 'After the SQL refresher.',
};

function postJson(body: unknown) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

describe('resources api', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  function app() {
    dataset = openTestDataset();
    return createApp(status, dataset.operations);
  }

  async function seed(server: ReturnType<typeof app>) {
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [
          {
            op: 'create_resource',
            data: { title: 'Database course', url: 'https://example.com/db' },
          },
          { op: 'create_resource', data: { title: 'Backendless reading' } },
          { op: 'create_resource', data: { title: 'Frontend polish' } },
        ],
      }),
    );
  }

  it('serves resource summaries with the list query, limit, and cursor', async () => {
    const server = app();

    const empty = await server.request('/api/resources');
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({
      items: [],
      read_token: expect.any(String),
      next_cursor: null,
    });

    await seed(server);

    const first = await server.request('/api/resources?query=database&limit=1');
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      items: [
        {
          id: 'resource_1',
          title: 'Database course',
          url: 'https://example.com/db',
          saved_date: expect.any(String),
          evaluated: false,
        },
      ],
      next_cursor: null,
    });

    const page = (await (await server.request('/api/resources?limit=2')).json()) as {
      items: Array<{ id: string }>;
      next_cursor: string;
    };
    expect(page.items.map((item) => item.id)).toEqual(['resource_1', 'resource_2']);

    const rest = (await (
      await server.request(`/api/resources?limit=2&cursor=${page.next_cursor}`)
    ).json()) as { items: Array<{ id: string }>; next_cursor: string | null };
    expect(rest.items.map((item) => item.id)).toEqual(['resource_3']);
    expect(rest.next_cursor).toBeNull();
  });

  it('maps the URL and evaluated filters to the operations request', async () => {
    const server = app();
    await seed(server);

    const byUrl = await server.request('/api/resources?url=https%3A%2F%2Fexample.com%2Fdb');
    expect(byUrl.status).toBe(200);
    expect(await byUrl.json()).toMatchObject({
      items: [{ id: 'resource_1', url: 'https://example.com/db' }],
    });

    const read = (await (await server.request('/api/resources/resource_1')).json()) as {
      read_token: string;
    };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [read.read_token],
        changes: [
          {
            op: 'update_resource',
            id: 'resource_1',
            data: { latest_evaluation: sampleEvaluation },
          },
        ],
      }),
    );

    const evaluated = (await (await server.request('/api/resources?evaluated=true')).json()) as {
      items: Array<{ id: string }>;
    };
    expect(evaluated.items.map((item) => item.id)).toEqual(['resource_1']);

    const unevaluated = (await (await server.request('/api/resources?evaluated=false')).json()) as {
      items: Array<{ id: string }>;
    };
    expect(unevaluated.items.map((item) => item.id)).toEqual(['resource_2', 'resource_3']);

    const invalid = await server.request('/api/resources?evaluated=yes');
    expect(await invalid.json()).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'evaluated must be true or false.' },
    });
  });

  it('serves one resource with its evaluation and linked commitments', async () => {
    const server = app();
    await seed(server);

    const resourceRead = (await (await server.request('/api/resources/resource_1')).json()) as {
      read_token: string;
    };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [resourceRead.read_token],
        changes: [
          {
            op: 'update_resource',
            id: 'resource_1',
            data: { note: 'Recommended in chat.', latest_evaluation: sampleEvaluation },
          },
        ],
      }),
    );

    const afterEvaluation = (await (await server.request('/api/resources/resource_1')).json()) as {
      read_token: string;
    };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [afterEvaluation.read_token],
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: 'Study databases',
              type: 'course',
              state: 'active',
              main_resource_id: 'resource_1',
            },
          },
        ],
      }),
    );

    const response = await server.request('/api/resources/resource_1');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      item: {
        id: 'resource_1',
        title: 'Database course',
        url: 'https://example.com/db',
        note: 'Recommended in chat.',
        saved_date: expect.any(String),
        latest_evaluation: sampleEvaluation,
        commitments: [
          { id: 'commitment_1', title: 'Study databases', state: 'active', role: 'main' },
        ],
      },
      read_token: expect.any(String),
    });
  });

  it('returns 404 for a missing resource read', async () => {
    const server = app();

    const response = await server.request('/api/resources/resource_99');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
  });
});
