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

export interface GoalsClient {
  listGoals(request?: ListGoalsRequest): Promise<ListResult<GoalSummary>>;
  getGoal(id: string): Promise<ReadResult<GoalItem>>;
  getCareerDirection(): Promise<ReadResult<CareerDirectionItem>>;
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
