import type {
  CommitmentItem,
  CommitmentState,
  CommitmentSummary,
  GoalSummary,
  PeriodSummary,
  ResourceSummary,
} from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { CommitmentsClient } from './client.js';
import type { CommitmentValues } from './CommitmentForm.js';

export type CommitmentsState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | {
      status: 'ready';
      commitments: CommitmentSummary[];
      detail?: CommitmentItem;
      periods: PeriodSummary[];
      periodsToken: string | null;
      goals: GoalSummary[];
      goalsToken: string | null;
      resources: ResourceSummary[];
      resourcesToken: string | null;
    };

export interface CommitmentsStore {
  getState(): CommitmentsState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Reads the record again before showing it; resolves to a refusal message, or undefined. */
  open(id: string): Promise<string | undefined>;
  /** Clears the selected record, returning the screen to its single-column list. */
  close(): void;
  /** Applies one immediate state write; resolves to a refusal message, or undefined. */
  setState(id: string, state: CommitmentState): Promise<string | undefined>;
  /** Replaces the record's metadata and link sets in one write. */
  update(id: string, values: CommitmentValues): Promise<string | undefined>;
  /** Creates the record through independent creation and opens it. */
  create(values: CommitmentValues): Promise<string | undefined>;
  /** Deletes the record and its links, keeping the linked records themselves. */
  remove(id: string): Promise<string | undefined>;
}

function summaryOf(item: CommitmentItem): CommitmentSummary {
  return { id: item.id, title: item.title, type: item.type, state: item.state };
}

export function createCommitmentsStore(client: CommitmentsClient): CommitmentsStore {
  let state: CommitmentsState = { status: 'loading' };
  const listeners = new Set<() => void>();
  const tokens = new Map<string, string>();
  let loadRun = 0;
  let openRun = 0;

  function commit(next: CommitmentsState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function fetchItem(
    id: string,
  ): Promise<{ item: CommitmentItem; token: string } | { error: string }> {
    const read = await client.getCommitment(id);
    if ('error' in read) return { error: read.error.message };
    tokens.set(id, read.read_token);
    return { item: read.item, token: read.read_token };
  }

  function replaceDetail(item: CommitmentItem) {
    if (state.status !== 'ready') return;
    commit({
      ...state,
      commitments: state.commitments.map((summary) =>
        summary.id === item.id ? summaryOf(item) : summary,
      ),
      detail: item,
    });
  }

  /**
   * Opens the record when the detail is not already showing it.
   * Resolves to its held token (null when a fresh read is needed) or a refusal message.
   */
  async function requireToken(
    id: string,
  ): Promise<{ token: string | null; detail: CommitmentItem } | { error: string }> {
    if (state.status !== 'ready') return { error: 'The commitments are not loaded.' };
    if (state.detail?.id !== id) {
      const opened = await open(id);
      if (opened !== undefined) return { error: opened };
    }
    if (state.status !== 'ready' || state.detail?.id !== id) {
      return { error: 'Open the commitment again before changing it.' };
    }
    return {
      token: tokens.get(id) ?? null,
      detail: state.detail,
    };
  }

  /** Reuses the held evidence for the record, reading it again when there is none. */
  async function ensureToken(id: string): Promise<{ token: string } | { error: string }> {
    const held = tokens.get(id);
    if (held !== undefined) return { token: held };

    const fetched = await fetchItem(id);
    if ('error' in fetched) return { error: fetched.error };
    return { token: fetched.token };
  }

  async function open(id: string): Promise<string | undefined> {
    const run = ++openRun;
    try {
      const fetched = await fetchItem(id);
      if (run !== openRun) return undefined;
      if ('error' in fetched) return fetched.error;
      replaceDetail(fetched.item);
      return undefined;
    } catch (cause) {
      return messageOf(cause);
    }
  }

  function updateData(values: CommitmentValues): Record<string, unknown> {
    const data: Record<string, unknown> = {
      workload: values.workload,
      ...(values.resume_note === undefined ? {} : { resume_note: values.resume_note }),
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
  function linkTokens(values: CommitmentValues, current: CommitmentItem | undefined): string[] {
    if (state.status !== 'ready') return [];
    const linkedPeriods = new Set(current?.periods.map((period) => period.id) ?? []);
    const linkedGoals = new Set(current?.goals.map((goal) => goal.id) ?? []);
    const linkedResources = new Set(current?.resources.map((resource) => resource.id) ?? []);
    const linked = new Set([
      ...(values.main_resource_id === null ? [] : [values.main_resource_id]),
      ...values.supporting_resource_ids,
    ]);

    const readTokens: string[] = [];
    if (values.period_ids.some((id) => !linkedPeriods.has(id)) && state.periodsToken !== null) {
      readTokens.push(state.periodsToken);
    }
    if (values.goal_ids.some((id) => !linkedGoals.has(id)) && state.goalsToken !== null) {
      readTokens.push(state.goalsToken);
    }
    if ([...linked].some((id) => !linkedResources.has(id)) && state.resourcesToken !== null) {
      readTokens.push(state.resourcesToken);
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

    async load() {
      const run = ++loadRun;
      tokens.clear();
      commit({ status: 'loading' });
      try {
        const [page, periods, goals, resources] = await Promise.all([
          client.listCommitments(),
          client.listPeriods(),
          client.listGoals(),
          client.listResources(),
        ]);
        if (run !== loadRun) return;
        if ('error' in page) throw new Error(page.error.message);
        if ('error' in periods) throw new Error(periods.error.message);
        if ('error' in goals) throw new Error(goals.error.message);
        if ('error' in resources) throw new Error(resources.error.message);
        commit({
          status: 'ready',
          commitments: page.items,
          periods: periods.items,
          periodsToken: periods.read_token,
          goals: goals.items,
          goalsToken: goals.read_token,
          resources: resources.items,
          resourcesToken: resources.read_token,
        });
      } catch (cause) {
        if (run !== loadRun) return;
        commit({ status: 'error', error: messageOf(cause) });
      }
    },

    open,

    close() {
      if (state.status !== 'ready') return;
      ++openRun;
      commit({ ...state, detail: undefined });
    },

    async setState(id, next) {
      try {
        const held = await requireToken(id);
        if ('error' in held) return held.error;
        if (held.token === null) return 'Open the commitment again before changing it.';

        // Leaving a finished state clears its finished date in the same write.
        const data: { state: CommitmentState; finished_date?: null } = { state: next };
        if (next !== 'completed' && next !== 'dropped' && held.detail.finished_date !== null) {
          data.finished_date = null;
        }

        const result = await client.applyChanges({
          read_tokens: [held.token],
          changes: [{ op: 'update_commitment', id, data }],
        });
        if (!result.applied) {
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not change the state.';
        }

        tokens.delete(id);
        const reread = await fetchItem(id);
        if ('error' in reread) return reread.error;
        replaceDetail(reread.item);
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async update(id, values) {
      try {
        const held = await requireToken(id);
        if ('error' in held) return held.error;
        let token = held.token;
        let current = held.detail;
        if (token === null) {
          const fetched = await fetchItem(id);
          if ('error' in fetched) return fetched.error;
          replaceDetail(fetched.item);
          token = tokens.get(id) ?? null;
          if (token === null) return 'Open the commitment again before changing it.';
          current = fetched.item;
        }

        const readTokens = [token, ...linkTokens(values, current)];
        const result = await client.applyChanges({
          read_tokens: readTokens,
          changes: [{ op: 'update_commitment', id, data: updateData(values) }],
        });
        if (!result.applied) {
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not save the commitment.';
        }

        tokens.delete(id);
        const reread = await fetchItem(id);
        if ('error' in reread) return reread.error;
        replaceDetail(reread.item);
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async create(values) {
      try {
        if (state.status !== 'ready') return 'The commitments are not loaded.';

        const data = {
          title: values.title,
          type: values.type,
          ...updateData(values),
        };
        const readTokens = linkTokens(values, undefined);
        const result = await client.applyChanges({
          read_tokens: readTokens,
          changes: [{ op: 'create_commitment', data }],
        });
        if (!result.applied) {
          return result.errors[0]?.message ?? 'Could not save the commitment.';
        }
        const applied = result.results[0];
        if (applied === undefined) return 'Could not save the commitment.';

        const fetched = await fetchItem(applied.id);
        if ('error' in fetched) return fetched.error;
        commit({
          ...state,
          commitments: [...state.commitments, summaryOf(fetched.item)],
          detail: fetched.item,
        });
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async remove(id) {
      try {
        if (state.status !== 'ready') return 'The commitments are not loaded.';
        if (!state.commitments.some((commitment) => commitment.id === id)) {
          return 'This commitment no longer exists.';
        }

        const evidence = await ensureToken(id);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'delete_commitment', id }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not delete the commitment.';
        }

        tokens.delete(id);
        ++openRun;
        if (state.status === 'ready') {
          commit({
            ...state,
            commitments: state.commitments.filter((commitment) => commitment.id !== id),
            detail: state.detail?.id === id ? undefined : state.detail,
          });
        }
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },
  };
}
