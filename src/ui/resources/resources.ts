import type { ResourceItem, ResourceSummary } from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { ResourcesClient } from './client.js';

export type ResourcesState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; resources: ResourceItem[] };

export interface ResourcesStore {
  getState(): ResourcesState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
}

export function createResourcesStore(client: ResourcesClient): ResourcesStore {
  let state: ResourcesState = { status: 'loading' };
  const listeners = new Set<() => void>();
  let loadRun = 0;

  function commit(next: ResourcesState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function load() {
    const run = ++loadRun;
    commit({ status: 'loading' });
    try {
      const summaries: ResourceSummary[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.listResources(cursor === undefined ? {} : { cursor });
        if ('error' in page) throw new Error(page.error.message);
        summaries.push(...page.items);
        cursor = page.next_cursor ?? undefined;
      } while (cursor !== undefined);

      const reads = await Promise.all(summaries.map((summary) => client.getResource(summary.id)));
      if (run !== loadRun) return;
      const resources: ResourceItem[] = [];
      for (const read of reads) {
        if ('error' in read) throw new Error(read.error.message);
        resources.push(read.item);
      }
      commit({ status: 'ready', resources });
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
  };
}
