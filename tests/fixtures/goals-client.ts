import type { ListGoalsRequest } from '../../src/operations/goals.js';
import type { ApplyChangesRequest } from '../../src/operations/operations.js';
import type {
  AppliedChange,
  ApplyChangesResult,
  CareerDirectionItem,
  ErrorCode,
  GoalFields,
  GoalItem,
  GoalSummary,
  GoalCommitmentReference,
  ListResult,
  ReadResult,
  WriteError,
} from '../../src/operations/types.js';
import type { GoalsClient } from '../../src/ui/goals/client.js';

export interface FakeGoalsCall {
  method: 'listGoals' | 'getGoal' | 'getCareerDirection' | 'applyChanges';
  request?: unknown;
}

type FakeChange =
  | { op: 'create_goal'; ref?: string; data: GoalFields }
  | { op: 'update_goal'; id: string; data: Partial<GoalFields> }
  | { op: 'delete_goal'; id: string }
  | { op: 'set_career_direction'; data: { text: string | null } };

/** One commitment row as the fake keeps it, with the goal links around it. */
export interface FakeCommitment extends GoalCommitmentReference {
  goal_ids: string[];
}

/**
 * A stand-in for the goals client built for rendering tests. It ignores Read
 * tokens, so it models outcomes rather than freshness. Deleting a goal removes
 * its links from the commitment state but keeps the commitments. It does not
 * page or validate field bounds.
 */
export interface FakeGoalsClient extends GoalsClient {
  /** The live seed. Assertions may read it; tests should not mutate it. */
  readonly goals: GoalItem[];
  /** Commitments derived from the seed, kept across goal deletion. */
  readonly commitments: FakeCommitment[];
  /** The live direction text, which writes replace and clearing nulls. */
  readonly direction: string | null;
  readonly calls: FakeGoalsCall[];
  /** When set, applyChanges refuses with this message and writes nothing. */
  refuseWrite?: string;
  /** Makes the next apply call fail with this code and message, then clears. */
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

/** One commitment per ID, with every goal the seed links it to. */
function seedCommitments(goals: readonly GoalItem[]): FakeCommitment[] {
  const byId = new Map<string, FakeCommitment>();
  for (const goal of goals) {
    for (const reference of goal.commitments) {
      const commitment = byId.get(reference.id) ?? {
        ...reference,
        goal_ids: [],
      };
      commitment.goal_ids.push(goal.id);
      byId.set(reference.id, commitment);
    }
  }
  return [...byId.values()];
}

export function createFakeGoalsClient(
  seed: readonly GoalItem[] = [],
  initialDirection: string | null = null,
): FakeGoalsClient {
  let goals = seed.map(copyGoal);
  let commitments = seedCommitments(seed);
  let direction = initialDirection;
  let calls: FakeGoalsCall[] = [];
  let refusal: { code: ErrorCode; message: string } | undefined;

  // Any token is accepted, so one constant stands in for every read.
  const READ_TOKEN = 'read-token';

  function nextGoalId(): string {
    let number = 1;
    while (goals.some((goal) => goal.id === `goal_${number}`)) number += 1;
    return `goal_${number}`;
  }

  const client: FakeGoalsClient = {
    refuseWrite: undefined,

    get goals() {
      return goals;
    },

    get commitments() {
      return commitments;
    },

    get direction() {
      return direction;
    },

    get calls() {
      return calls;
    },

    refuseNextWrite(error) {
      refusal = error;
    },

    reset() {
      goals = seed.map(copyGoal);
      commitments = seedCommitments(seed);
      direction = initialDirection;
      calls = [];
      refusal = undefined;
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
        read_token: READ_TOKEN,
        next_cursor: null,
      };
    },

    async getGoal(id: string): Promise<ReadResult<GoalItem>> {
      calls.push({ method: 'getGoal', request: id });
      const goal = goals.find((item) => item.id === id);
      if (!goal) {
        return { error: { code: 'NOT_FOUND', message: 'This goal no longer exists.' } };
      }
      return { item: copyGoal(goal), read_token: READ_TOKEN };
    },

    async getCareerDirection(): Promise<ReadResult<CareerDirectionItem>> {
      calls.push({ method: 'getCareerDirection' });
      return { item: { id: 'career_direction', text: direction }, read_token: READ_TOKEN };
    },

    async applyChanges(request: ApplyChangesRequest): Promise<ApplyChangesResult> {
      calls.push({ method: 'applyChanges', request });
      if (client.refuseWrite !== undefined) {
        return {
          applied: false,
          errors: [{ change_index: 0, code: 'READ_REQUIRED', message: client.refuseWrite }],
        };
      }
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
        if (change.op !== 'update_goal' && change.op !== 'delete_goal') continue;
        if (!goals.some((item) => item.id === change.id)) {
          errors.push({
            change_index: index,
            code: 'NOT_FOUND',
            message: 'This goal no longer exists.',
          });
        }
      }
      if (errors.length > 0) return { applied: false, errors };

      const results: AppliedChange[] = [];
      for (let index = 0; index < changes.length; index += 1) {
        const change = changes[index];
        if (change.op === 'set_career_direction') {
          direction = change.data.text;
          results.push({ change_index: index, id: 'career_direction' });
          continue;
        }
        if (change.op === 'create_goal') {
          const id = nextGoalId();
          goals.push({ ...change.data, id, commitments: [] });
          results.push({ change_index: index, ...(change.ref ? { ref: change.ref } : {}), id });
          continue;
        }
        if (change.op === 'delete_goal') {
          const removed = goals.find((item) => item.id === change.id) as GoalItem;
          goals = goals.filter((item) => item.id !== change.id);
          for (const reference of removed.commitments) {
            const commitment = commitments.find((item) => item.id === reference.id);
            if (commitment === undefined) continue;
            commitment.goal_ids = commitment.goal_ids.filter((id) => id !== change.id);
          }
          results.push({ change_index: index, id: change.id });
          continue;
        }
        const goal = goals.find((item) => item.id === change.id) as GoalItem;
        Object.assign(goal, change.data);
        results.push({ change_index: index, id: change.id });
      }
      return { applied: true, results };
    },
  };

  return client;
}
