import type { ListCommitmentsRequest } from '../../operations/commitments.js';
import type { ListGoalsRequest } from '../../operations/goals.js';
import type { ApplyChangesRequest } from '../../operations/operations.js';
import type { ListPeriodsRequest } from '../../operations/periods.js';
import type { ListResourcesRequest } from '../../operations/resources.js';
import type {
  ApplyChangesResult,
  CommitmentItem,
  CommitmentSummary,
  GoalSummary,
  ListResult,
  PeriodListResult,
  ReadResult,
  ResourceSummary,
} from '../../operations/types.js';
import { fetchGoals } from '../goals/client.js';
import { createApplyChanges, readJson } from '../http.js';
import { fetchPeriods } from '../periods/client.js';
import { fetchResources } from '../resources/client.js';

export interface CommitmentsClient {
  listCommitments(request?: ListCommitmentsRequest): Promise<ListResult<CommitmentSummary>>;
  getCommitment(id: string): Promise<ReadResult<CommitmentItem>>;
  listPeriods(request?: ListPeriodsRequest): Promise<PeriodListResult>;
  listGoals(request?: ListGoalsRequest): Promise<ListResult<GoalSummary>>;
  listResources(request?: ListResourcesRequest): Promise<ListResult<ResourceSummary>>;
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

    listPeriods(request: ListPeriodsRequest = {}) {
      return fetchPeriods(fetchImpl, request);
    },

    listGoals(request: ListGoalsRequest = {}) {
      return fetchGoals(fetchImpl, request);
    },

    listResources(request: ListResourcesRequest = {}) {
      return fetchResources(fetchImpl, request);
    },

    applyChanges: createApplyChanges(fetchImpl),
  };
}
