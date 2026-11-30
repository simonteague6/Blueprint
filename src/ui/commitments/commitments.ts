import type { CommitmentItem, CommitmentState, CommitmentSummary } from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { CommitmentsClient } from './client.js';

export type CommitmentsState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; commitments: CommitmentSummary[]; detail?: CommitmentItem };

export interface CommitmentsStore {
  getState(): CommitmentsState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Reads the record again before showing it; resolves to a refusal message, or undefined. */
  open(id: string): Promise<string | undefined>;
  /** Applies one immediate state write; resolves to a refusal message, or undefined. */
  setState(id: string, state: CommitmentState): Promise<string | undefined>;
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
        const page = await client.listCommitments();
        if (run !== loadRun) return;
        if ('error' in page) throw new Error(page.error.message);
        commit({ status: 'ready', commitments: page.items });
      } catch (cause) {
        if (run !== loadRun) return;
        commit({ status: 'error', error: messageOf(cause) });
      }
    },

    open,

    async setState(id, next) {
      try {
        if (state.status !== 'ready') return 'The commitments are not loaded.';
        if (state.detail?.id !== id) {
          const opened = await open(id);
          if (opened !== undefined) return opened;
        }
        if (state.status !== 'ready' || state.detail?.id !== id) {
          return 'Open the commitment again before changing it.';
        }

        const token = tokens.get(id);
        if (token === undefined) return 'Open the commitment again before changing it.';

        // Leaving a finished state clears its finished date in the same write.
        const data: { state: CommitmentState; finished_date?: null } = { state: next };
        if (next !== 'completed' && next !== 'dropped' && state.detail.finished_date !== null) {
          data.finished_date = null;
        }

        const result = await client.applyChanges({
          read_tokens: [token],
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
  };
}
