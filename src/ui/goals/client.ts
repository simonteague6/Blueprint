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

/** The one /api/goals list request, shared with clients that also read goals. */
export async function fetchGoals(
  fetchImpl: typeof fetch,
  request: ListGoalsRequest = {},
): Promise<ListResult<GoalSummary>> {
  const query = new URLSearchParams();
  if (request.query !== undefined) query.set('query', request.query);
  if (request.limit !== undefined) query.set('limit', String(request.limit));
  if (request.cursor !== undefined) query.set('cursor', request.cursor);
  const search = query.toString();
  return readJson<ListResult<GoalSummary>>(
    await fetchImpl(`/api/goals${search === '' ? '' : `?${search}`}`),
  );
}

export function createHttpGoalsClient(fetchImpl: typeof fetch = fetch): GoalsClient {
  return {
    listGoals(request: ListGoalsRequest = {}) {
      return fetchGoals(fetchImpl, request);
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
