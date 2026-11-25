import { describe, expect, it } from 'vite-plus/test';
import { createHttpGoalsClient } from '../src/ui/goals/client.js';

function stubFetch(payload: unknown) {
  const captured: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    captured.push(String(input));
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { captured, fetchImpl };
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

  it('passes refusals through unchanged', async () => {
    const client = createHttpGoalsClient(
      stubFetch({ error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' } }).fetchImpl,
    );

    await expect(client.getGoal('goal_9')).resolves.toEqual({
      error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' },
    });
  });
});
