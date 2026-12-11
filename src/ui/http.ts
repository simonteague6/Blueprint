import type { ApplyChangesRequest } from '../operations/operations.js';
import type { ApplyChangesResult, ListResult } from '../operations/types.js';

export async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

type PageReader<T> = (cursor?: string) => Promise<ListResult<T>>;

/** Keep the evidence from every page for editors that can link any listed item. */
export async function readIndex<T>(page: PageReader<T>) {
  const items: T[] = [];
  const tokens: string[] = [];
  let cursor: string | undefined;
  for (;;) {
    const result = await page(cursor);
    if ('error' in result) throw new Error(result.error.message);
    if (
      !Array.isArray(result.items) ||
      (result.next_cursor !== null && typeof result.next_cursor !== 'string')
    ) {
      throw new Error('The server returned an invalid list.');
    }
    items.push(...result.items);
    tokens.push(result.read_token);
    if (result.next_cursor === null) return { items, tokens };
    cursor = result.next_cursor;
  }
}

export async function readAll<T>(page: PageReader<T>) {
  return (await readIndex(page)).items;
}

/** The server's refusal message, or a status message when the body carries none. */
function refusalMessage(body: unknown, status: number): string {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = body.error;
    if (typeof error === 'string') return error;
    if (
      typeof error === 'object' &&
      error !== null &&
      'message' in error &&
      typeof error.message === 'string'
    ) {
      return error.message;
    }
  }
  return `The server refused the request (HTTP ${status}).`;
}

/** POSTs one write request, passing envelopes through and throwing refusals. */
export function createApplyChanges(
  fetchImpl: typeof fetch,
): (request: ApplyChangesRequest) => Promise<ApplyChangesResult> {
  return async (request) => {
    const response = await fetchImpl('/api/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    });
    const body = await readJson<unknown>(response).catch(() => null);
    if (typeof body === 'object' && body !== null && 'applied' in body) {
      return body as ApplyChangesResult;
    }
    throw new Error(refusalMessage(body, response.status));
  };
}
