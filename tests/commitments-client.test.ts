import { describe, expect, it } from 'vite-plus/test';
import { createHttpCommitmentsClient } from '../src/ui/commitments/client.js';

function stubFetch(payload: unknown) {
  const captured: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.push({ url: String(input), init });
    return new Response(JSON.stringify(payload), {
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { captured, fetchImpl };
}

describe('http commitments client', () => {
  it('maps the list filters and single reads to the api routes', async () => {
    const { captured, fetchImpl } = stubFetch({
      items: [],
      read_token: 'token',
      next_cursor: null,
    });
    const client = createHttpCommitmentsClient(fetchImpl);

    await client.listCommitments({ state: 'active', type: 'reading', limit: 5 });
    await client.getCommitment('commitment_2');
    await client.listPeriods({ university: true, limit: 10 });
    await client.listGoals({ limit: 20 });
    await client.listResources({ evaluated: false, limit: 30 });

    expect(captured.map((entry) => entry.url)).toEqual([
      '/api/commitments?state=active&type=reading&limit=5',
      '/api/commitments/commitment_2',
      '/api/periods?university=true&limit=10',
      '/api/goals?limit=20',
      '/api/resources?evaluated=false&limit=30',
    ]);
  });

  it('posts apply requests as json and passes write envelopes through', async () => {
    const applied = { applied: true, results: [{ change_index: 0, id: 'commitment_1' }] };
    const { captured, fetchImpl } = stubFetch(applied);
    const client = createHttpCommitmentsClient(fetchImpl);
    const request = {
      read_tokens: ['token'],
      changes: [{ op: 'update_commitment', id: 'commitment_1', data: { state: 'active' } }],
    };

    await expect(client.applyChanges(request)).resolves.toEqual(applied);
    expect(captured[0]?.url).toBe('/api/apply');
    expect(captured[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(captured[0]?.init?.body))).toEqual(request);
  });
});
