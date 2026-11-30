import { useSyncExternalStore } from 'react';
import type { PeriodsState, PeriodsStore } from './periods.js';

export function usePeriods(store: PeriodsStore): PeriodsState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
