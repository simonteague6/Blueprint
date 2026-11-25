import type { ListGoalsRequest } from '../../src/operations/goals.js';
import type { ApplyChangesRequest } from '../../src/operations/operations.js';
import type {
  AppliedChange,
  ApplyChangesResult,
  ErrorCode,
  GoalFields,
  GoalItem,
  GoalSummary,
  ListResult,
  ReadResult,
  WriteError,
} from '../../src/operations/types.js';
import type { GoalsClient } from '../../src/ui/goals/client.js';

export type FakeGoalsCall =
  | { method: 'listGoals'; request?: unknown }
  | { method: 'getGoal'; request: string }
  | { method: 'applyChanges'; request: ApplyChangesRequest };

type FakeChange =
  | { op: 'create_goal'; ref?: string; data: GoalFields }
  | { op: 'update_goal'; id: string; data: Partial<GoalFields> };

/**
 * A stand-in for the goals client built for rendering tests. Reads issue tokens
 * that its writer checks, so edit freshness and refusals behave like the server.
 * It does not page, validate field bounds, or run the delete cascade.
 */
export interface FakeGoalsClient extends GoalsClient {
  /** The live seed. Assertions may read it; tests should not mutate it. */
  readonly goals: GoalItem[];
  readonly calls: FakeGoalsCall[];
  /** Makes the next apply call fail without changing any goal. */
  refuseNextWrite(error: { code: ErrorCode; message: string }): void;
  /** Restores the original seed and clears calls and refusals. */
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
  let revisions = new Map<string, number>();
  let tokenRevisions = new Map<string, Map<string, number>>();
  let refusal: { code: ErrorCode; message: string } | undefined;

  const token = () => `fake-token-${++tokenCounter}`;

  function issueToken(goalId: string): string {
    const readToken = token();
    tokenRevisions.set(readToken, new Map([[goalId, revisions.get(goalId) ?? 0]]));
    return readToken;
  }

  function nextGoalId(): string {
    let number = 1;
    while (goals.some((goal) => goal.id === `goal_${number}`)) number += 1;
    return `goal_${number}`;
  }

  /** Whether the request's tokens cover the goal at its current revision. */
  function freshness(tokens: readonly string[], goalId: string): 'fresh' | 'stale' | 'uncovered' {
    let covered = false;
    for (const readToken of tokens) {
      const revision = tokenRevisions.get(readToken)?.get(goalId);
      if (revision === undefined) continue;
      covered = true;
      if (revision === (revisions.get(goalId) ?? 0)) return 'fresh';
    }
    return covered ? 'stale' : 'uncovered';
  }

  return {
    get goals() {
      return goals;
    },

    get calls() {
      return calls;
    },

    refuseNextWrite(error) {
      refusal = error;
    },

    reset() {
      goals = seed.map(copyGoal);
      calls = [];
      tokenCounter = 0;
      revisions = new Map();
      tokenRevisions = new Map();
      refusal = undefined;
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
      return { item: copyGoal(goal), read_token: issueToken(id) };
    },

    async applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult> {
      calls.push({ method: 'applyChanges', request });
      if (refusal !== undefined) {
        const forced = refusal;
        refusal = undefined;
        return {
          applied: false,
          errors: [{ change_index: 0, code: forced.code, message: forced.message }],
        };
      }

      const changes = request.changes as FakeChange[];
      const errors: WriteError[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const change = changes[index];
        if (change.op === 'create_goal') continue;
        const goal = goals.find((item) => item.id === change.id);
        if (!goal) {
          errors.push({
            change_index: index,
            code: 'NOT_FOUND',
            message: 'This goal no longer exists.',
          });
          continue;
        }
        const status = freshness(request.read_tokens, change.id);
        if (status === 'fresh') continue;
        errors.push(
          status === 'stale'
            ? {
                change_index: index,
                code: 'STALE_READ',
                message: 'This goal changed since you read it. Read it again before retrying.',
              }
            : {
                change_index: index,
                code: 'READ_REQUIRED',
                message: 'The read evidence does not cover this goal.',
              },
        );
      }
      if (errors.length > 0) return { applied: false, errors };

      const results: AppliedChange[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const change = changes[index];
        if (change.op === 'create_goal') {
          const id = nextGoalId();
          goals.push({ ...change.data, id, commitments: [] });
          revisions.set(id, 0);
          results.push({ change_index: index, ...(change.ref ? { ref: change.ref } : {}), id });
          continue;
        }
        const goal = goals.find((item) => item.id === change.id) as GoalItem;
        Object.assign(goal, change.data);
        revisions.set(change.id, (revisions.get(change.id) ?? 0) + 1);
        results.push({ change_index: index, id: change.id });
      }
      return { applied: true, results };
    },
  };
}
