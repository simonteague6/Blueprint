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

const goalData = {
  title: 'Ship the backend',
  specific: 'Build the persistence layer.',
  measurable: 'Reads and writes work.',
  achievable: 'One month of evenings.',
  relevant: 'It unblocks every screen.',
  target_timeframe: 'By February.',
};

function postJson(body: unknown) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

describe('goals api', () => {
  let dataset: TestDataset | undefined;

  afterEach(() => {
    dataset?.remove();
    dataset = undefined;
  });

  function app() {
    dataset = openTestDataset();
    return createApp(status, dataset.operations);
  }

  it('serves goal summaries with the list query, limit, and cursor', async () => {
    const server = app();

    const empty = await server.request('/api/goals');
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({
      items: [],
      read_token: expect.any(String),
      next_cursor: null,
    });

    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [],
        changes: [
          { op: 'create_goal', data: goalData },
          { op: 'create_goal', data: { ...goalData, title: 'Backendless reading' } },
          { op: 'create_goal', data: { ...goalData, title: 'Frontend polish' } },
        ],
      }),
    );

    const search = await server.request('/api/goals?query=backend&limit=1');
    expect(search.status).toBe(200);
    expect(await search.json()).toMatchObject({
      items: [{ id: 'goal_1', title: 'Ship the backend' }],
      next_cursor: expect.any(String),
    });
  });

  it('serves one goal with its linked commitment references', async () => {
    const server = app();
    await server.request(
      '/api/apply',
      postJson({ read_tokens: [], changes: [{ op: 'create_goal', data: goalData }] }),
    );
    const goalRead = (await (await server.request('/api/goals/goal_1')).json()) as {
      read_token: string;
    };
    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [goalRead.read_token],
        changes: [
          {
            op: 'create_commitment',
            data: {
              title: 'Data Structures',
              type: 'university_course',
              course_code: 'CS 2124',
              state: 'active',
              goal_ids: ['goal_1'],
            },
          },
        ],
      }),
    );

    const response = await server.request('/api/goals/goal_1');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      item: {
        id: 'goal_1',
        ...goalData,
        commitments: [
          {
            id: 'commitment_1',
            title: 'Data Structures',
            type: 'university_course',
            course_code: 'CS 2124',
            state: 'active',
          },
        ],
      },
      read_token: expect.any(String),
    });
  });

  it('serves the career direction with a read token and its saved text', async () => {
    const server = app();

    const empty = await server.request('/api/career-direction');
    expect(empty.status).toBe(200);
    const emptyBody = (await empty.json()) as { read_token: string };
    expect(emptyBody).toMatchObject({
      item: { id: 'career_direction', text: null },
      read_token: expect.any(String),
    });

    await server.request(
      '/api/apply',
      postJson({
        read_tokens: [emptyBody.read_token],
        changes: [
          {
            op: 'set_career_direction',
            data: { text: 'Backend and systems engineering.\nMaybe security.' },
          },
        ],
      }),
    );

    const saved = await server.request('/api/career-direction');
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      item: {
        id: 'career_direction',
        text: 'Backend and systems engineering.\nMaybe security.',
      },
    });
  });

  it('returns 404 for a missing goal read', async () => {
    const server = app();

    const response = await server.request('/api/goals/goal_99');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
  });
});
