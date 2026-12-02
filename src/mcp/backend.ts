const HTTP_TIMEOUT_MS = 2_000;

/** A backend response envelope, passed through unchanged. */
export type Envelope = Record<string, unknown>;

export interface BackendClient {
  get(path: string, query?: Record<string, unknown>): Promise<Envelope>;
  getById(collection: string, id: string): Promise<Envelope>;
  post(path: string, body: unknown): Promise<Envelope>;
}

/**
 * The adapter's only path to Blueprint data: plain HTTP to the running backend.
 * Keeping the database stack out of this process is what the no-db-imports test proves.
 */
export function createBackendClient(baseUrl: string): BackendClient {
  async function request(path: string, init?: RequestInit): Promise<Envelope> {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    return (await response.json()) as Envelope;
  }

  function get(path: string, query: Record<string, unknown> = {}): Promise<Envelope> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null) continue;
      // Only an empty search string is a filter omission; other empty values stay literal.
      if (key === 'query' && value === '') continue;
      params.set(key, String(value));
    }
    const search = params.toString();
    return request(search ? `${path}?${search}` : path);
  }

  return {
    get,
    getById: (collection, id) => get(`/api/${collection}/${encodeURIComponent(id)}`),

    post(path, body) {
      return request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    },
  };
}
