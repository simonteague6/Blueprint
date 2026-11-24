import { describe, expect, it } from 'vite-plus/test';
import { createHttpKnowledgeClient } from '../src/ui/knowledge/client.js';

interface Captured {
  url: string;
  init?: RequestInit;
}

function stubFetch(payload: unknown) {
  const captured: Captured[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(input), init });
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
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
});
