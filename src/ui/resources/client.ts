import type { ListCommitmentsRequest } from '../../operations/commitments.js';
import type { ListResourcesRequest } from '../../operations/resources.js';
import type { ApplyChangesRequest } from '../../operations/operations.js';
import type {
  ApplyChangesResult,
  CommitmentItem,
  CommitmentSummary,
  ListResult,
  ReadResult,
  ResourceItem,
  ResourceSummary,
} from '../../operations/types.js';
import { createApplyChanges, readJson } from '../http.js';

export interface ResourcesClient {
  listResources(request?: ListResourcesRequest): Promise<ListResult<ResourceSummary>>;
  getResource(id: string): Promise<ReadResult<ResourceItem>>;
  listCommitments(request?: ListCommitmentsRequest): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

/** The one /api/resources list request, shared with clients that also read resources. */
export async function fetchResources(
  fetchImpl: typeof fetch,
  request: ListResourcesRequest = {},
): Promise<ListResult<ResourceSummary>> {
  const query = new URLSearchParams();
  if (request.query !== undefined) query.set('query', request.query);
  if (request.url !== undefined) query.set('url', request.url);
  if (request.evaluated !== undefined) query.set('evaluated', String(request.evaluated));
  if (request.limit !== undefined) query.set('limit', String(request.limit));
  if (request.cursor !== undefined) query.set('cursor', request.cursor);
  const search = query.toString();
  const response = await fetchImpl(`/api/resources${search === '' ? '' : `?${search}`}`);
  const page = await readJson<ListResult<ResourceSummary>>(response);
  if (page && typeof page === 'object') {
    if ('error' in page) {
      if (typeof page.error?.message === 'string') return page;
    } else if (
      response.ok &&
      Array.isArray(page.items) &&
      typeof page.read_token === 'string' &&
      (page.next_cursor === null || typeof page.next_cursor === 'string')
    )
      return page;
  }
  throw new Error(`Could not read resources (HTTP ${response.status}).`);
}

export function createHttpResourcesClient(fetchImpl: typeof fetch = fetch): ResourcesClient {
  return {
    listResources(request: ListResourcesRequest = {}) {
      return fetchResources(fetchImpl, request);
    },

    async getResource(id: string) {
      return readJson<ReadResult<ResourceItem>>(
        await fetchImpl(`/api/resources/${encodeURIComponent(id)}`),
      );
    },

    async listCommitments(request: ListCommitmentsRequest = {}) {
      const query = new URLSearchParams();
      if (request.query !== undefined) query.set('query', request.query);
      if (request.state !== undefined) query.set('state', request.state);
      if (request.type !== undefined) query.set('type', request.type);
      if (request.goal_id !== undefined) query.set('goal_id', request.goal_id);
      if (request.period_id !== undefined) query.set('period_id', request.period_id);
      if (request.resource_id !== undefined) query.set('resource_id', request.resource_id);
      if (request.topic_id !== undefined) query.set('topic_id', request.topic_id);
      if (request.limit !== undefined) query.set('limit', String(request.limit));
      if (request.cursor !== undefined) query.set('cursor', request.cursor);
      const search = query.toString();
      return readJson<ListResult<CommitmentSummary>>(
        await fetchImpl(`/api/commitments${search === '' ? '' : `?${search}`}`),
      );
    },

    async getCommitment(id: string) {
      return readJson<ReadResult<CommitmentItem>>(
        await fetchImpl(`/api/commitments/${encodeURIComponent(id)}`),
      );
    },

    applyChanges: createApplyChanges(fetchImpl),
  };
}
