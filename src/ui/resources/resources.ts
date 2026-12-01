import type {
  CommitmentSummary,
  CommitmentType,
  ResourceEvaluation,
  ResourceItem,
  ResourceSummary,
} from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { ResourcesClient } from './client.js';

export type ResourcesState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; resources: ResourceItem[] };

export type ResourceFields = Pick<ResourceItem, 'title' | 'url' | 'note'>;

export interface WorkFields {
  title: string;
  type: CommitmentType;
}

export interface ResourcesStore {
  getState(): ResourcesState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  /** Resolves to the saved Resource, or a refusal message. */
  create(fields: ResourceFields): Promise<ResourceItem | string>;
  /** Resolves to a refusal message, or undefined once saved. */
  update(id: string, fields: ResourceFields): Promise<string | undefined>;
  /** Replaces the whole evaluation, or clears it when null. */
  saveEvaluation(id: string, evaluation: ResourceEvaluation | null): Promise<string | undefined>;
  remove(id: string): Promise<string | undefined>;
  /** Every commitment, for the attach form; a refusal message when the list fails. */
  listCommitments(): Promise<CommitmentSummary[] | string>;
  /** Creates planned work with this resource as its main resource. */
  chooseAsWork(resourceId: string, fields: WorkFields): Promise<string | undefined>;
  /** Adds this resource to an existing commitment without creating another. */
  attachToCommitment(
    resourceId: string,
    commitmentId: string,
    role: 'main' | 'supporting',
  ): Promise<string | undefined>;
}

export function createResourcesStore(client: ResourcesClient): ResourcesStore {
  let state: ResourcesState = { status: 'loading' };
  const listeners = new Set<() => void>();
  const tokens = new Map<string, string>();
  let loadRun = 0;

  function commit(next: ResourcesState) {
    state = next;
    for (const listener of listeners) listener();
  }

  async function reread(id: string): Promise<ResourceItem | string> {
    const read = await client.getResource(id);
    if ('error' in read) return read.error.message;
    tokens.set(id, read.read_token);
    return read.item;
  }

  /**
   * A write presents evidence for the record it changes. When the cache has no
   * token, the record is reread first so the write starts from fresh evidence.
   */
  async function ensureToken(id: string): Promise<{ token: string } | { error: string }> {
    const held = tokens.get(id);
    if (held !== undefined) return { token: held };

    const read = await client.getResource(id);
    if ('error' in read) return { error: read.error.message };
    tokens.set(id, read.read_token);
    if (state.status === 'ready') {
      commit({
        ...state,
        resources: state.resources.map((resource) => (resource.id === id ? read.item : resource)),
      });
    }
    return { token: read.read_token };
  }

  function replace(item: ResourceItem) {
    if (state.status !== 'ready') return;
    commit({
      ...state,
      resources: state.resources.map((resource) => (resource.id === item.id ? item : resource)),
    });
  }

  async function load() {
    const run = ++loadRun;
    tokens.clear();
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
        tokens.set(read.item.id, read.read_token);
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

    async create(fields) {
      try {
        const result = await client.applyChanges({
          read_tokens: [],
          changes: [{ op: 'create_resource', data: fields }],
        });
        if (!result.applied) return result.errors[0]?.message ?? 'Could not save the resource.';
        const applied = result.results[0];
        if (applied === undefined) return 'Could not save the resource.';

        const created = await reread(applied.id);
        if (typeof created === 'string') return created;
        if (state.status === 'ready') {
          commit({ ...state, resources: [...state.resources, created] });
        }
        return created;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async update(id, fields) {
      try {
        if (state.status !== 'ready') return 'The resources are not loaded.';
        const current = state.resources.find((resource) => resource.id === id);
        if (current === undefined) return 'This resource no longer exists.';

        const changed: Partial<ResourceFields> = {};
        for (const field of ['title', 'url', 'note'] as const) {
          if (fields[field] !== current[field]) changed[field] = fields[field];
        }
        if (Object.keys(changed).length === 0) return undefined;

        const evidence = await ensureToken(id);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'update_resource', id, data: changed }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not save the resource.';
        }

        const saved = await reread(id);
        if (typeof saved === 'string') return saved;
        if (state.status === 'ready') {
          commit({
            ...state,
            resources: state.resources.map((resource) => (resource.id === id ? saved : resource)),
          });
        }
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async saveEvaluation(id, evaluation) {
      try {
        if (state.status !== 'ready') return 'The resources are not loaded.';
        if (!state.resources.some((resource) => resource.id === id)) {
          return 'This resource no longer exists.';
        }

        const evidence = await ensureToken(id);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'update_resource', id, data: { latest_evaluation: evaluation } }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not save the evaluation.';
        }

        const saved = await reread(id);
        if (typeof saved === 'string') return saved;
        if (state.status === 'ready') {
          commit({
            ...state,
            resources: state.resources.map((resource) => (resource.id === id ? saved : resource)),
          });
        }
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async listCommitments() {
      try {
        const commitments: CommitmentSummary[] = [];
        let cursor: string | undefined;
        do {
          const page = await client.listCommitments(cursor === undefined ? {} : { cursor });
          if ('error' in page) return page.error.message;
          commitments.push(...page.items);
          cursor = page.next_cursor ?? undefined;
        } while (cursor !== undefined);
        return commitments;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async chooseAsWork(resourceId, fields) {
      try {
        if (state.status !== 'ready') return 'The resources are not loaded.';
        if (!state.resources.some((resource) => resource.id === resourceId)) {
          return 'This resource no longer exists.';
        }

        const evidence = await ensureToken(resourceId);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [
            {
              op: 'create_commitment',
              data: {
                title: fields.title,
                type: fields.type,
                main_resource_id: resourceId,
              },
            },
          ],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(resourceId);
          return result.errors[0]?.message ?? 'Could not save the commitment.';
        }

        const saved = await reread(resourceId);
        if (typeof saved === 'string') return saved;
        replace(saved);
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async attachToCommitment(resourceId, commitmentId, role) {
      try {
        if (state.status !== 'ready') return 'The resources are not loaded.';
        if (!state.resources.some((resource) => resource.id === resourceId)) {
          return 'This resource no longer exists.';
        }

        const read = await client.getCommitment(commitmentId);
        if ('error' in read) return read.error.message;
        const evidence = await ensureToken(resourceId);
        if ('error' in evidence) return evidence.error;

        const supporting = read.item.resources
          .filter((resource) => resource.role === 'supporting')
          .map((resource) => resource.id);
        if (!supporting.includes(resourceId)) supporting.push(resourceId);
        const data =
          role === 'main'
            ? { main_resource_id: resourceId }
            : { supporting_resource_ids: supporting };

        const result = await client.applyChanges({
          read_tokens: [read.read_token, evidence.token],
          changes: [{ op: 'update_commitment', id: commitmentId, data }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(resourceId);
          return result.errors[0]?.message ?? 'Could not attach the resource.';
        }

        const saved = await reread(resourceId);
        if (typeof saved === 'string') return saved;
        replace(saved);
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },

    async remove(id) {
      try {
        if (state.status !== 'ready') return 'The resources are not loaded.';
        if (!state.resources.some((resource) => resource.id === id)) {
          return 'This resource no longer exists.';
        }

        const evidence = await ensureToken(id);
        if ('error' in evidence) return evidence.error;

        const result = await client.applyChanges({
          read_tokens: [evidence.token],
          changes: [{ op: 'delete_resource', id }],
        });
        if (!result.applied) {
          // A refusal invalidates the evidence; the next attempt rereads first.
          tokens.delete(id);
          return result.errors[0]?.message ?? 'Could not delete the resource.';
        }

        tokens.delete(id);
        if (state.status === 'ready') {
          commit({
            ...state,
            resources: state.resources.filter((resource) => resource.id !== id),
          });
        }
        return undefined;
      } catch (cause) {
        return messageOf(cause);
      }
    },
  };
}
