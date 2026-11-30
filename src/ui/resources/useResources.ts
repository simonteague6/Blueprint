import { useSyncExternalStore } from 'react';
import type { ResourcesState, ResourcesStore } from './resources.js';

export function useResources(store: ResourcesStore): ResourcesState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
