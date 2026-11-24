import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListTopicsRequest } from '../../operations/topics.js';
import type {
  ApplyChangesResult,
  ListResult,
  ReadResult,
  TopicItem,
  TopicOutlineItem,
  TopicSummary,
} from '../../operations/types.js';

export interface KnowledgeClient {
  listTopics(request?: ListTopicsRequest): Promise<ListResult<TopicSummary>>;
  getTopicOutline(): Promise<ReadResult<TopicOutlineItem>>;
  getTopic(id: string): Promise<ReadResult<TopicItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

async function readJson<T>(response: Response): Promise<T> {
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

export function createHttpKnowledgeClient(fetchImpl: typeof fetch = fetch): KnowledgeClient {
  return {
    async listTopics(request: ListTopicsRequest = {}) {
      const query = new URLSearchParams();
      if (request.parent_id !== undefined) query.set('parent_id', request.parent_id);
      if (request.subtree_id !== undefined) query.set('subtree_id', request.subtree_id);
      if (request.query !== undefined) query.set('query', request.query);
      if (request.limit !== undefined) query.set('limit', String(request.limit));
      if (request.cursor !== undefined) query.set('cursor', request.cursor);
      const search = query.toString();
      return readJson<ListResult<TopicSummary>>(
        await fetchImpl(`/api/topics${search === '' ? '' : `?${search}`}`),
      );
    },

    async getTopicOutline() {
      return readJson<ReadResult<TopicOutlineItem>>(await fetchImpl('/api/topics/outline'));
    },

    async getTopic(id: string) {
      return readJson<ReadResult<TopicItem>>(
        await fetchImpl(`/api/topics/${encodeURIComponent(id)}`),
      );
    },

    async applyChanges(request: ApplyChangesRequest) {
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
    },
  };
}
