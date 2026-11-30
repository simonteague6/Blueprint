import { useSyncExternalStore } from 'react';
import type { GoalsState, GoalsStore } from './goals.js';

export function useGoals(store: GoalsStore): GoalsState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
