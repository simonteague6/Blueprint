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

function postJson(body: unknown) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

describe('commitments api', () => {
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
            op: 'create_commitment',
            data: { title: 'Data Structures', type: 'university_course' },
          },
          { op: 'create_commitment', data: { title: 'Read SICP', type: 'reading' } },
          {
            op: 'create_commitment',
            data: { title: 'Read SICP again', type: 'reading', state: 'active' },
          },
        ],
      }),
    );
  }

  it('serves commitment summaries with the list query, filters, limit, and cursor', async () => {
    const server = app();

    const empty = await server.request('/api/commitments');
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({
      items: [],
      read_token: expect.any(String),
      next_cursor: null,
    });

    await seed(server);

    const first = await server.request('/api/commitments?query=SICP&limit=1');
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({
      items: [{ id: 'commitment_2', title: 'Read SICP', type: 'reading', state: 'planned' }],
      next_cursor: expect.any(String),
    });

    const page = (await (await server.request('/api/commitments?limit=2')).json()) as {
      next_cursor: string;
    };
    const rest = (await (
      await server.request(`/api/commitments?limit=2&cursor=${page.next_cursor}`)
    ).json()) as { items: Array<{ id: string }>; next_cursor: string | null };
    expect(rest.items.map((item) => item.id)).toEqual(['commitment_3']);
    expect(rest.next_cursor).toBeNull();

    const active = (await (await server.request('/api/commitments?state=active')).json()) as {
      items: Array<{ id: string }>;
    };
    expect(active.items.map((item) => item.id)).toEqual(['commitment_3']);

    const readings = (await (await server.request('/api/commitments?type=reading')).json()) as {
      items: Array<{ id: string }>;
    };
    expect(readings.items.map((item) => item.id)).toEqual(['commitment_2', 'commitment_3']);
  });

  it('serves one commitment and returns 404 for a missing read', async () => {
    const server = app();
    await seed(server);

    const response = await server.request('/api/commitments/commitment_2');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      item: {
        id: 'commitment_2',
        title: 'Read SICP',
        type: 'reading',
        state: 'planned',
        resources: [],
        notices: [],
      },
      read_token: expect.any(String),
    });

    const missing = await server.request('/api/commitments/commitment_99');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'This commitment no longer exists.' },
    });
  });

  it('maps the resource filter to commitments using that resource', async () => {
    const server = app();

    const created = (await (
      await server.request(
        '/api/apply',
        postJson({
          read_tokens: [],
          changes: [
            { op: 'create_resource', data: { title: 'Database course' } },
            {
              op: 'create_commitment',
              data: { title: 'Study databases', type: 'course' },
            },
          ],
        }),
      )
    ).json()) as { results: Array<{ id: string }> };
    const resourceId = created.results[0]?.id as string;

    const resourceRead = (await (await server.request(`/api/resources/${resourceId}`)).json()) as {
      read_token: string;
    };
    const commitmentRead = (await (
      await server.request('/api/commitments/commitment_1')
    ).json()) as { read_token: string };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [resourceRead.read_token, commitmentRead.read_token],
        changes: [
          {
            op: 'update_commitment',
            id: 'commitment_1',
            data: { main_resource_id: resourceId },
          },
        ],
      }),
    );

    const linked = (await (
      await server.request(`/api/commitments?resource_id=${resourceId}`)
    ).json()) as { items: Array<{ id: string }> };
    expect(linked.items.map((item) => item.id)).toEqual(['commitment_1']);

    const unlinked = await server.request('/api/commitments?resource_id=resource_99');
    expect(unlinked.status).toBe(200);
    expect(await unlinked.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'This resource no longer exists.' },
    });
  });
});
