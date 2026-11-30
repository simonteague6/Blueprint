import type { ApplyChangesRequest } from '../operations/operations.js';
import type { ApplyChangesResult } from '../operations/types.js';

export async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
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
