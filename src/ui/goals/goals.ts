import type { GoalFields, GoalItem } from '../../operations/types.js';
import { messageOf } from '../message.js';
import { readAll } from '../http.js';
import type { GoalsClient } from './client.js';

export type GoalsState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; goals: GoalItem[]; direction: string | null };

export interface GoalsStore {
  getState(): GoalsState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Resolves to the created Goal, or a refusal message. */
  create(fields: GoalFields): Promise<GoalItem | string>;
  /** Resolves to a refusal message, or undefined once saved. */
  update(id: string, fields: GoalFields): Promise<string | undefined>;
  remove(id: string): Promise<string | undefined>;
  saveDirection(text: string): Promise<string | undefined>;
}

export function createGoalsStore(client: GoalsClient): GoalsStore {
  let state: GoalsState = { status: 'loading' };
  const listeners = new Set<() => void>();
  const tokens = new Map<string, string>();
  let loadRun = 0;

  function commit(next: GoalsState) {
    state = next;
    for (const listener of listeners) listener();
  }

  /**
   * A write presents evidence for the record it changes. When the cache has no
   * token, the record is reread first so the write starts from fresh evidence.
   */
  async function ensureToken(id: string): Promise<{ token: string } | { error: string }> {
    const held = tokens.get(id);
    if (held !== undefined) return { token: held };

    const read = await client.getGoal(id);
    if ('error' in read) return { error: read.error.message };
    tokens.set(id, read.read_token);
    if (state.status === 'ready') {
      commit({
        ...state,
        goals: state.goals.map((goal) => (goal.id === id ? read.item : goal)),
      });
    }
    return { token: read.read_token };
  }

  async function load() {
    const run = ++loadRun;
    tokens.clear();
    if (state.status !== 'ready') commit({ status: 'loading' });
    try {
      const [summaries, direction] = await Promise.all([
        readAll((cursor) => client.listGoals({ cursor })),
        client.getCareerDirection(),
      ]);
      if (run !== loadRun) return;
      if ('error' in direction) throw new Error(direction.error.message);

      const reads = await Promise.all(summaries.map((summary) => client.getGoal(summary.id)));
      if (run !== loadRun) return;
      const goals: GoalItem[] = [];
      for (const read of reads) {
        if ('error' in read) throw new Error(read.error.message);
        goals.push(read.item);
        tokens.set(read.item.id, read.read_token);
      }
      commit({ status: 'ready', goals, direction: direction.item.text });
    } catch (cause) {
      if (run !== loadRun) return;
      commit({ status: 'error', error: messageOf(cause) });
    }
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

    load,

    async create(fields) {
      try {
        const result = await client.applyChanges({
          read_tokens: [],
          changes: [{ op: 'create_goal', data: fields }],
        });
        if (!result.applied) return result.errors[0]?.message ?? 'Could not save the goal.';
        const applied = result.results[0];
        if (applied === undefined) return 'Could not save the goal.';

        const goal: GoalItem = { ...fields, id: applied.id, commitments: [] };
        if (state.status === 'ready') {
          commit({ ...state, goals: [...state.goals, goal] });
        }
        return goal;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async update(id, fields) {
      try {
        if (state.status !== 'ready') return 'The goals are not loaded.';
        const current = state.goals.find((goal) => goal.id === id);
        if (current === undefined) return 'This goal no longer exists.';

        const changed: Partial<GoalFields> = {};
        for (const field of Object.keys(fields) as Array<keyof GoalFields>) {
          if (fields[field] !== current[field]) changed[field] = fields[field];
        }
        if (Object.keys(changed).length === 0) return undefined;

        const evidence = await ensureToken(id);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'update_goal', id, data: changed }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not save the goal.';
        }

        tokens.delete(id);
        if (state.status === 'ready') {
          commit({
            ...state,
            goals: state.goals.map((goal) => (goal.id === id ? { ...goal, ...changed } : goal)),
          });
        }
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async remove(id) {
      try {
        if (state.status !== 'ready') return 'The goals are not loaded.';
        if (!state.goals.some((goal) => goal.id === id)) return 'This goal no longer exists.';

        const evidence = await ensureToken(id);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'delete_goal', id }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not delete the goal.';
        }

        tokens.delete(id);
        if (state.status === 'ready') {
          commit({ ...state, goals: state.goals.filter((goal) => goal.id !== id) });
        }
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async saveDirection(text) {
      try {
        const trimmed = text.trim();
        const next = trimmed === '' ? null : trimmed;

        // The direction is context, so every save rereads it before writing.
        const read = await client.getCareerDirection();
        if ('error' in read) return read.error.message;

        const result = await client.applyChanges({
          read_tokens: [read.read_token],
          changes: [{ op: 'set_career_direction', data: { text: next } }],
        });
        if (!result.applied) {
          return result.errors[0]?.message ?? 'Could not save the career direction.';
        }

        if (state.status === 'ready') commit({ ...state, direction: next });
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },
  };
}
