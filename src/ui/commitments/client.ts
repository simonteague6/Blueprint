import type { ListCommitmentsRequest } from '../../operations/commitments.js';
import type { ApplyChangesRequest } from '../../operations/operations.js';
import type {
  ApplyChangesResult,
  CommitmentItem,
  CommitmentSummary,
  ListResult,
  ReadResult,
} from '../../operations/types.js';
import { createApplyChanges, readJson } from '../http.js';

export interface CommitmentsClient {
  listCommitments(request?: ListCommitmentsRequest): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

export function createHttpCommitmentsClient(fetchImpl: typeof fetch = fetch): CommitmentsClient {
  return {
    async listCommitments(request: ListCommitmentsRequest = {}) {
      const query = new URLSearchParams();
      if (request.query !== undefined) query.set('query', request.query);
      if (request.state !== undefined) query.set('state', request.state);
      if (request.type !== undefined) query.set('type', request.type);
      for (const field of ['goal_id', 'period_id', 'resource_id', 'topic_id'] as const) {
        const value = request[field];
        if (value !== undefined) query.set(field, value);
      }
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
