import type { CommitmentItem, CommitmentState } from '../../operations/types.js';
import type { CommitmentsClient } from '../commitments/client.js';
import { messageOf } from '../message.js';

export type CommitmentDrawerState =
  | { status: 'closed' }
  | { status: 'loading'; id: string }
  | { status: 'error'; id: string; error: string }
  | { status: 'ready'; id: string; commitment: CommitmentItem };

export interface CommitmentDrawerStore {
  getState(): CommitmentDrawerState;
  subscribe(listener: () => void): () => void;
  open(id: string): Promise<void>;
  close(): void;
  /** Applies one immediate state write; resolves to a refusal message, or undefined. */
  setState(state: CommitmentState): Promise<string | undefined>;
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
        const read = await client.getCommitment(id);
        if (run !== openRun) return;
        if ('error' in read) {
          commit({ status: 'error', id, error: read.error.message });
          return;
        }
        token = read.read_token;
        commit({ status: 'ready', id, commitment: read.item });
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
          commit({ status: 'ready', id, commitment: reread.item });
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
