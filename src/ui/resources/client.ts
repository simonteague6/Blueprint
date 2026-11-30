import type { ListResourcesRequest } from '../../operations/resources.js';
import type { ApplyChangesRequest } from '../../operations/operations.js';
import type {
  ApplyChangesResult,
  ListResult,
  ReadResult,
  ResourceItem,
  ResourceSummary,
} from '../../operations/types.js';
import { createApplyChanges, readJson } from '../http.js';

export interface ResourcesClient {
  listResources(request?: ListResourcesRequest): Promise<ListResult<ResourceSummary>>;
  getResource(id: string): Promise<ReadResult<ResourceItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

export function createHttpResourcesClient(fetchImpl: typeof fetch = fetch): ResourcesClient {
  return {
    async listResources(request: ListResourcesRequest = {}) {
      const query = new URLSearchParams();
      if (request.query !== undefined) query.set('query', request.query);
      if (request.url !== undefined) query.set('url', request.url);
      if (request.evaluated !== undefined) query.set('evaluated', String(request.evaluated));
      if (request.limit !== undefined) query.set('limit', String(request.limit));
      if (request.cursor !== undefined) query.set('cursor', request.cursor);
      const search = query.toString();
      return readJson<ListResult<ResourceSummary>>(
        await fetchImpl(`/api/resources${search === '' ? '' : `?${search}`}`),
      );
    },

    async getResource(id: string) {
      return readJson<ReadResult<ResourceItem>>(
        await fetchImpl(`/api/resources/${encodeURIComponent(id)}`),
      );
    },

    applyChanges: createApplyChanges(fetchImpl),
  };
}
