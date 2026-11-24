import { describe, expect, it } from 'vite-plus/test';
import { createHttpKnowledgeClient } from '../src/ui/knowledge/client.js';

interface Captured {
  url: string;
  init?: RequestInit;
}

function stubFetch(
  payload: unknown,
  response: { status?: number; body?: string; contentType?: string } = {},
) {
  const captured: Captured[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(input), init });
    return new Response(response.body ?? JSON.stringify(payload), {
      status: response.status ?? 200,
      headers: { 'content-type': response.contentType ?? 'application/json' },
    });
  }) as typeof fetch;
  return { captured, fetchImpl };
}

describe('http knowledge client', () => {
  it('maps list scopes and single reads to the api routes', async () => {
    const { captured, fetchImpl } = stubFetch({
      items: [],
      read_token: 'token',
      next_cursor: null,
    });
    const client = createHttpKnowledgeClient(fetchImpl);

    await client.listTopics({ parent_id: 'topic_1', query: 'py', limit: 5 });
    await client.getTopic('topic_2');

    expect(captured[0]?.url).toBe('/api/topics?parent_id=topic_1&query=py&limit=5');
    expect(captured[1]?.url).toBe('/api/topics/topic_2');
  });

  it('reads the whole outline from its own route', async () => {
    const { captured, fetchImpl } = stubFetch({ item: { topics: [] }, read_token: 'token' });
    const client = createHttpKnowledgeClient(fetchImpl);

    await expect(client.getTopicOutline()).resolves.toEqual({
      item: { topics: [] },
      read_token: 'token',
    });
    expect(captured[0]?.url).toBe('/api/topics/outline');
  });

  it('posts the apply request as json', async () => {
    const { captured, fetchImpl } = stubFetch({ applied: true, results: [] });
    const client = createHttpKnowledgeClient(fetchImpl);
    const request = {
      read_tokens: ['token'],
      changes: [{ op: 'create_topic', data: { name: 'Rust' } }],
    };

    await client.applyChanges(request);

    expect(captured[0]?.url).toBe('/api/apply');
    expect(captured[0]?.init?.method).toBe('POST');
    expect(new Headers(captured[0]?.init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(captured[0]?.init?.body))).toEqual(request);
  });

  it('surfaces the validation message from an error envelope', async () => {
    const { fetchImpl } = stubFetch(
      { error: { code: 'VALIDATION_ERROR', message: 'The request body must be valid JSON.' } },
      { status: 400 },
    );
    const client = createHttpKnowledgeClient(fetchImpl);

    await expect(client.applyChanges({ read_tokens: [], changes: [] })).rejects.toThrow(
      'The request body must be valid JSON.',
    );
  });

  it('surfaces a string error envelope', async () => {
    const { fetchImpl } = stubFetch({ error: 'Not found' }, { status: 404 });
    const client = createHttpKnowledgeClient(fetchImpl);

    await expect(client.applyChanges({ read_tokens: [], changes: [] })).rejects.toThrow(
      'Not found',
    );
  });

  it('reports a non-json error page readably', async () => {
    const { fetchImpl } = stubFetch(undefined, {
      status: 500,
      body: 'Internal Server Error',
      contentType: 'text/plain',
    });
    const client = createHttpKnowledgeClient(fetchImpl);

    await expect(client.applyChanges({ read_tokens: [], changes: [] })).rejects.toThrow(
      'The server refused the request (HTTP 500).',
    );
  });

  it('passes applied and refused write results through unchanged', async () => {
    const applied = {
      applied: true,
      results: [{ change_index: 0, id: 'topic_1' }],
    };
    const appliedClient = createHttpKnowledgeClient(stubFetch(applied).fetchImpl);
    await expect(appliedClient.applyChanges({ read_tokens: [], changes: [] })).resolves.toEqual(
      applied,
    );

    const refused = {
      applied: false,
      errors: [{ code: 'CONFLICT', message: 'The topic changed.', change_index: 0 }],
    };
    const refusedClient = createHttpKnowledgeClient(stubFetch(refused).fetchImpl);
    await expect(refusedClient.applyChanges({ read_tokens: [], changes: [] })).resolves.toEqual(
      refused,
    );
  });
});
