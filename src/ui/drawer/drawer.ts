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
import { readIndex } from '../http.js';

interface DrawerLists {
  periods: PeriodSummary[];
  goals: GoalSummary[];
  resources: ResourceSummary[];
  periodTokens: string[];
  goalTokens: string[];
  resourceTokens: string[];
}

export type CommitmentDrawerState =
  | { status: 'closed' }
  | { status: 'loading'; id: string }
  | { status: 'error'; id: string; error: string }
  | ({
      status: 'ready';
      mode: 'view' | 'edit';
      id: string;
      commitment: CommitmentItem;
    } & DrawerLists)
  | ({ status: 'create'; id: 'new'; initialGoalIds: string[] } & DrawerLists);

export interface CommitmentDrawerStore {
  getState(): CommitmentDrawerState;
  subscribe(listener: () => void): () => void;
  open(id: string): Promise<void>;
  /** Opens the record with the metadata and placement form already showing. */
  openEdit(id: string): Promise<void>;
  /** Opens the create form, optionally with goals already selected. */
  openCreate(initialGoalIds?: string[]): Promise<void>;
  close(): void;
  /** Applies one immediate state write; resolves to a refusal message, or undefined. */
  setState(state: CommitmentState): Promise<string | undefined>;
  /** Applies the draft as one write, reloading from the saved record on a stale refusal. */
  update(values: CommitmentValues): Promise<CommitmentSaveResult>;
  /** Creates the draft through one write, then shows the created record. */
  create(values: CommitmentValues): Promise<CommitmentSaveResult>;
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
      resume_note: values.resume_note,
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

  async function readLists(): Promise<DrawerLists> {
    const [periods, goals, resources] = await Promise.all([
      readIndex((cursor) => client.listPeriods({ cursor })),
      readIndex((cursor) => client.listGoals({ cursor })),
      readIndex((cursor) => client.listResources({ cursor })),
    ]);
    return {
      periods: periods.items,
      goals: goals.items,
      resources: resources.items,
      periodTokens: periods.tokens,
      goalTokens: goals.tokens,
      resourceTokens: resources.tokens,
    };
  }

  async function openRecord(id: string, mode: 'view' | 'edit'): Promise<void> {
    const run = ++openRun;
    token = undefined;
    commit({ status: 'loading', id });
    try {
      const [read, lists] = await Promise.all([client.getCommitment(id), readLists()]);
      if (run !== openRun) return;
      if ('error' in read) {
        commit({ status: 'error', id, error: read.error.message });
        return;
      }
      token = read.read_token;
      commit({ status: 'ready', mode, id, commitment: read.item, ...lists });
    } catch (cause) {
      if (run === openRun) commit({ status: 'error', id, error: messageOf(cause) });
    }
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
      readTokens.push(...ready.periodTokens);
    }
    if (values.goal_ids.some((id) => !linkedGoals.has(id))) {
      readTokens.push(...ready.goalTokens);
    }
    if ([...linked].some((id) => !linkedResources.has(id))) {
      readTokens.push(...ready.resourceTokens);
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
      await openRecord(id, 'view');
    },

    async openEdit(id) {
      await openRecord(id, 'edit');
    },

    async openCreate(initialGoalIds = []) {
      const run = ++openRun;
      token = undefined;
      commit({ status: 'loading', id: 'new' });
      try {
        const lists = await readLists();
        if (run !== openRun) return;
        commit({ status: 'create', id: 'new', initialGoalIds, ...lists });
      } catch (cause) {
        if (run === openRun) commit({ status: 'error', id: 'new', error: messageOf(cause) });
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

    async create(values) {
      if (state.status !== 'create') return 'The new commitment is not open.';
      const ready = state;
      const run = openRun;
      try {
        const result = await client.applyChanges({
          // The link records came from these list reads, so their tokens cover creation.
          read_tokens: [...ready.periodTokens, ...ready.goalTokens, ...ready.resourceTokens],
          changes: [
            {
              op: 'create_commitment',
              data: {
                title: values.title,
                type: values.type,
                workload: values.workload,
                resume_note: values.resume_note,
                course_code: values.course_code,
                credits: values.credits,
                period_ids: values.period_ids,
                goal_ids: values.goal_ids,
                main_resource_id: values.main_resource_id,
                supporting_resource_ids: values.supporting_resource_ids,
              },
            },
          ],
        });
        if (!result.applied) {
          return result.errors[0]?.message ?? 'Could not save the commitment.';
        }
        const applied = result.results[0];
        if (applied === undefined) return 'Could not save the commitment.';

        const read = await client.getCommitment(applied.id);
        if ('error' in read) return read.error.message;
        token = read.read_token;
        if (run === openRun) {
          commit({
            status: 'ready',
            mode: 'view',
            id: applied.id,
            commitment: read.item,
            periods: ready.periods,
            goals: ready.goals,
            resources: ready.resources,
            periodTokens: ready.periodTokens,
            goalTokens: ready.goalTokens,
            resourceTokens: ready.resourceTokens,
          });
        }
        onChanged(applied.id);
        return undefined;
      } catch (cause) {
        token = undefined;
        return messageOf(cause);
      }
    },
  };
}
