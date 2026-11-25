import type { ListGoalsRequest } from '../../operations/goals.js';
import type { ApplyChangesRequest } from '../../operations/operations.js';
import type {
  ApplyChangesResult,
  CareerDirectionItem,
  GoalItem,
  GoalSummary,
  ListResult,
  ReadResult,
} from '../../operations/types.js';
import { createApplyChanges, readJson } from '../http.js';

export interface GoalsClient {
  listGoals(request?: ListGoalsRequest): Promise<ListResult<GoalSummary>>;
  getGoal(id: string): Promise<ReadResult<GoalItem>>;
  getCareerDirection(): Promise<ReadResult<CareerDirectionItem>>;
  applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult>;
}

export function createHttpGoalsClient(fetchImpl: typeof fetch = fetch): GoalsClient {
  return {
    async listGoals(request: ListGoalsRequest = {}) {
      const query = new URLSearchParams();
      if (request.query !== undefined) query.set('query', request.query);
      if (request.limit !== undefined) query.set('limit', String(request.limit));
      if (request.cursor !== undefined) query.set('cursor', request.cursor);
      const search = query.toString();
      return readJson<ListResult<GoalSummary>>(
        await fetchImpl(`/api/goals${search === '' ? '' : `?${search}`}`),
      );
    },

    async getGoal(id: string) {
      return readJson<ReadResult<GoalItem>>(
        await fetchImpl(`/api/goals/${encodeURIComponent(id)}`),
      );
    },

    async getCareerDirection() {
      return readJson<ReadResult<CareerDirectionItem>>(await fetchImpl('/api/career-direction'));
    },

    applyChanges: createApplyChanges(fetchImpl),
  };
}
