import type { ListGoalsRequest } from '../../operations/goals.js';
import type { GoalItem, GoalSummary, ListResult, ReadResult } from '../../operations/types.js';

export interface GoalsClient {
  listGoals(request?: ListGoalsRequest): Promise<ListResult<GoalSummary>>;
  getGoal(id: string): Promise<ReadResult<GoalItem>>;
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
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
  };
}
