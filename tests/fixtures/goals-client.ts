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
  revision: number;
}

/**
 * A stand-in for the goals client built for rendering tests. Reads issue tokens
 * that its writer checks, so edit freshness and refusals behave like the server.
 * Deleting a goal removes its links from the commitment state and bumps those
 * commitments' revisions. It does not page or validate field bounds.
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
        revision: 0,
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
  let tokenCounter = 0;
  let revisions = new Map<string, number>();
  let tokenRevisions = new Map<string, Map<string, number>>();
  let issuedTokens = new Set<string>();
  let refusal: { code: ErrorCode; message: string } | undefined;

  const token = () => {
    const next = `fake-token-${++tokenCounter}`;
    issuedTokens.add(next);
    return next;
  };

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
  function goalFreshness(
    tokens: readonly string[],
    goalId: string,
  ): 'fresh' | 'stale' | 'uncovered' {
    let covered = false;
    for (const readToken of tokens) {
      const revision = tokenRevisions.get(readToken)?.get(goalId);
      if (revision === undefined) continue;
      covered = true;
      if (revision === (revisions.get(goalId) ?? 0)) return 'fresh';
    }
    return covered ? 'stale' : 'uncovered';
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
      tokenCounter = 0;
      revisions = new Map();
      tokenRevisions = new Map();
      issuedTokens = new Set();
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
        if (change.op === 'set_career_direction') {
          if (!request.read_tokens.some((value) => issuedTokens.has(value))) {
            errors.push({
              change_index: index,
              code: 'READ_REQUIRED',
              message: 'Read the career direction before changing it.',
            });
          }
          continue;
        }
        if (change.op !== 'update_goal' && change.op !== 'delete_goal') continue;
        const goal = goals.find((item) => item.id === change.id);
        if (!goal) {
          errors.push({
            change_index: index,
            code: 'NOT_FOUND',
            message: 'This goal no longer exists.',
          });
          continue;
        }
        const status = goalFreshness(request.read_tokens, change.id);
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
        if (change.op === 'set_career_direction') {
          direction = change.data.text;
          results.push({ change_index: index, id: 'career_direction' });
          continue;
        }
        if (change.op === 'create_goal') {
          const id = nextGoalId();
          goals.push({ ...change.data, id, commitments: [] });
          revisions.set(id, 0);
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
            commitment.revision += 1;
          }
          results.push({ change_index: index, id: change.id });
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

  return client;
}
