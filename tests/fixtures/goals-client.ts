import type { ListGoalsRequest } from '../../src/operations/goals.js';
import type { ApplyChangesRequest } from '../../src/operations/operations.js';
import type {
  ApplyChangesResult,
  CareerDirectionItem,
  GoalItem,
  GoalSummary,
  ListResult,
  ReadResult,
} from '../../src/operations/types.js';
import type { GoalsClient } from '../../src/ui/goals/client.js';

export interface FakeGoalsCall {
  method: 'listGoals' | 'getGoal' | 'getCareerDirection' | 'applyChanges';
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
  /** The live direction text, which writes replace and clearing nulls. */
  readonly direction: string | null;
  readonly calls: FakeGoalsCall[];
  /** When set, applyChanges refuses with this message and writes nothing. */
  refuseWrite?: string;
  /** Restores the original seed and clears calls. */
  reset(): void;
}

function copyGoal(goal: GoalItem): GoalItem {
  return {
    ...goal,
    commitments: goal.commitments.map((commitment) => ({ ...commitment })),
  };
}

function directionTextOf(change: unknown): string | null | undefined {
  if (typeof change !== 'object' || change === null || !('op' in change)) return undefined;
  if (change.op !== 'set_career_direction' || !('data' in change)) return undefined;
  const data = change.data;
  if (typeof data !== 'object' || data === null || !('text' in data)) return undefined;
  return typeof data.text === 'string' || data.text === null ? data.text : undefined;
}

export function createFakeGoalsClient(
  seed: readonly GoalItem[] = [],
  initialDirection: string | null = null,
): FakeGoalsClient {
  let goals = seed.map(copyGoal);
  let direction = initialDirection;
  let calls: FakeGoalsCall[] = [];
  let tokenCounter = 0;
  const issuedTokens = new Set<string>();

  const token = () => {
    const next = `fake-token-${++tokenCounter}`;
    issuedTokens.add(next);
    return next;
  };

  const client: FakeGoalsClient = {
    refuseWrite: undefined,

    get goals() {
      return goals;
    },

    get direction() {
      return direction;
    },

    get calls() {
      return calls;
    },

    reset() {
      goals = seed.map(copyGoal);
      direction = initialDirection;
      calls = [];
      tokenCounter = 0;
      issuedTokens.clear();
      client.refuseWrite = undefined;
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

    async getCareerDirection(): Promise<ReadResult<CareerDirectionItem>> {
      calls.push({ method: 'getCareerDirection' });
      return { item: { id: 'career_direction', text: direction }, read_token: token() };
    },

    async applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult> {
      calls.push({ method: 'applyChanges', request });
      if (client.refuseWrite !== undefined) {
        return {
          applied: false,
          errors: [{ change_index: 0, code: 'READ_REQUIRED', message: client.refuseWrite }],
        };
      }
      if (!request.read_tokens.some((value) => issuedTokens.has(value))) {
        return {
          applied: false,
          errors: [
            {
              change_index: 0,
              code: 'READ_REQUIRED',
              message: 'Read the career direction before changing it.',
            },
          ],
        };
      }
      for (const change of request.changes) {
        const text = directionTextOf(change);
        if (text !== undefined) direction = text;
      }
      return {
        applied: true,
        results: request.changes.map((_change, change_index) => ({
          change_index,
          id: 'career_direction',
        })),
      };
    },
  };

  return client;
}
