import type { PeriodFields, PeriodItem } from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { PeriodsClient } from './client.js';

export type PeriodsState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; periods: PeriodItem[] };

export type PeriodField = 'name' | 'start_date' | 'end_date';

/** A refusal with the field its rule belongs to, so the editor can place it. */
export interface PeriodRefusal {
  message: string;
  field?: PeriodField;
}

/** Places a write refusal on the field its rule belongs to, when the message names one. */
export function refusalOf(message: string): PeriodRefusal {
  if (message.includes('already exists') || message.startsWith('name ')) {
    return { message, field: 'name' };
  }
  if (message.startsWith('start_date ')) return { message, field: 'start_date' };
  if (message.startsWith('end_date ')) return { message, field: 'end_date' };
  return { message };
}

export interface PeriodsStore {
  getState(): PeriodsState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Resolves to a refusal, or undefined once the new period is saved. */
  create(fields: PeriodFields): Promise<PeriodRefusal | undefined>;
  /** Resolves to a refusal, or undefined once the changes are saved. */
  update(id: string, fields: PeriodFields): Promise<PeriodRefusal | undefined>;
}

export function createPeriodsStore(client: PeriodsClient): PeriodsStore {
  let state: PeriodsState = { status: 'loading' };
  const listeners = new Set<() => void>();
  const tokens = new Map<string, string>();
  let loadRun = 0;

  function commit(next: PeriodsState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function load() {
    const run = ++loadRun;
    tokens.clear();
    commit({ status: 'loading' });
    try {
      const page = await client.listPeriods();
      if ('error' in page) throw new Error(page.error.message);
      const reads = await Promise.all(page.items.map((item) => client.getPeriod(item.id)));
      if (run !== loadRun) return;

      const periods: PeriodItem[] = [];
      for (const read of reads) {
        if ('error' in read) throw new Error(read.error.message);
        periods.push(read.item);
        tokens.set(read.item.id, read.read_token);
      }
      commit({ status: 'ready', periods });
    } catch (cause) {
      if (run !== loadRun) return;
      commit({ status: 'error', error: messageOf(cause) });
    }
  }

  /** A write presents fresh evidence, rereading the period when the cache has none. */
  async function ensureToken(id: string): Promise<{ token: string } | { refusal: PeriodRefusal }> {
    const held = tokens.get(id);
    if (held !== undefined) return { token: held };

    const read = await client.getPeriod(id);
    if ('error' in read) return { refusal: refusalOf(read.error.message) };
    tokens.set(id, read.read_token);
    if (state.status === 'ready') {
      commit({
        ...state,
        periods: state.periods.map((period) => (period.id === id ? read.item : period)),
      });
    }
    return { token: read.read_token };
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
          changes: [{ op: 'create_period', data: fields }],
        });
        if (!result.applied) {
          return refusalOf(result.errors[0]?.message ?? 'Could not save the period.');
        }
        const applied = result.results[0];
        if (applied === undefined) return { message: 'Could not save the period.' };

        if (state.status === 'ready') {
          commit({
            ...state,
            periods: [...state.periods, { ...fields, id: applied.id, commitments: [] }],
          });
        }
        return undefined;
      } catch (cause) {
        return refusalOf(messageOf(cause));
      }
    },

    async update(id, fields) {
      try {
        if (state.status !== 'ready') return { message: 'The periods are not loaded.' };
        const current = state.periods.find((period) => period.id === id);
        if (current === undefined) return { message: 'This period no longer exists.' };

        const changed: Partial<PeriodFields> = {};
        if (fields.name !== current.name) changed.name = fields.name;
        if (fields.start_date !== current.start_date) changed.start_date = fields.start_date;
        if (fields.end_date !== current.end_date) changed.end_date = fields.end_date;
        if (fields.university !== current.university) changed.university = fields.university;
        if (Object.keys(changed).length === 0) return undefined;

        const evidence = await ensureToken(id);
        if ('refusal' in evidence) return evidence.refusal;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'update_period', id, data: changed }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return refusalOf(result.errors[0]?.message ?? 'Could not save the period.');
        }

        tokens.delete(id);
        if (state.status === 'ready') {
          commit({
            ...state,
            periods: state.periods.map((period) =>
              period.id === id ? { ...period, ...changed } : period,
            ),
          });
        }
        return undefined;
      } catch (cause) {
        return refusalOf(messageOf(cause));
      }
    },
  };
}
