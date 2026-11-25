import { describe, expect, it } from 'vite-plus/test';
import { createHttpGoalsClient } from '../src/ui/goals/client.js';

interface Captured {
  url: string;
  init?: RequestInit;
}

function stubFetch(
  payload: unknown,
  response: { status?: number; body?: string; contentType?: string } | number = {},
) {
  const options = typeof response === 'number' ? { status: response } : response;
  const captured: Captured[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(input), init });
    return new Response(options.body ?? JSON.stringify(payload), {
      status: options.status ?? 200,
      headers: { 'content-type': options.contentType ?? 'application/json' },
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

    expect(captured[0]?.url).toBe('/api/goals?query=back+end&limit=5&cursor=abc');
    expect(captured[1]?.url).toBe('/api/goals/goal_2');
  });

  it('reads the career direction and posts changes to the apply route', async () => {
    const { captured, fetchImpl } = stubFetch({
      applied: true,
      results: [{ change_index: 0, id: 'career_direction' }],
    });
    const client = createHttpGoalsClient(fetchImpl);

    await client.getCareerDirection();
    await client.applyChanges({
      read_tokens: ['token'],
      changes: [{ op: 'set_career_direction', data: { text: 'Backend.\nSystems.' } }],
    });

    expect(captured.map((entry) => entry.url)).toEqual(['/api/career-direction', '/api/apply']);
    expect(captured[1]?.init).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(captured[1]?.init?.body))).toEqual({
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

  it('posts apply requests as json and passes write envelopes through', async () => {
    const applied = { applied: true, results: [{ change_index: 0, id: 'goal_3' }] };
    const { captured, fetchImpl } = stubFetch(applied);
    const client = createHttpGoalsClient(fetchImpl);
    const request = {
      read_tokens: [],
      changes: [
        {
          op: 'create_goal',
          data: {
            title: 'Ship the backend',
            specific: 'Build it',
            measurable: 'It serves reads',
            achievable: 'Evenings',
            relevant: 'Backend roles',
            target_timeframe: 'By spring',
          },
        },
      ],
    };

    await expect(client.applyChanges(request)).resolves.toEqual(applied);

    expect(captured[0]?.url).toBe('/api/apply');
    expect(captured[0]?.init?.method).toBe('POST');
    expect(new Headers(captured[0]?.init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(captured[0]?.init?.body))).toEqual(request);

    const refused = {
      applied: false,
      errors: [{ code: 'STALE_READ', message: 'Read it again.', change_index: 0 }],
    };
    const refusedClient = createHttpGoalsClient(stubFetch(refused).fetchImpl);
    await expect(refusedClient.applyChanges(request)).resolves.toEqual(refused);
  });
});
