import { describe, expect, it } from 'vite-plus/test';
import { createHttpGoalsClient } from '../src/ui/goals/client.js';

function stubFetch(payload: unknown, status = 200) {
  const captured: string[] = [];
  const requests: RequestInit[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.push(String(input));
    requests.push(init ?? {});
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { captured, requests, fetchImpl };
}

describe('http goals client', () => {
  it('maps the list filters and single reads to the api routes', async () => {
    const { captured, fetchImpl } = stubFetch({
      items: [],
      read_token: 'token',
      next_cursor: null,
    });
    const client = createHttpGoalsClient(fetchImpl);

    await client.listGoals({ query: 'back end', limit: 5, cursor: 'abc' });
    await client.getGoal('goal_2');

    expect(captured[0]).toBe('/api/goals?query=back+end&limit=5&cursor=abc');
    expect(captured[1]).toBe('/api/goals/goal_2');
  });

  it('reads the career direction and posts changes to the apply route', async () => {
    const { captured, requests, fetchImpl } = stubFetch({
      applied: true,
      results: [{ change_index: 0, id: 'career_direction' }],
    });
    const client = createHttpGoalsClient(fetchImpl);

    await client.getCareerDirection();
    await client.applyChanges({
      read_tokens: ['token'],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend.\nSystems.' } }],
    });

    expect(captured).toEqual(['/api/career-direction', '/api/apply']);
    expect(requests[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(requests[1]?.body))).toEqual({
      read_tokens: ['token'],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend.\nSystems.' } }],
    });
  });

  it('surfaces a refused apply request message', async () => {
    const client = createHttpGoalsClient(
      stubFetch(
        { error: { code: 'VALIDATION_ERROR', message: 'The request body must be valid JSON.' } },
        400,
      ).fetchImpl,
    );

    await expect(
      client.applyChanges({ read_tokens: [], changes: [{ op: 'set_career_direction' }] }),
    ).rejects.toThrow('The request body must be valid JSON.');
  });

  it('passes refusals through unchanged', async () => {
    const client = createHttpGoalsClient(
      stubFetch({ error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' } }).fetchImpl,
    );

    await expect(client.getGoal('goal_9')).resolves.toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
  });
});
