import { useSyncExternalStore } from 'react';
import type { TopicStore, TopicStoreState } from './topics.js';

export function useTopics(store: TopicStore): TopicStoreState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
