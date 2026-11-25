import type { ListGoalsRequest } from '../../src/operations/goals.js';
import type { GoalItem, GoalSummary, ListResult, ReadResult } from '../../src/operations/types.js';
import type { GoalsClient } from '../../src/ui/goals/client.js';

export interface FakeGoalsCall {
  method: 'listGoals' | 'getGoal';
  request?: unknown;
}

/**
 * A token-ignoring stand-in for the goals client. It exists only for pure
 * rendering tests: its tokens are fabricated and cursors are ignored, so it
 * must not be trusted for freshness or paging assertions.
 */
export interface FakeGoalsClient extends GoalsClient {
  /** The live seed. Assertions may read it; tests should not mutate it. */
  readonly goals: GoalItem[];
  readonly calls: FakeGoalsCall[];
  /** Restores the original seed and clears calls. */
  reset(): void;
}

function copyGoal(goal: GoalItem): GoalItem {
  return {
    ...goal,
    commitments: goal.commitments.map((commitment) => ({ ...commitment })),
  };
}

export function createFakeGoalsClient(seed: readonly GoalItem[] = []): FakeGoalsClient {
  let goals = seed.map(copyGoal);
  let calls: FakeGoalsCall[] = [];
  let tokenCounter = 0;

  const token = () => `fake-token-${++tokenCounter}`;

  return {
    get goals() {
      return goals;
    },

    get calls() {
      return calls;
    },

    reset() {
      goals = seed.map(copyGoal);
      calls = [];
      tokenCounter = 0;
    },

    async listGoals(request: ListGoalsRequest = {}): Promise<ListResult<GoalSummary>> {
      calls.push({ method: 'listGoals', request });
      let matched =
        request.query === undefined
          ? goals
          : goals.filter((goal) => goal.title.toLowerCase().includes(request.query!.toLowerCase()));
      if (request.limit !== undefined) matched = matched.slice(0, request.limit);
      return {
        items: matched.map((goal) => ({ id: goal.id, title: goal.title })),
        read_token: token(),
        next_cursor: null,
      };
    },

    async getGoal(id: string): Promise<ReadResult<GoalItem>> {
      calls.push({ method: 'getGoal', request: id });
      const goal = goals.find((item) => item.id === id);
      if (!goal) {
        return { error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' } };
      }
      return { item: copyGoal(goal), read_token: token() };
    },
  };
}
