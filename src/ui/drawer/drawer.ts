import type {
  CommitmentItem,
  CommitmentState,
  GoalSummary,
  PeriodSummary,
  ResourceSummary,
} from '../../operations/types.js';
import type { CommitmentSaveResult, CommitmentValues } from '../commitments/CommitmentForm.js';
import type { CommitmentsClient } from '../commitments/client.js';
import { messageOf } from '../message.js';

export type CommitmentDrawerState =
  | { status: 'closed' }
  | { status: 'loading'; id: string }
  | { status: 'error'; id: string; error: string }
  | {
      status: 'ready';
      id: string;
      commitment: CommitmentItem;
      periods: PeriodSummary[];
      goals: GoalSummary[];
      resources: ResourceSummary[];
      periodsToken: string;
      goalsToken: string;
      resourcesToken: string;
    };

export interface CommitmentDrawerStore {
  getState(): CommitmentDrawerState;
  subscribe(listener: () => void): () => void;
  open(id: string): Promise<void>;
  close(): void;
  /** Applies one immediate state write; resolves to a refusal message, or undefined. */
  setState(state: CommitmentState): Promise<string | undefined>;
  /** Applies the draft as one write, reloading from the saved record on a stale refusal. */
  update(values: CommitmentValues): Promise<CommitmentSaveResult>;
}

/**
 * The drawer's record and its write evidence. A successful write is announced through
 * `onChanged` so screens reading the same record can refresh without a page reload.
 */
export function createCommitmentDrawerStore(
  client: CommitmentsClient,
  onChanged: (id: string) => void,
): CommitmentDrawerStore {
  let state: CommitmentDrawerState = { status: 'closed' };
  let token: string | undefined;
  const listeners = new Set<() => void>();
  let openRun = 0;

  function commit(next: CommitmentDrawerState) {
    state = next;
    for (const listener of listeners) listener();
  }

  function close() {
    ++openRun;
    token = undefined;
    commit({ status: 'closed' });
  }

  function updateData(values: CommitmentValues): Record<string, unknown> {
    const data: Record<string, unknown> = {
      workload: values.workload,
      period_ids: values.period_ids,
      goal_ids: values.goal_ids,
      main_resource_id: values.main_resource_id,
      supporting_resource_ids: values.supporting_resource_ids,
    };
    if (values.type === 'university_course') {
      data.course_code = values.course_code;
      data.credits = values.credits;
    }
    return data;
  }

  /** Only newly added links need their own read evidence; removals do not. */
  function linkTokens(
    values: CommitmentValues,
    current: CommitmentItem,
    ready: Extract<CommitmentDrawerState, { status: 'ready' }>,
  ): string[] {
    const linkedPeriods = new Set(current.periods.map((period) => period.id));
    const linkedGoals = new Set(current.goals.map((goal) => goal.id));
    const linkedResources = new Set(current.resources.map((resource) => resource.id));
    const linked = new Set([
      ...(values.main_resource_id === null ? [] : [values.main_resource_id]),
      ...values.supporting_resource_ids,
    ]);

    const readTokens: string[] = [];
    if (values.period_ids.some((id) => !linkedPeriods.has(id))) {
      readTokens.push(ready.periodsToken);
    }
    if (values.goal_ids.some((id) => !linkedGoals.has(id))) {
      readTokens.push(ready.goalsToken);
    }
    if ([...linked].some((id) => !linkedResources.has(id))) {
      readTokens.push(ready.resourcesToken);
    }
    return readTokens;
  }

  return {
    getState() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async open(id) {
      const run = ++openRun;
      token = undefined;
      commit({ status: 'loading', id });
      try {
        const [read, periods, goals, resources] = await Promise.all([
          client.getCommitment(id),
          client.listPeriods(),
          client.listGoals(),
          client.listResources(),
        ]);
        if (run !== openRun) return;
        if ('error' in read) {
          commit({ status: 'error', id, error: read.error.message });
          return;
        }
        if ('error' in periods) throw new Error(periods.error.message);
        if ('error' in goals) throw new Error(goals.error.message);
        if ('error' in resources) throw new Error(resources.error.message);
        token = read.read_token;
        commit({
          status: 'ready',
          id,
          commitment: read.item,
          periods: periods.items,
          goals: goals.items,
          resources: resources.items,
          periodsToken: periods.read_token,
          goalsToken: goals.read_token,
          resourcesToken: resources.read_token,
        });
      } catch (cause) {
        if (run === openRun) commit({ status: 'error', id, error: messageOf(cause) });
      }
    },

    close,

    async setState(next) {
      if (state.status !== 'ready') return 'The commitment is not open.';
      const id = state.id;
      if (state.commitment.state === next) return undefined;

      try {
        if (token === undefined) {
          const read = await client.getCommitment(id);
          if ('error' in read) return read.error.message;
          token = read.read_token;
        }

        // Leaving a finished state clears its finished date in the same write.
        const data: { state: CommitmentState; finished_date?: null } = { state: next };
        if (next !== 'completed' && next !== 'dropped' && state.commitment.finished_date !== null) {
          data.finished_date = null;
        }

        const result = await client.applyChanges({
          read_tokens: [token],
          changes: [{ op: 'update_commitment', id, data }],
        });
        token = undefined;
        if (!result.applied) {
          return result.errors[0]?.message ?? 'Could not change the state.';
        }

        const reread = await client.getCommitment(id);
        if ('error' in reread) return reread.error.message;
        token = reread.read_token;
        if (state.status === 'ready' && state.id === id) {
          commit({ ...state, commitment: reread.item });
        }
        onChanged(id);
        return undefined;
      } catch (cause) {
        token = undefined;
        return messageOf(cause);
      }
    },

    async update(values) {
      if (state.status !== 'ready') return 'The commitment is not open.';
      const id = state.id;
      const ready = state;
      try {
        let current = ready.commitment;
        if (token === undefined) {
          const read = await client.getCommitment(id);
          if ('error' in read) return read.error.message;
          token = read.read_token;
          current = read.item;
        }

        const result = await client.applyChanges({
          read_tokens: [token, ...linkTokens(values, current, ready)],
          changes: [{ op: 'update_commitment', id, data: updateData(values) }],
        });
        token = undefined;
        if (!result.applied) {
          const error = result.errors[0];
          if (error?.code !== 'STALE_READ') {
            return error?.message ?? 'Could not save the commitment.';
          }
          const reread = await client.getCommitment(id);
          if ('error' in reread) return reread.error.message;
          if (state.status === 'ready' && state.id === id) {
            token = reread.read_token;
            commit({ ...state, commitment: reread.item });
          }
          // The saved record changed elsewhere; screens reading it should catch up too.
          onChanged(id);
          return { stale: true };
        }

        const reread = await client.getCommitment(id);
        if ('error' in reread) return reread.error.message;
        token = reread.read_token;
        if (state.status === 'ready' && state.id === id) {
          commit({ ...state, commitment: reread.item });
        }
        onChanged(id);
        return undefined;
      } catch (cause) {
        token = undefined;
        return messageOf(cause);
      }
    },
  };
}
