import { useSyncExternalStore } from 'react';
import type { CommitmentsState, CommitmentsStore } from './commitments.js';

export function useCommitments(store: CommitmentsStore): CommitmentsState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
