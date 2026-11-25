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
import { createApplyChanges, readJson } from '../http.js';

export interface KnowledgeClient {
  listTopics(request?: ListTopicsRequest): Promise<ListResult<TopicSummary>>;
  getTopicOutline(): Promise<ReadResult<TopicOutlineItem>>;
  getTopic(id: string): Promise<ReadResult<TopicItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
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

    applyChanges: createApplyChanges(fetchImpl),
  };
}
