import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createApp } from '../src/server/app.js';
import type { Status } from '../src/shared/status.js';
import { fixedToday } from '../src/shared/today.js';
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

describe('planning api', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  function app() {
    dataset = openTestDataset({ today: fixedToday('2026-11-23') });
    return createApp(status, dataset.operations);
  }

  it('serves commitment summaries, one commitment, and state filters', async () => {
    const server = app();

    const empty = await server.request('/api/commitments');
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ items: [], next_cursor: null });

    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [
          {
            op: 'create_commitment',
            data: { title: 'Data Structures', type: 'university_course', credits: 3 },
          },
          { op: 'create_commitment', data: { title: 'Read SICP', type: 'reading' } },
        ],
      }),
    );

    const active = await server.request('/api/commitments?state=planned&limit=1');
    expect(active.status).toBe(200);
    expect(await active.json()).toMatchObject({
      items: [{ id: 'commitment_1', title: 'Data Structures', state: 'planned' }],
      next_cursor: expect.any(String),
    });

    const detail = await server.request('/api/commitments/commitment_1');
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      item: { id: 'commitment_1', credits: 3, notices: [] },
      read_token: expect.any(String),
    });

    const missing = await server.request('/api/commitments/commitment_99');
    expect(missing.status).toBe(404);
  });

  it('serves period summaries and a period detail with its placements', async () => {
    const server = app();

    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [
          {
            op: 'create_period',
            ref: 'fall',
            data: {
              name: 'Fall 2026',
              start_date: '2026-08-24',
              end_date: '2026-12-11',
              university: true,
            },
          },
          {
            op: 'create_commitment',
            data: {
              title: 'Data Structures',
              type: 'university_course',
              credits: 3,
              period_ids: [{ ref: 'fall' }],
            },
          },
        ],
      }),
    );

    const periods = await server.request('/api/periods?current=true&university=true');
    expect(periods.status).toBe(200);
    expect(await periods.json()).toMatchObject({
      items: [{ id: 'period_1', name: 'Fall 2026', university: true }],
      university_grand_total: { credits: 3, missing: 0 },
    });

    const detail = await server.request('/api/periods/period_1');
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      item: {
        id: 'period_1',
        commitments: [{ id: 'commitment_1', title: 'Data Structures', credits: 3 }],
      },
      read_token: expect.any(String),
    });
  });
});
