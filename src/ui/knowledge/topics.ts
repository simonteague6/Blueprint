import type { ApplyChangesRequest } from '../../operations/operations.js';
import type {
  ApplyChangesResult,
  TopicOutlineTopic,
  TopicProficiency,
  TopicSummary,
} from '../../operations/types.js';
import { messageOf } from '../message.js';
import type { KnowledgeClient } from './client.js';
import {
  deleteEvidence,
  editEvidence,
  KnowledgeReadError,
  moveEvidence,
  type EditorRead,
} from './evidence.js';

export interface TopicOutlineRead {
  topics: TopicOutlineTopic[];
  read_token: string;
}

export interface TopicTree {
  byId: ReadonlyMap<string, TopicOutlineTopic>;
  summaries: ReadonlyMap<string, TopicSummary>;
  roots: TopicSummary[];
  children: ReadonlyMap<string, TopicSummary[]>;
}

export interface OpenTopic {
  id: string;
  status: 'loading' | 'ready' | 'error';
  error?: string;
  read?: EditorRead;
}

export interface TopicStoreState {
  status: 'loading' | 'ready' | 'error';
  error?: string;
  outline?: TopicOutlineRead;
  tree?: TopicTree;
  expanded: ReadonlySet<string>;
  open?: OpenTopic;
}

export interface SameNameTopics {
  /** The topic with this name under the same parent, which the domain refuses to duplicate. */
  sameParent?: TopicSummary;
  /** Topics with this name elsewhere in the tree, which are allowed. */
  elsewhere: TopicSummary[];
}

export interface TopicStore {
  getState(): TopicStoreState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  toggleExpanded(id: string): void;
  openTopic(id: string): Promise<void>;
  closeTopic(): void;
  summaryOf(id: string): TopicSummary | undefined;
  allSummaries(): TopicSummary[];
  childrenOf(id: string): TopicSummary[];
  branchOf(
    id: string,
  ): { topics: TopicSummary[]; commitments: Array<{ id: string; title: string }> } | undefined;
  sameNameTopics(name: string, parentPath: string, excludeId: string): SameNameTopics;
  addRoot(name: string): Promise<ApplyChangesResult>;
  addSubtopic(name: string, parentId?: string): Promise<ApplyChangesResult>;
  rename(name: string): Promise<ApplyChangesResult>;
  rate(proficiency: TopicProficiency | null): Promise<ApplyChangesResult>;
  move(topicId: string, parentId: string | null): Promise<ApplyChangesResult>;
  deleteBranch(): Promise<ApplyChangesResult>;
}

export { messageOf };

export function parentPathOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

async function readOutline(client: KnowledgeClient): Promise<TopicOutlineRead> {
  const result = await client.getTopicOutline();
  if ('error' in result) throw new KnowledgeReadError(result.error.message, result.error.code);
  return { topics: result.item.topics, read_token: result.read_token };
}

function buildTree(topics: readonly TopicOutlineTopic[]): TopicTree {
  const byId = new Map(topics.map((topic) => [topic.id, topic]));
  const parentIds = new Set(
    topics.flatMap((topic) => (topic.parent === null ? [] : [topic.parent.id])),
  );
  const summaries = new Map<string, TopicSummary>();
  for (const topic of topics) {
    const names = [topic.name];
    let parentId = topic.parent?.id;
    while (parentId !== undefined) {
      const parent = byId.get(parentId);
      if (!parent) break;
      names.push(parent.name);
      parentId = parent.parent?.id;
    }
    summaries.set(topic.id, {
      id: topic.id,
      name: topic.name,
      path: names.reverse().join('/'),
      proficiency: topic.proficiency,
      has_children: parentIds.has(topic.id),
    });
  }

  const roots: TopicSummary[] = [];
  const children = new Map<string, TopicSummary[]>();
  for (const topic of topics) {
    const summary = summaries.get(topic.id) as TopicSummary;
    const parentId = topic.parent?.id;
    if (parentId === undefined || !byId.has(parentId)) {
      roots.push(summary);
      continue;
    }
    const siblings = children.get(parentId) ?? [];
    siblings.push(summary);
    children.set(parentId, siblings);
  }

  return { byId, summaries, roots, children };
}

export function createTopicStore(client: KnowledgeClient): TopicStore {
  let state: TopicStoreState = { status: 'loading', expanded: new Set<string>() };
  const listeners = new Set<() => void>();
  let loadRun = 0;
  let openRun = 0;

  function commit(next: TopicStoreState) {
    state = next;
    for (const listener of listeners) listener();
  }

  function commitOutline(outline: TopicOutlineRead, open?: OpenTopic) {
    const tree = buildTree(outline.topics);
    const expanded = new Set([...state.expanded].filter((id) => tree.byId.has(id)));
    commit({
      ...state,
      status: 'ready',
      error: undefined,
      outline,
      tree,
      expanded,
      ...(open === undefined ? {} : { open }),
    });
  }

  function expand(id: string) {
    if (state.expanded.has(id)) return;
    commit({ ...state, expanded: new Set(state.expanded).add(id) });
  }

  function openRead(): { id: string; read: EditorRead } {
    if (!state.open?.read) throw new Error('The topic is not open.');
    return { id: state.open.id, read: state.open.read };
  }

  async function load() {
    const run = ++loadRun;
    if (state.outline === undefined) {
      commit({ ...state, status: 'loading', error: undefined });
    }
    try {
      const outline = await readOutline(client);
      if (run !== loadRun) return;
      commitOutline(outline);
    } catch (cause) {
      if (run !== loadRun) return;
      commit({ ...state, status: 'error', error: messageOf(cause) });
    }
  }

  async function refresh() {
    const run = ++loadRun;
    const openId = state.open?.id;
    const [outlineSettled, detailSettled] = await Promise.allSettled([
      readOutline(client),
      openId === undefined ? Promise.resolve(undefined) : client.getTopic(openId),
    ]);
    if (run !== loadRun) return;

    let nextOpen: OpenTopic | undefined;
    if (openId !== undefined && state.open?.id === openId) {
      if (detailSettled.status === 'rejected') {
        nextOpen = { id: openId, status: 'error', error: messageOf(detailSettled.reason) };
      } else if (detailSettled.value !== undefined) {
        const detail = detailSettled.value;
        nextOpen =
          'error' in detail
            ? { id: openId, status: 'error', error: detail.error.message }
            : {
                id: openId,
                status: 'ready',
                read: { item: detail.item, read_token: detail.read_token },
              };
      }
    }

    if (outlineSettled.status === 'fulfilled') {
      commitOutline(outlineSettled.value, nextOpen);
    } else {
      commit({
        ...state,
        ...(nextOpen === undefined ? {} : { open: nextOpen }),
        status: 'error',
        error: messageOf(outlineSettled.reason),
      });
    }
  }

  async function apply(
    request: ApplyChangesRequest,
    reveal?: () => void,
  ): Promise<ApplyChangesResult> {
    const result = await client.applyChanges(request);
    if (!result.applied) return result;
    reveal?.();
    await refresh();
    return result;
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

    toggleExpanded(id) {
      const expanded = new Set(state.expanded);
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      commit({ ...state, expanded });
    },

    async openTopic(id) {
      const run = ++openRun;
      const expanded = new Set(state.expanded);
      let parent = state.tree?.byId.get(id)?.parent;
      while (parent) {
        expanded.add(parent.id);
        parent = state.tree?.byId.get(parent.id)?.parent;
      }
      commit({ ...state, expanded, open: { id, status: 'loading' } });
      try {
        const result = await client.getTopic(id);
        if (run !== openRun) return;
        commit({
          ...state,
          open:
            'error' in result
              ? { id, status: 'error', error: result.error.message }
              : {
                  id,
                  status: 'ready',
                  read: { item: result.item, read_token: result.read_token },
                },
        });
      } catch (cause) {
        if (run !== openRun) return;
        commit({ ...state, open: { id, status: 'error', error: messageOf(cause) } });
      }
    },

    closeTopic() {
      if (state.open === undefined) return;
      openRun += 1;
      commit({ ...state, open: undefined });
    },

    summaryOf(id) {
      return state.tree?.summaries.get(id);
    },

    allSummaries() {
      return state.tree === undefined ? [] : [...state.tree.summaries.values()];
    },

    childrenOf(id) {
      return state.tree?.children.get(id) ?? [];
    },

    branchOf(id) {
      const tree = state.tree;
      if (!tree?.byId.has(id)) return undefined;
      const branch = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const topic of tree.byId.values()) {
          const parentId = topic.parent?.id;
          if (parentId !== undefined && branch.has(parentId) && !branch.has(topic.id)) {
            branch.add(topic.id);
            grew = true;
          }
        }
      }

      const topics: TopicSummary[] = [];
      const commitments = new Map<string, { id: string; title: string }>();
      for (const topic of tree.byId.values()) {
        if (!branch.has(topic.id)) continue;
        const summary = tree.summaries.get(topic.id);
        if (summary) topics.push(summary);
        for (const commitment of topic.commitments) commitments.set(commitment.id, commitment);
      }
      return { topics, commitments: [...commitments.values()] };
    },

    sameNameTopics(name, parentPath, excludeId) {
      const matches: SameNameTopics = { elsewhere: [] };
      const search = name.trim();
      if (search === '') return matches;

      const wanted = search.toLowerCase();
      const parent = parentPath.toLowerCase();
      const topics = state.tree === undefined ? [] : [...state.tree.summaries.values()];
      for (const topic of topics) {
        if (topic.id === excludeId || topic.name.toLowerCase() !== wanted) continue;
        if (parentPathOf(topic.path).toLowerCase() === parent) {
          matches.sameParent ??= topic;
        } else {
          matches.elsewhere.push(topic);
        }
      }
      return matches;
    },

    addRoot(name) {
      return apply({
        read_tokens: [],
        changes: [{ op: 'create_topic', data: { name } }],
      });
    },

    async addSubtopic(name, parentId) {
      const id = parentId ?? openRead().id;
      const read =
        state.open?.id === id && state.open.read ? state.open.read : await client.getTopic(id);
      if ('error' in read) throw new KnowledgeReadError(read.error.message, read.error.code);
      return apply(
        {
          read_tokens: editEvidence(read),
          changes: [{ op: 'create_topic', data: { name, parent_id: id } }],
        },
        () => expand(id),
      );
    },

    rename(name) {
      const open = openRead();
      return apply({
        read_tokens: editEvidence(open.read),
        changes: [{ op: 'update_topic', id: open.id, data: { name } }],
      });
    },

    rate(proficiency) {
      const open = openRead();
      return apply({
        read_tokens: editEvidence(open.read),
        changes: [{ op: 'update_topic', id: open.id, data: { proficiency } }],
      });
    },

    async move(topicId, parentId) {
      return apply(
        {
          read_tokens: await moveEvidence(client, topicId, parentId),
          changes: [{ op: 'update_topic', id: topicId, data: { parent_id: parentId } }],
        },
        () => {
          if (parentId !== null) expand(parentId);
        },
      );
    },

    async deleteBranch() {
      if (!state.open) throw new Error('The topic is not open.');
      const outline = state.outline;
      if (!outline) throw new Error('The topic tree is not loaded.');
      const id = state.open.id;
      const result = await client.applyChanges({
        read_tokens: deleteEvidence(outline),
        changes: [{ op: 'delete_topic', id }],
      });
      if (!result.applied) return result;
      openRun += 1;
      commit({ ...state, open: undefined });
      await refresh();
      return result;
    },
  };
}
